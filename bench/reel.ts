/**
 * The video benchmark of plan phase 4e: a 15 s, 30 fps, 1080 by 1920 polaroid reel with an alpha channel, drawn by
 * `Frames.stream` as raw RGBA through each rasterizer. Six photographs (2400 by 1800, made here once, untimed) sit in
 * polaroids, each a group with a soft shadow and paper grain, a strip of tape that multiplies, and a caption; a title
 * and a sticker stay pinned to the screen; the camera moves from polaroid to polaroid as each one slaps down, then
 * pulls back to all six. The target is under 10 s with `layerWasmPool`.
 *
 *   bun bench/reel.ts [wasm|pool|native|all] [--reuse moving|exact|none] [--frames <n>] [--out <file.mov>] [--stills <dir>]
 *
 * `--frames` draws only the first n frames. `--out` pipes the frames to ffmpeg (ProRes 4444, alpha kept) to look at;
 * `--stills` writes frames 0, 120, 240, 360 and the last as PNG, drawn on a grey checkerboard by ffmpeg. Both need
 * ffmpeg and stay outside the timing.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import * as fs from "node:fs"
import * as path from "node:path"
import * as Assets from "../packages/effect-diagram/src/Assets.ts"
import * as Frame from "../packages/effect-diagram/src/Frame.ts"
import * as Frames from "../packages/effect-diagram/src/Frames.ts"
import * as Look from "../packages/effect-diagram/src/Look.ts"
import * as Motion from "../packages/effect-diagram/src/Motion.ts"
import * as Png from "../packages/effect-diagram/src/Png.ts"
import * as Scene from "../packages/effect-diagram/src/Scene.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { flag, home } from "./lib/cli.ts"

const which = process.argv.slice(2).find((a) => !a.startsWith("--") && ["wasm", "pool", "native", "all"].includes(a))
const LIMIT = flag("--frames") === undefined ? Infinity : Number(flag("--frames"))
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
  ...Array.from({ length: 6 }, (_, i): Scene.Group => ({
    id: `p${i}`,
    pose: { rotate: [-4, 3, -2, 5, -3, 2][i] ?? 0 },
    effect: ["shadow-md", "grain-paper"]
  })),
  { id: "hud", space: "viewport" },
  { id: "logo", parent: "hud", effect: "sticker" }
]

const marks: ReadonlyArray<Scene.Mark> = [
  ...Array.from({ length: 6 }, (_, i) => polaroid(i)).flat(),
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

const frame: Frame.Frame = {
  ...Frame.reel,
  background: "transparent",
  safe: { top: 220, bottom: 380, left: 64, right: 140 }
}
export const timeline = Motion.timeline([
  { _tag: "Show", scene: world },
  { _tag: "Camera", frame: ["p0"], duration: 0, padding: 120 },
  { _tag: "Reveal", targets: ["hud"], duration: 500, preset: "pop" },
  ...Array.from({ length: 6 }, (_, i): ReadonlyArray<Motion.Step> => [
    { _tag: "Camera", frame: [`p${i}`], duration: i === 0 ? 0 : 1300, padding: 120 },
    { _tag: "Reveal", targets: [`p${i}`], duration: 480, preset: "slap" },
    { _tag: "Hold", duration: 600 }
  ]).flat(),
  { _tag: "Camera", frame: "all", duration: 1300, padding: 60 },
  { _tag: "Hold", duration: 220 }
], { frame })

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

/** ffmpeg reading raw RGBA on its stdin, writing `args`. */
const ffmpeg = (args: ReadonlyArray<string>) =>
  Bun.spawn([
    "ffmpeg",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${W}x${H}`,
    "-r",
    "30",
    "-i",
    "pipe:0",
    ...args
  ], {
    stdin: "pipe",
    stdout: "inherit",
    stderr: "inherit"
  })

const run = (
  name: string,
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  pictures: Map<string, Uint8Array>
) =>
  Effect.gen(function*() {
    const sink = OUT === undefined
      ? undefined
      : ffmpeg(["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", home(OUT)])
    const stills: Array<Frames.Still> = []
    const keep = new Set([0, 120, 240, 360])
    let [count, repeats, bytes] = [0, 0, 0]
    let last: Frames.Still | undefined
    const t0 = performance.now()
    yield* Frames.stream(timeline, {
      format: "rgba",
      reuse: REUSE === "exact" ? "exact" : REUSE === "none" ? "none" : "moving"
    }).pipe(
      Stream.take(LIMIT),
      Stream.runForEach((f) =>
        Effect.sync(() => {
          count++
          if (f.repeat) repeats++
          bytes += f.data.length
          if (sink !== undefined) sink.stdin.write(f.data)
          if (STILLS !== undefined && keep.has(f.index)) stills.push(f)
          last = f
        })
      )
    )
    const seconds = (performance.now() - t0) / 1000
    if (sink !== undefined) {
      yield* Effect.promise(async () => {
        await sink.stdin.end()
        await sink.exited
      })
    }
    if (STILLS !== undefined && last !== undefined) {
      const dir = home(STILLS)
      fs.mkdirSync(dir, { recursive: true })
      for (const s of [...stills, last]) {
        const file = path.join(dir, `${name}-${String(s.index).padStart(3, "0")}.png`)
        const p = Bun.spawn([
          "ffmpeg",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgba",
          "-s",
          `${s.width}x${s.height}`,
          "-i",
          "pipe:0",
          "-f",
          "lavfi",
          "-i",
          `color=c=0x9a9a9a:s=${s.width}x${s.height}`,
          "-filter_complex",
          "[1][0]overlay=format=auto",
          "-frames:v",
          "1",
          file
        ], { stdin: "pipe" })
        p.stdin.write(s.data)
        yield* Effect.promise(async () => {
          await p.stdin.end()
          await p.exited
        })
      }
    }
    yield* Console.log(
      `${name.padEnd(7)} ${String(count).padStart(4)} frames (${repeats} repeats)  ${seconds.toFixed(2)} s  ` +
        `${((seconds * 1000) / Math.max(1, count)).toFixed(1)} ms/frame  ${(bytes / 2 ** 20).toFixed(0)} MiB`
    )
  }).pipe(Effect.provide(host(rasterizer, pictures)))

const program = Effect.gen(function*() {
  const t0 = performance.now()
  const pictures = yield* makePhotos.pipe(Effect.provide(host(Png.layerWasm, new Map())))
  const sizes = [...pictures.values()].map((b) => b.length)
  yield* Console.log(
    `reel: ${timeline.duration} ms, ${Frames.times(timeline).length} frames at 30 fps, ${W}x${H}; photos ` +
      `${(sizes.reduce((a, b) => a + b, 0) / 2 ** 20).toFixed(1)} MiB made in ${
        ((performance.now() - t0) / 1000).toFixed(1)
      } s`
  )
  const backends = which === undefined || which === "all" ? ["pool", "native", "wasm"] : [which]
  for (const name of backends) {
    const layer = name === "wasm" ? Png.layerWasm : name === "native" ? Png.layerNative : Png.layerWasmPool()
    yield* run(name, layer, pictures)
  }
})

if (import.meta.main) await Effect.runPromise(program)
