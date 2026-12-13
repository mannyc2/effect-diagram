/**
 * The video benchmark of plan phase 4e: a 15 s, 30 fps, 1080 by 1920 polaroid reel with an alpha channel, drawn by
 * `Frames.stream` as raw RGBA through each rasterizer. Six photographs (2400 by 1800, made here once, untimed) sit in
 * polaroids, each a group with a soft shadow and paper grain, a strip of tape that multiplies, and a caption; a title
 * and a sticker stay pinned to the screen; the camera moves from polaroid to polaroid as each one slaps down, then
 * pulls back to all six. The target is under 10 s with `layerWasmPool`.
 *
 *   bun --conditions=@effect-diagram/source bench/reel.ts [wasm|pool|native|all] [--reuse moving|exact|none]
 *     [--frames <n>] [--out <file.mov>] [--stills <dir>]
 *
 * `--frames` draws only the first n frames. `--out` pipes the frames to ffmpeg (ProRes 4444, alpha kept) to look at;
 * `--stills` writes frames 0, 120, 240, 360 and the last as PNG, drawn on a grey checkerboard by ffmpeg. Both need
 * ffmpeg and stay outside the timing.
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "./lib/source.ts"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Assets from "../packages/effect-diagram/src/Assets.ts"
import * as Frames from "../packages/effect-diagram/src/Frames.ts"
import * as Look from "../packages/effect-diagram/src/Look.ts"
import * as Motion from "../packages/effect-diagram/src/Motion.ts"
import * as Png from "../packages/effect-diagram/src/Png.ts"
import * as Scene from "../packages/effect-diagram/src/Scene.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import * as Viewport from "../packages/effect-diagram/src/Viewport.ts"
import { flag, home } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"

const which = Array.findFirst(
  Array.drop(process.argv, 2),
  (arg) => Array.contains(["wasm", "pool", "native", "all"], arg)
)
const LIMIT = flag("--frames") === undefined ? Infinity : globalThis.Number(flag("--frames"))
const OUT = flag("--out")
const STILLS = flag("--stills")
const REUSE = flag("--reuse") ?? "moving"
const [W, H] = [1080, 1920]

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
  const [x, y, g] = [i % 2 === 0 ? 120 : 500, 260 + i * 640, `p${i}`]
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

/** The timeline as `Frames` films it: its length in ms, its viewport and its seek in ms. */
const seekable: Frames.Seekable = { duration: timeline.durationMs, frame: timeline.viewport, at: timeline.sample }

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

/** ffmpeg reading raw RGBA from `input` on its stdin: the arguments after the pixel format say its size and output. */
const ffmpeg = (input: Stream.Stream<Uint8Array>, args: ReadonlyArray<string>): ChildProcess.Command =>
  ChildProcess.make("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", ...args], {
    stdin: input,
    stdout: "inherit",
    stderr: "inherit"
  })

/** The arguments of a still: one frame of `size`, drawn on a grey checkerboard, to the PNG `file`. */
const stillArgs = (size: string, file: string): ReadonlyArray<string> => [
  "-s",
  size,
  "-i",
  "pipe:0",
  "-f",
  "lavfi",
  "-i",
  `color=c=0x9a9a9a:s=${size}`,
  "-filter_complex",
  "[1][0]overlay=format=auto",
  "-frames:v",
  "1",
  file
]

const run = (
  name: string,
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  pictures: Map<string, Uint8Array>
) =>
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    // --out: each frame is handed to ffmpeg through a queue, and ffmpeg's stdin drains it.
    const toFfmpeg = yield* Queue.unbounded<Uint8Array, Cause.Done>()
    let sink: ChildProcessSpawner.ChildProcessHandle | undefined
    if (OUT !== undefined) {
      const out = yield* home(OUT)
      sink = yield* spawner.spawn(ffmpeg(Stream.fromQueue(toFfmpeg), [
        "-s",
        `${W}x${H}`,
        "-r",
        "30",
        "-i",
        "pipe:0",
        "-c:v",
        "prores_ks",
        "-profile:v",
        "4444",
        "-pix_fmt",
        "yuva444p10le",
        out
      ]))
    }
    const stills: Array<Frames.Still> = []
    const keep = new Set([0, 120, 240, 360])
    let [count, repeats, bytes] = [0, 0, 0]
    let last: Frames.Still | undefined
    // pattern-exception: PAT-04 — the reel's frames, drawn and counted between the clock reads; --out hands each to a queue (bench: reel.ts seconds and ms/frame; no harness code inside a measurement)
    const t0 = performance.now()
    yield* Frames.stream(seekable, {
      format: "rgba",
      reuse: REUSE === "exact" ? "exact" : REUSE === "none" ? "none" : "moving"
    }).pipe(
      Stream.take(LIMIT),
      Stream.runForEach((f) =>
        Effect.sync(() => {
          count++
          if (f.repeat) repeats++
          bytes += f.data.length
          if (sink !== undefined) Queue.offerUnsafe(toFfmpeg, f.data)
          if (STILLS !== undefined && keep.has(f.index)) stills.push(f)
          last = f
        })
      )
    )
    const seconds = (performance.now() - t0) / 1000
    if (sink !== undefined) {
      yield* Queue.end(toFfmpeg)
      yield* sink.exitStatus
    }
    if (STILLS !== undefined && last !== undefined) {
      const dir = yield* home(STILLS)
      yield* fs.makeDirectory(dir, { recursive: true })
      for (const s of [...stills, last]) {
        const file = path.join(dir, `${name}-${String.padStart(`${s.index}`, 3, "0")}.png`)
        const still = ffmpeg(Stream.make(s.data), stillArgs(`${s.width}x${s.height}`, file))
        yield* Effect.scoped(Effect.flatMap(spawner.spawn(still), (child) => child.exitStatus))
      }
    }
    yield* Console.log(
      `${String.padEnd(name, 7)} ${String.padStart(`${count}`, 4)} frames (${repeats} repeats)  ${
        seconds.toFixed(2)
      } s  ` +
        `${((seconds * 1000) / Math.max(1, count)).toFixed(1)} ms/frame  ${(bytes / 2 ** 20).toFixed(0)} MiB`
    )
  }).pipe(Effect.scoped, Effect.provide(host(rasterizer, pictures)))

const program = Effect.gen(function*() {
  const t0 = performance.now()
  const pictures = yield* makePhotos.pipe(Effect.provide(host(Png.layerWasm, new Map())))
  const sizes = Array.map(Array.fromIterable(pictures.values()), (b) => b.length)
  yield* Console.log(
    `reel: ${timeline.durationMs} ms, ${Frames.times(seekable).length} frames at 30 fps, ${W}x${H}; photos ` +
      `${(Number.sumAll(sizes) / 2 ** 20).toFixed(1)} MiB made in ${((performance.now() - t0) / 1000).toFixed(1)} s`
  )
  const chosen = Option.getOrElse(which, () => "all")
  const backends = chosen === "all" ? ["pool", "native", "wasm"] : [chosen]
  for (const name of backends) {
    const layer = name === "wasm" ? Png.layerWasm : name === "native" ? Png.layerNative : Png.layerWasmPool()
    yield* run(name, layer, pictures)
  }
})

if (import.meta.main) Host.main(program)
