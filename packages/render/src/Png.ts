/**
 * PNG from a scene through a `Rasterizer` service: a WASM rasterizer in the CLI and the MCP server (so an agent can
 * look at what it drew), the browser's canvas in pages. `write` writes the SVG with literal colours and no faces
 * (`Svg.write` with `colorMode: "literal"` and `font: "none"`, on the look's canvas colour, another colour, or nothing,
 * for an alpha channel), and hands the rasterizer the faces the text names (read through `Text.Fonts`) and the
 * pictures the scene names (read through `Assets` when the program has one; raster data URLs need none) as bytes
 * beside it, each picture named in the SVG by a reserved address (`https://effect-diagram.invalid/<n>`): nothing
 * rewrites the SVG it wrote, and no picture is written into it as text. A picture nothing resolves is a dashed
 * placeholder. Lines that keep their width (`strokeScaling: "fixed"`), which the SVG marks `non-scaling-stroke` for
 * browsers, are drawn so that resvg, which reads no `vector-effect`, keeps them too.
 *
 * A rasterizer may also open a `session` for the many frames of a video (`Frames`): its fonts given once as files,
 * its pictures handed over once, each frame's SVG written with literal colours, and each frame returned as raw RGBA
 * (straight alpha, for ffmpeg's `-pix_fmt rgba`) or PNG. The session is open while its scope is. A frame may be drawn
 * into a buffer the caller hands back (`target`): the pool's workers fill it and hand it over without a copy, so the
 * frames of a video reuse a few buffers instead of allocating each frame's pixels.
 *
 * - `layerWasm` is resvg compiled to WASM (`@resvg/resvg-wasm`, an optional peer dependency: without it a PNG fails
 *   with a `PngError` that names the package to install). On the first PNG, once per layer, it reads the WASM file
 *   and the default face as TrueType (resvg reads no WOFF2) through `FileSystem` and `Path`, which the bins' platform
 *   layer provides; a host without them fails only its PNGs. It hands resvg each picture's bytes and keeps a PNG's
 *   longer side within 8,000 px, the most a vision model takes. Its sessions draw one frame at a time.
 * - `layerWasmPool` is `layerWasm` with sessions that draw on workers, each holding resvg set up once, as many frames
 *   at once as there are workers. They are `effect/workers` workers speaking `effect/rpc`, started through the host's
 *   `Worker.WorkerPlatform` and `Worker.Spawner`: `layerWebWorkers` gives Web Workers (Bun, Deno and browsers), and a
 *   host's own worker entry runs `layerWorker` (Node's `worker_threads`).
 * - `layerNative` is resvg as a native module (`@resvg/resvg-js`, an optional peer dependency), several times faster
 *   at filters (shadows, blurs, grain) than WASM; one frame at a time.
 * - `layerAuto` is the first of those that builds: native where `@resvg/resvg-js` loads, else the pool where
 *   `@resvg/resvg-wasm` loads and there are workers, else `layerWasm`.
 *
 * Each layer loads its resvg once, on its first PNG, and keeps it while the layer is open (`RcRef`); a load that
 * fails is tried again on the next PNG.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import type * as Worker from "effect/workers/Worker"
import type { WorkerError } from "effect/workers/WorkerError"
import type * as WorkerRunner from "effect/workers/WorkerRunner"
import * as Assets from "./Assets.ts"
import { facesOf, fontsInto } from "./internal/render/faces.ts"
import { forResvg } from "./internal/render/forResvg.ts"
import { sizeOf as pixelsOf } from "./internal/render/imageHeader.ts"
import {
  NATIVE,
  nativeService,
  sizeOf,
  WASM,
  wasmPoolService,
  wasmService,
  where
} from "./internal/render/pngEngine.ts"
import { badScale, PngError, Rasterizer } from "./internal/render/rasterizer.ts"
import { reserved } from "./internal/render/resvg.ts"
import { layer as webWorkers } from "./internal/render/webWorkers.ts"
import { layer as workerLayer } from "./internal/render/worker.ts"
import { safeCssValue } from "./internal/svg/escape.ts"
import { writeNear } from "./internal/svg/writer.ts"

export { PngError, Rasterizer } from "./internal/render/rasterizer.ts"
export type { Format, Raster, RasterizeOptions, Session, SessionOptions } from "./internal/render/rasterizer.ts"

/** How `write` draws a scene. */
export interface WriteOptions {
  /** Device pixels per CSS pixel (2). */
  readonly scale?: number | undefined
  /** Whose colours: the light scheme's unless `"dark"`. */
  readonly scheme?: "light" | "dark" | undefined
  /** The look whose canvas is the background, when the background is the canvas. */
  readonly look?: Look.Look | undefined
  /**
   * What shows behind the marks: the look's canvas (`"canvas"`, the default: the scene's own without a look, white
   * without either), nothing (`"transparent"`), or a token or a CSS colour.
   */
  readonly background?: "canvas" | "transparent" | (string & {}) | undefined
}

