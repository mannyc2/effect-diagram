/**
 * The video benchmark: a 15 s, 30 fps, 1080 by 1920 polaroid reel with an alpha channel, drawn by `Frames.stream` as
 * raw RGBA through each rasterizer and handed to a `Video.Encoder`. Six photographs (2400 by 1800, made here once,
 * untimed) sit in polaroids, each a group with a soft shadow and paper grain, a strip of tape that multiplies, and a
 * caption; a title and a sticker stay pinned to the screen; the camera moves from polaroid to polaroid as each one
 * slaps down, then pulls back to all six. The targets (spec 06): under 10 s with `layerWasmPool`, under 64 KB of new
 * frame buffer a frame once the frames run, and half the scene reads of drawing it twice.
 *
 *   bun --conditions=@effect-diagram/source bench/reel.ts [wasm|pool|native|all] [--reuse moving|exact|none]
 *     [--frames <n>] [--out <file.mov>]
 *
 * The reel is filmed on public APIs only: `Motion.timeline` gives the scenes and says what every frame needs (its
 * `manifest`: each shown scene and each camera's framing where it starts and rests), so
 * `Frames.stream` reads each frame's scene once, and `Video.encode` writes the frames. Without `--out` the encoder is
 * the bench's own, ten lines that count the bytes and give each frame back (a host's encoder swapped in, PAT-20);
 * with it, ffmpeg (`Video.layerFfmpeg`) writes a ProRes 4444 `.mov` (alpha kept) to look at.
 *
 * It says, for each rasterizer: frames and repeats, seconds and ms a frame, how many scenes it read for how many
 * frames, and the new frame buffers it took (`Frames.metrics`) against the most the stream keeps: two for each frame
 * the rasterizer draws at once (2 in place and native, `2 × workers` on the pool). A buffer taken past those is
 * churn, so the bytes of them a frame are the steady state's: 0 when the buffers are reused. The pool takes its
 * buffers as late as its workers first all draw at once, which depends on the reel, so no count of warm frames bounds
 * its warm-up; the stream's own bound does.
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "./lib/source.ts"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Assets from "../packages/effect-diagram/src/Assets.ts"
import * as Frames from "../packages/effect-diagram/src/Frames.ts"
import * as Look from "../packages/effect-diagram/src/Look.ts"
import * as Motion from "../packages/effect-diagram/src/Motion.ts"
import * as Png from "../packages/effect-diagram/src/Png.ts"
import * as Scene from "../packages/effect-diagram/src/Scene.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import * as Video from "../packages/effect-diagram/src/Video.ts"
import * as Viewport from "../packages/effect-diagram/src/Viewport.ts"
import { flag, home } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"

const which = Array.findFirst(
  Array.drop(process.argv, 2),
  (arg) => Array.contains(["wasm", "pool", "native", "all"], arg)
)
const LIMIT = flag("--frames") === undefined ? Infinity : globalThis.Number(flag("--frames"))
const OUT = flag("--out")
const REUSE = flag("--reuse") ?? "moving"
const W = 1080
const H = 1920
const FPS = 30
/** The pool's workers: as `Png.layerWasmPool` takes unless told (one fewer than the cores), given so the bench knows. */
const WORKERS = Math.max(1, (typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency) - 1)
/** A raw frame's bytes. */
const FRAME = W * H * 4
/** The most frame buffers `Frames.stream` keeps: two for each frame the rasterizer draws at once. */
const keptBy = (name: string): number => 2 * (name === "pool" ? WORKERS : 1)

// --- Six photographs, 2400 by 1800: light, a few soft shapes and fine noise, as a camera's file would hold -------------
const photoSvg = (i: number): string => {
  const hue = (i * 57) % 360
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1800"><defs>` +
    `<linearGradient id="sky" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,72%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 40) % 360},60%,38%)"/></linearGradient>` +
    `<filter id="blur" x="-0.5" y="-0.5" width="2" height="2"><feGaussianBlur stdDeviation="40"/></filter>` +
    `<filter id="noise" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.9" ` +
    `numOctaves="3" seed="${i}" result="n"/><feColorMatrix in="n" type="saturate" values="0.3" result="g"/>` +
    `<feComponentTransfer in="g" result="a"><feFuncA type="linear" slope="0" intercept="0.35"/></feComponentTransfer>` +
    `<feComposite in="a" in2="SourceGraphic" operator="in" result="c"/><feBlend in="c" in2="SourceGraphic" mode="overlay"/>` +
    `</filter></defs><g filter="url(#noise)"><rect width="2400" height="1800" fill="url(#sky)"/>` +
    `<circle cx="${600 + i * 210}" cy="620" r="360" fill="hsl(${(hue + 180) % 360},80%,60%)" filter="url(#blur)"/>` +
    `<ellipse cx="1200" cy="1500" rx="1500" ry="420" fill="hsl(${(hue + 90) % 360},35%,25%)"/>` +
    `<circle cx="${1800 - i * 120}" cy="900" r="220" fill="#fff8e7" opacity="0.8" filter="url(#blur)"/></g></svg>`
}

// --- The scene ----------------------------------------------------------------------------------------------------------
const font = (size: number, weight = 400): Text.Font => ({ family: "Geist", size, weight })
const text = (
  id: string,
  x: number,
  y: number,
  line: string,
  size: number,
  more: Partial<Scene.Text> = {}
): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: [line],
  widths: [line.length * size * 0.56],
  font: font(size, more.font?.weight),
  anchor: "middle",
  paint: { fill: "text" },
  ...more
})

const CARD = { width: 460, height: 560 }
const polaroid = (i: number): ReadonlyArray<Scene.Mark> => {
  const x = i % 2 === 0 ? 120 : 500
  const y = 260 + i * 640
  const g = `p${i}`
  return [
    { _tag: "Rect", id: `${g}/card`, role: "node", group: g, x, y, ...CARD, radius: 6, paint: { fill: "surface" } },
    {
      _tag: "Image",
      id: `${g}/photo`,
      role: "node",
      group: g,
      x: x + 24,
      y: y + 24,
      width: 412,
      height: 412,
      href: `asset:photo-${i}.png`,
      fit: "cover",
      focus: [0.5, 0.4],
      radius: 2
    },
    text(`${g}/cap`, x + CARD.width / 2, y + 500, `Day ${i + 1}`, 34, { group: g }),
    {
      _tag: "Rect",
      id: `${g}/tape`,
      role: "node",
      group: g,
      x: x + 170,
      y: y - 18,
      width: 120,
      height: 40,
      paint: { fill: "#f2dc8a", opacity: 0.8, blend: "multiply" }
    }
  ]
}

const groups: ReadonlyArray<Scene.Group> = [
  ...Array.makeBy(6, (i): Scene.Group => ({
    id: `p${i}`,
    pose: { rotate: [-4, 3, -2, 5, -3, 2][i] ?? 0 },
    effect: ["shadow-md", "grain-paper"]
  })),
  { id: "hud", space: "viewport" },
  { id: "logo", parent: "hud", effect: "sticker" }
]

const marks: ReadonlyArray<Scene.Mark> = [
  ...Array.flatten(Array.makeBy(6, polaroid)),
  text("title", W / 2, 150, "Summer '26", 84, { group: "hud", font: font(84, 600) }),
  {
    _tag: "Ellipse",
    id: "logo/disc",
    role: "node",
    group: "logo",
    cx: 930,
    cy: 1690,
    rx: 76,
    ry: 76,
    paint: { fill: "accent" }
  },
  text("logo/word", 930, 1702, "NEW", 34, { group: "logo", font: font(34, 600), paint: { fill: "surface" } })
]

const world: Scene.Scene = Scene.repaint(
  { ...Scene.empty(1080, 4400), type: "reel", title: "Summer '26", description: "Six polaroids", marks, groups },
  Look.standard
)

const frame: Viewport.Viewport = Viewport.vertical({
  backdrop: "transparent",
  safe: { top: 220, bottom: 380, left: 64, right: 140 }
})
export const timeline = Motion.timeline([
  { _tag: "Show", scene: world },
  { _tag: "Camera", frame: ["p0"], duration: 0, padding: 120 },
  { _tag: "Reveal", targets: ["hud"], duration: 500, preset: "pop" },
  ...Array.flatten(Array.makeBy(6, (i): ReadonlyArray<Motion.Step> => [
    { _tag: "Camera", frame: [`p${i}`], duration: i === 0 ? 0 : 1300, padding: 120 },
    { _tag: "Reveal", targets: [`p${i}`], duration: 480, preset: "slap" },
    { _tag: "Hold", duration: 600 }
  ])),
  { _tag: "Camera", frame: "all", duration: 1300, padding: 60 },
  { _tag: "Hold", duration: 220 }
], { viewport: frame })

// --- Running it ---------------------------------------------------------------------------------------------------------
export const host = <E>(
  rasterizer: Layer.Layer<Png.Rasterizer, E, BunServices.BunServices>,
  pictures: Map<string, Uint8Array>
) =>
  Layer.mergeAll(rasterizer, Text.layerFontsBuiltin, Assets.layerMemory(pictures)).pipe(
    Layer.provide(BunServices.layer)
  )

export const makePhotos = Effect.gen(function*() {
  const r = yield* Png.Rasterizer
  const out = new Map<string, Uint8Array>()
  for (let i = 0; i < 6; i++) out.set(`asset:photo-${i}.png`, yield* r.rasterize(photoSvg(i), { scale: 1 }))
  return out
})