/** The scale a scene is drawn at: 2 unless given. */
const scaleOf = (options: WriteOptions | undefined): number => options?.scale ?? 2

/** The colour behind the marks: the look's canvas, else the scene's, else white; any other background as it is. */
const backgroundOf = (scene: Scene.Scene, options: WriteOptions | undefined, scheme: "light" | "dark"): string => {
  const background = options?.background ?? "canvas"
  if (background !== "canvas") return background
  const look = options?.look
  const own = scene.palette["canvas"]
  const canvas = look === undefined
    ? (scheme === "dark" ? own?.dark : undefined) ?? own?.light
    : (scheme === "dark" ? look.dark ?? look.light : look.light).canvas
  return canvas !== undefined && safeCssValue(canvas) ? canvas : "#fff"
}

/**
 * The SVG `write` hands the rasterizer for a scene, and the pictures it names, by their reserved addresses: literal
 * colours, no faces, its background its own, lines that keep their width drawn for resvg.
 */
export const literalSvg = (
  scene: Scene.Scene,
  options: WriteOptions | undefined,
  named: (href: string) => string | undefined
): string => {
  const scheme = options?.scheme === "dark" ? "dark" : "light"
  return writeNear(forResvg(scene), {
    scheme,
    colorMode: "literal",
    font: "none",
    background: backgroundOf(scene, options, scheme),
    images: named
  }, scaleOf(options))
}

/**
 * The faces `write` hands the rasterizer for a scene: each face its text names, inlined once through `Text.Fonts`,
 * those resvg reads (TrueType, OpenType) as bytes.
 */
export const faces = (scene: Scene.Scene): Effect.Effect<ReadonlyArray<Uint8Array>, Text.FontError, Text.Fonts> => {
  const used = new Map<string, Text.Font>()
  fontsInto(used, scene)
  return facesOf(used.values())
}

/** What a PNG's drawing knew, for the wide event it tells (`Observe`): filled in as it goes. */
interface Drawing {
  engine: string
  pictures: number
  fonts: number
  svgChars: number
}

/** The scene drawn as `write` draws it; `drawing`, when given, is told what it handed the rasterizer. */
const drawPng = /*#__PURE__*/ Effect.fnUntraced(
  function*(scene: Scene.Scene, options: WriteOptions | undefined, drawing: Drawing | undefined) {
    const scale = scaleOf(options)
    const invalid = badScale(scale)
    if (invalid !== undefined) return yield* invalid
    const rasterizer = yield* Effect.serviceOption(Rasterizer).pipe(
      Effect.flatMap(Effect.fromOption),
      Effect.mapError(() =>
        new PngError({ reason: "no rasterizer: provide Png.layerWasm, Png.layerNative or Png.layerAuto for PNGs" })
      )
    )
    const pictures = yield* Assets.pictures(scene)
    const { images, named } = reserved(Array.map([...pictures], ([href, r]) => [href, r.bytes] as const))
    const fonts = yield* faces(scene)
    const svg = literalSvg(scene, options, (href) => named.get(href))
    if (drawing !== undefined) {
      drawing.engine = rasterizer.engine ?? "custom"
      drawing.pictures = images.size
      drawing.fonts = fonts.length
      drawing.svgChars = svg.length
    }
    return yield* rasterizer.rasterize(svg, { scale, fonts, ...(images.size > 0 && { images }) })
  }
)

/**
 * `drawPng`, told to `sink` as one wide event (`png`) once it ends: its ms by the fiber's clock (its monotonic time,
 * which no wall clock set back moves), whether it drew, the engine, the pictures and faces handed over, the SVG's
 * length, the scale, and the PNG's size in pixels and bytes.
 */
const observedPng = (sink: Observe.Sink, scene: Scene.Scene, options: WriteOptions | undefined) =>
  Effect.clockWith((clock) => {
    const start = clock.monotonicTimeNanosUnsafe()
    const drawing: Drawing = { engine: "", pictures: 0, fonts: 0, svgChars: 0 }
    return Effect.onExit(drawPng(scene, options, drawing), (exit) =>
      Effect.sync(() => {
        const png = Exit.isSuccess(exit) ? exit.value : undefined
        const size = png === undefined ? undefined : pixelsOf(png)
        sink.emit({
          _tag: "WideEvent",
          unit: "png",
          ms: Number(clock.monotonicTimeNanosUnsafe() - start) / 1_000_000,
          ok: png !== undefined,
          fields: {
            scale: scaleOf(options),
            sceneWidth: scene.width,
            sceneHeight: scene.height,
            marks: scene.marks.length,
            ...(drawing.engine !== "" && drawing),
            ...(png !== undefined && { bytes: png.byteLength }),
            ...(size !== undefined && { width: size.width, height: size.height })
          }
        })
      }))
  })