/**
 * The reel as a seekable that counts its reads: the timeline itself, its seek counted, and what its frames need as
 * the timeline says (`manifest`: each shown scene and each camera's framing where it starts and rests), so no frame is
 * read before it is drawn.
 */
const seekable = (): { readonly reads: { count: number }; readonly reel: Frames.Seekable } => {
  const reads = { count: 0 }
  const reel: Frames.Seekable = {
    durationMs: timeline.durationMs,
    viewport: timeline.viewport,
    sample: (t) => (reads.count++, timeline.sample(t)),
    manifest: timeline.manifest
  }
  return { reads, reel }
}

/** The bench's own encoder: ten lines that count what they are handed and give each frame back (PAT-20's swap). */
const counting = (seen: { bytes: number }) =>
  Layer.succeed(
    Video.Encoder,
    Video.Encoder.of({
      encode: (frames, options) =>
        Stream.runFoldEffect(frames, () => 0, (n, f) => {
          seen.bytes += f.data.byteLength
          return Effect.as(f.release, n + 1)
        }).pipe(
          Effect.map((n) => ({
            out: options.out,
            frames: n,
            bytes: seen.bytes,
            durationMs: Video.durationOf(n, options.fps)
          }))
        )
    })
  )

const run = (
  name: string,
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  pictures: Map<string, Uint8Array>
) =>
  Effect.gen(function*() {
    const allocated = Effect.map(Metric.value(Frames.metrics.allocatedBytes), (s) => s.count)
    const { reads, reel } = seekable()
    const seen = { bytes: 0 }
    const out = OUT === undefined ? "reel (counted)" : yield* home(OUT)
    let count = 0
    let repeats = 0
    // The counter is the process's: this run's buffers are what it adds.
    const before = yield* allocated
    const encoder = OUT === undefined
      ? counting(seen)
      : Video.layerFfmpeg.pipe(Layer.provide(BunServices.layer))
    // pattern-exception: PAT-04 — the reel's frames, drawn, encoded and counted between the clock reads (bench: reel.ts seconds and ms/frame)
    const t0 = performance.now()
    const report = yield* Frames.stream(reel, {
      fps: FPS,
      format: "rgba",
      reuse: REUSE === "exact" ? "exact" : REUSE === "none" ? "none" : "moving"
    }).pipe(
      Stream.take(LIMIT),
      Stream.tap((f) =>
        Effect.sync(() => {
          count++
          if (f.repeat) repeats++
        })
      ),
      Video.encode({ format: "mov", fps: FPS, width: W, height: H, out }),
      Effect.provide(encoder)
    )
    const seconds = (performance.now() - t0) / 1000
    const taken = (yield* allocated) - before
    const kept = keptBy(name)
    const steady = Math.max(0, taken - kept * FRAME) / Math.max(1, count)
    const n = Frames.times(timeline, FPS).length
    yield* Console.log(
      `${String.padEnd(name, 7)} ${String.padStart(`${report.frames}`, 4)} frames (${repeats} repeats)  ${
        seconds.toFixed(2)
      } s  ${((seconds * 1000) / Math.max(1, count)).toFixed(1)} ms/frame  ${reads.count} scene reads for ${
        Math.min(n, count)
      } frames (${
        (reads.count / Number.clamp(count, { minimum: 1, maximum: Math.max(1, n) })).toFixed(2)
      } a frame; drawing it twice read 2.00)  ${
        (steady / 1024).toFixed(1)
      } KB new frame buffer a frame past the ${kept} the stream keeps (${(taken / FRAME).toFixed(2)} buffers taken)`
    )
  }).pipe(Effect.scoped, Effect.provide(host(rasterizer, pictures)))

const program = Effect.gen(function*() {
  const t0 = performance.now()
  const pictures = yield* makePhotos.pipe(Effect.provide(host(Png.layerWasm, new Map())))
  const sizes = Array.map(Array.fromIterable(pictures.values()), (b) => b.length)
  yield* Console.log(
    `reel: ${timeline.durationMs} ms, ${Frames.times(timeline, FPS).length} frames at ${FPS} fps, ${W}x${H}; photos ` +
      `${(Number.sumAll(sizes) / 2 ** 20).toFixed(1)} MiB made in ${((performance.now() - t0) / 1000).toFixed(1)} s`
  )
  const chosen = Option.getOrElse(which, () => "all")
  const backends = chosen === "all" ? ["pool", "native", "wasm"] : [chosen]
  for (const name of backends) {
    const layer = name === "wasm"
      ? Png.layerWasm
      : name === "native"
      ? Png.layerNative
      : Layer.provide(Png.layerWasmPool({ size: WORKERS }), Png.layerWebWorkers)
    yield* run(name, layer, pictures)
  }
})

if (import.meta.main) Host.main(program)