/**
 * The scene as a PNG at `scale` (2), on its `background` (`WriteOptions`): written with literal colours and no faces,
 * its faces read through `Text.Fonts` and handed to the rasterizer as bytes, its pictures read through `Assets` when
 * the program has one and handed over the same way, and its lines that keep their width drawn so that resvg keeps
 * them. A rasterizer is optional (PAT-03): a program without one fails with a `PngError` that names the layers to
 * provide. Under a sink that takes `WIDE` (`Observe.Current`), each PNG is one wide event, `png`.
 */
export const write: {
  (
    options?: WriteOptions
  ): (scene: Scene.Scene) => Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
  (scene: Scene.Scene, options?: WriteOptions): Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]),
  /*#__PURE__*/ Effect.fn("effect-diagram/Png/write")(function*(scene: Scene.Scene, options?: WriteOptions) {
    const sink = yield* Observe.bound(Observe.WIDE)
    return yield* sink === undefined ? drawPng(scene, options, undefined) : observedPng(sink, scene, options)
  })
)

/**
 * resvg in WASM, with the default face: the module, its WASM and the face's three weights are read on the first PNG,
 * once per layer (a failed load is tried again on the next PNG), so a command that draws none never loads them, and
 * a host without them fails only its PNGs. Its sessions draw one frame at a time, on the calling fiber.
 * @stability unstable
 */
export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(Rasterizer, wasmService)

/**
 * `layerWasm`, with sessions that draw on `size` workers (one fewer than the machine's cores unless given), each
 * holding resvg in WASM set up once with the session's fonts and pictures; the workers end with the session. A worker
 * is an `RpcServer` of the pool's requests (`effect/rpc` over `effect/workers`), started through the host's
 * `Worker.WorkerPlatform` and `Worker.Spawner`: `layerWebWorkers` (Bun, Deno and browsers), or the host's own platform
 * and a spawner of a worker that runs `layerWorker` (Node's `NodeWorker` and `NodeWorkerRunner`, say). PNGs are drawn
 * on the calling fiber, as `layerWasm` draws them.
 * @stability unstable
 */
export const layerWasmPool = (
  options?: {
    readonly size?: number | undefined
  }
): Layer.Layer<
  Rasterizer,
  PngError,
  FileSystem.FileSystem | Path.Path | Worker.WorkerPlatform | Worker.Spawner
> => Layer.effect(Rasterizer, wasmPoolService(sizeOf(options?.size)))

/**
 * Web Workers for `layerWasmPool` (Bun, Deno and browsers): `effect/workers`' `WorkerPlatform` over the global
 * `Worker`, and a `Spawner` of workers that each run the pool's worker module. It fails to build where there are no
 * Web Workers. A worker is terminated as its session ends.
 * @stability unstable
 */
export const layerWebWorkers: Layer.Layer<Worker.WorkerPlatform | Worker.Spawner, PngError> = webWorkers

/**
 * What a `layerWasmPool` worker runs, for a host's own worker entry: the server of the pool's requests, over the
 * `WorkerRunnerPlatform` the host provides (Node's `NodeWorkerRunner.layer`, say), launched with `Layer.launch`. Its
 * setup arrives from the pool as the worker starts.
 * @stability unstable
 */
export const layerWorker: Layer.Layer<never, WorkerError, WorkerRunner.WorkerRunnerPlatform> = workerLayer

/**
 * resvg as a native module (`@resvg/resvg-js`), with the default face and no system fonts (so a PNG is the same on
 * every machine). It reads faces from files only: faces given as bytes are written to a temporary folder, kept for
 * the next PNG or session that names the same faces (the last 16 sets) and removed with the layer. Its sessions draw
 * one frame at a time, on the calling fiber.
 * @stability unstable
 */
export const layerNative: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(Rasterizer, nativeService)

/**
 * The fastest rasterizer this host has, chosen as the layer builds: `layerNative` where `@resvg/resvg-js` loads,
 * else `layerWasmPool()` where `@resvg/resvg-wasm` loads and there are Web Workers, else `layerWasm` (whose PNGs then
 * fail with the package to install).
 * @stability unstable
 */
export const layerAuto: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ where(
  NATIVE,
  nativeService
).pipe(
  /*#__PURE__*/ Layer.catchCause(() => where(WASM, wasmPoolService(sizeOf(undefined))).pipe(Layer.provide(webWorkers))),
  /*#__PURE__*/ Layer.catchCause(() => layerWasm)
)
