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
 * - `layerWasmPool` is `layerWasm` with sessions that draw on worker threads (Web Workers: Bun, Deno and browsers;
 *   or threads the host starts, `spawn`), each holding resvg set up once, as many frames at once as there are workers.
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
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Equal from "effect/Equal"
import * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import * as Hash from "effect/Hash"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as RcRef from "effect/RcRef"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as ScopedCache from "effect/ScopedCache"
import * as String from "effect/String"
import * as Assets from "./Assets.ts"
import { bakeFixedStrokes } from "./internal/render/bake.ts"
import { facesOf, fontsInto } from "./internal/render/faces.ts"
import { poolSession, webThread } from "./internal/render/pool.ts"
import type { Thread as PoolThread } from "./internal/render/pool.ts"
import { drawFrame, FACE, pictureAt } from "./internal/render/resvg.ts"
import type { Tree } from "./internal/render/resvg.ts"
import { dropUnseen } from "./internal/render/unseen.ts"
import { safeCssValue } from "./internal/scene/svg.ts"
import * as Svg from "./Svg.ts"

/**
 * Why a PNG or a rasterizer failed: `reason` says it in words, and `cause` keeps what was thrown or failed beneath,
 * when there was something (a custom rasterizer's engine rejecting, say).
 */
// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class PngError extends /*#__PURE__*/ Schema.TaggedError<PngError>()("PngError", {
  reason: Schema.String,
  cause: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Defect())
}) {}

/** How a session returns each frame: raw pixels (4 bytes a pixel, row by row, straight alpha) or PNG. */
export type Format = "rgba" | "png"

/** A session's setup: its scale and format, and what every frame may need. */
export interface SessionOptions {
  /** Device pixels per CSS pixel. */
  readonly scale: number
  readonly format: Format
  /** TrueType or OpenType files the frames' text names, beside the default face. */
  readonly fonts?: ReadonlyArray<Uint8Array> | undefined
  /**
   * The bytes of each picture the frames name by an http(s) address they cannot load themselves (one on a domain that
   * never resolves, such as `.invalid`), keyed by that address.
   */
  readonly images?: ReadonlyMap<string, Uint8Array> | undefined
}

/** A frame as a session drew it: its bytes in the session's format and its size in device pixels. */
export interface Raster {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  /** Whether `data` is the `target` handed to `Session.render`, refilled, rather than a new buffer. */
  readonly filled?: boolean | undefined
}

/**
 * Many frames with one setup. Each frame is SVG whose colours are written as they are (`colorMode: "literal"`) and
 * whose faces are the session's (`font: "none"`); `images` hands over pictures that frame alone draws, beside the
 * session's. `target` is a buffer the frame's raw pixels may be drawn into when it is exactly their size: the caller
 * gives it up, and the frame's `data` is that buffer refilled or, where the session draws into none, a new one.
 * `concurrency` is how many frames it draws at once.
 */
export interface Session {
  readonly render: (
    svg: string,
    images?: ReadonlyMap<string, Uint8Array>,
    target?: Uint8Array
  ) => Effect.Effect<Raster, PngError>
  readonly concurrency: number
}

/** How `rasterize` draws: device pixels per CSS pixel, the pictures the SVG names, and the faces it reads. */
export interface RasterizeOptions {
  readonly scale: number
  readonly images?: ReadonlyMap<string, Uint8Array> | undefined
  /**
   * TrueType or OpenType files beside the default face. Without them, the faces the SVG embeds as TrueType or
   * OpenType data URLs inside its `<style>` are read.
   */
  readonly fonts?: ReadonlyArray<Uint8Array> | undefined
}

/**
 * SVG text to PNG bytes, `scale` device pixels per CSS pixel. The SVG is drawn as it is written: an SVG that reads
 * custom properties (`Svg.write`'s `"variables"`) is drawn without them, so a caller writes it with
 * `colorMode: "literal"`. `images` holds the bytes of each picture the SVG names by an http(s) address it cannot load
 * itself, keyed by that address: resvg asks for those alone, so a picture named by a relative path or a bare name is
 * not drawn. An address on a domain that never resolves (`.invalid`, RFC 2606) is one nothing fetches. `session`,
 * where a rasterizer has one, opens a session for many frames; without it, `Frames` rasterizes each frame as a PNG.
 */
export class Rasterizer extends /*#__PURE__*/ Context.Service<Rasterizer, {
  readonly rasterize: (svg: string, options: RasterizeOptions) => Effect.Effect<Uint8Array, PngError>
  readonly session?: ((options: SessionOptions) => Effect.Effect<Session, PngError, Scope.Scope>) | undefined
}>()("effect-diagram/Png/Rasterizer") {}

const badScale = (scale: number): PngError | undefined =>
  Number.isFinite(scale) && scale > 0
    ? undefined
    : new PngError({ reason: `scale must be a positive finite number, got ${scale}` })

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

/** The colour behind the marks: the look's canvas, else the scene's, else white; any other background as it is. */
const backgroundOf = (scene: Scene.Scene, options: WriteOptions | undefined, scheme: "light" | "dark"): string => {
  const background = options?.background ?? "canvas"
  if (background !== "canvas") return background
  const [look, own] = [options?.look, scene.palette["canvas"]]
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
  return Svg.write(bakeFixedStrokes(dropUnseen(scene)), {
    scheme,
    colorMode: "literal",
    font: "none",
    background: backgroundOf(scene, options, scheme),
    images: named
  })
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

/**
 * The scene as a PNG at `scale` (2), on its `background` (`WriteOptions`): written with literal colours and no faces,
 * its faces read through `Text.Fonts` and handed to the rasterizer as bytes, its pictures read through `Assets` when
 * the program has one and handed over the same way, and its lines that keep their width drawn so that resvg keeps
 * them. A rasterizer is optional (PAT-03): a program without one fails with a `PngError` that names the layers to
 * provide.
 */
export const write: {
  (
    options?: WriteOptions
  ): (scene: Scene.Scene) => Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
  (scene: Scene.Scene, options?: WriteOptions): Effect.Effect<Uint8Array, PngError | Text.FontError, Text.Fonts>
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]),
  /*#__PURE__*/ Effect.fn("effect-diagram/Png/write")(function*(scene: Scene.Scene, options?: WriteOptions) {
    const scale = options?.scale ?? 2
    const invalid = badScale(scale)
    if (invalid !== undefined) return yield* invalid
    const rasterizer = yield* Effect.serviceOption(Rasterizer).pipe(
      Effect.flatMap(Effect.fromOption),
      Effect.mapError(() =>
        new PngError({ reason: "no rasterizer: provide Png.layerWasm, Png.layerNative or Png.layerAuto for PNGs" })
      )
    )
    const pictures = yield* Assets.pictures(scene)
    const [named, images] = [new Map<string, string>(), new Map<string, Uint8Array>()]
    for (const [href, r] of pictures) {
      const at = pictureAt(images.size)
      named.set(href, at)
      images.set(at, r.bytes)
    }
    const fonts = yield* faces(scene)
    const svg = literalSvg(scene, options, (href) => named.get(href))
    return yield* rasterizer.rasterize(svg, { scale, fonts, ...(images.size > 0 && { images }) })
  })
)

const LONGEST = 8000
const NO_IMAGES: ReadonlyMap<string, Uint8Array> = /*#__PURE__*/ new Map()
const STYLE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi

/** The faces embedded inside `<style>` that resvg reads: TrueType and OpenType data URLs. */
const embedded = (svg: string): Array<Uint8Array> => {
  const out: Array<Uint8Array> = []
  for (const [, , css = ""] of String.matchAll(svg, STYLE)) {
    for (
      const [, data = ""] of String.matchAll(css, /url\("data:font\/(?:ttf|otf|sfnt);base64,([A-Za-z0-9+/=]+)"\)/g)
    ) {
      const r = Base64.decode(data)
      if (Result.isSuccess(r)) out.push(r.success)
    }
  }
  return out
}

const failed = (cause: unknown) =>
  new PngError({ reason: cause instanceof Error ? cause.message : globalThis.String(cause) })

/** resvg is an optional peer dependency: a host without it is told which package to install. */
const missing = (pkg: string) => (cause: unknown) =>
  new PngError({
    reason: `PNGs need ${pkg}, an optional peer dependency that did not load (${
      failed(cause).reason
    }): install it beside effect-diagram, as \`bun add ${pkg}\``
  })

/** A reader of SVG: at a scale, with the faces it was made with beside the default face. */
type Parse = (svg: string, scale: number) => Tree

/**
 * A resvg: a reader with some faces beside the default face, ready while the scope is open (the native one reads
 * faces from files only), and a session.
 */
interface Engine {
  readonly reader: (fonts: ReadonlyArray<Uint8Array>) => Effect.Effect<Parse, PngError, Scope.Scope>
  readonly session: (options: SessionOptions) => Effect.Effect<Session, PngError, Scope.Scope>
}

/** Each picture `images` holds, handed to the tree that names it. */
const resolved = (tree: Tree, images: ReadonlyMap<string, Uint8Array>): Tree => {
  if (images.size === 0) return tree
  for (const href of tree.imagesToResolve()) {
    if (typeof href !== "string") continue
    const bytes = images.get(href)
    if (bytes !== undefined) tree.resolveImage(href, bytes)
  }
  return tree
}

/** SVG text to PNG, fitted so its longer side stays within `LONGEST`: one parse, or two when it must shrink. */
const pngOf = (parse: Parse, svg: string, scale: number, images: ReadonlyMap<string, Uint8Array>): Uint8Array => {
  const first = resolved(parse(svg, scale), images)
  let fitted: Tree | undefined
  try {
    const longest = Math.max(first.width, first.height) * scale
    fitted = longest <= LONGEST ? first : resolved(parse(svg, (scale * LONGEST) / longest), images)
    const image = fitted.render()
    try {
      return image.asPng()
    } finally {
      image.free?.()
    }
  } finally {
    if (fitted !== undefined && fitted !== first) fitted.free?.()
    first.free?.()
  }
}

/**
 * A session that draws each frame on the calling fiber, one at a time, into the buffer handed over when it is the
 * frame's size (resvg's own copy of the pixels is dropped as soon as they are copied in), else into a new one.
 */
const inPlace = (engine: Engine, options: SessionOptions): Effect.Effect<Session, PngError, Scope.Scope> => {
  const invalid = badScale(options.scale)
  if (invalid !== undefined) return Effect.fail(invalid)
  const setup = { format: options.format, images: options.images ?? NO_IMAGES }
  return Effect.map(engine.reader(options.fonts ?? []), (parse) => ({
    concurrency: 1,
    render: (svg, images, target) =>
      Effect.try({
        try: () => drawFrame((text) => parse(text, options.scale), setup, svg, images, target),
        catch: failed
      })
  }))
}

/**
 * A rasterizer over an engine loaded on its first use and kept while the layer is open (`RcRef`); a load that fails
 * leaves nothing kept, so the next use tries again.
 */
const serviceOf = (load: Effect.Effect<Engine, PngError, Scope.Scope>) =>
  Effect.map(RcRef.make({ acquire: load, idleTimeToLive: Duration.infinity }), (ref) =>
    Rasterizer.of({
      rasterize: (text, { fonts, images = NO_IMAGES, scale }) => {
        const invalid = badScale(scale)
        if (invalid !== undefined) return Effect.fail(invalid)
        return Effect.scoped(
          Effect.flatMap(RcRef.get(ref), (engine) =>
            Effect.flatMap(engine.reader(fonts ?? embedded(text)), (parse) =>
              Effect.try({
                try: () =>
                  pngOf(parse, text, scale, images),
                catch: failed
              })))
        )
      },
      session: (options) =>
        Effect.flatMap(RcRef.get(ref), (engine) => engine.session(options))
    }))

/** The default face's weights, as files beside the module. */
const faceFile = (weight: number): Effect.Effect<URL, PngError> =>
  Effect.mapError(Effect.fromResult(Url.fromString(`../fonts/geist-${weight}.ttf`, import.meta.url)), failed)

const WEIGHTS: ReadonlyArray<number> = [400, 500, 600]

/** resvg's font setup: the faces given, then the default face, which every generic family is. */
const fontOptions = <A>(given: ReadonlyArray<A>, faces: ReadonlyArray<A>) => ({
  defaultFontFamily: FACE,
  sansSerifFamily: FACE,
  monospaceFamily: FACE,
  fonts: [...given, ...faces]
})

const WASM = "@resvg/resvg-wasm"

/** resvg's WASM set up in this process: its module keeps that it was, so a second layer's setup is already done. */
const initialized = (
  resvg: { readonly initWasm: (wasm: WebAssembly.Module) => Promise<void> },
  wasm: WebAssembly.Module
) =>
  Effect.tryPromise({ try: () => resvg.initWasm(wasm), catch: failed }).pipe(
    Effect.catchIf((e) => String.includes(e.reason, "Already initialized"), () => Effect.void)
  )

/**
 * resvg in WASM: the module, its WASM compiled once, and the default face's weights, read through the platform.
 * With `pool`, sessions draw on its workers.
 */
const wasmEngine = (fs: FileSystem.FileSystem, path: Path.Path, pool: Pooling | undefined) =>
  Effect.gen(function*() {
    const read = (url: URL) => Effect.mapError(Effect.flatMap(path.fromFileUrl(url), fs.readFile), failed)
    const resvg = yield* Effect.tryPromise({ try: () => import("@resvg/resvg-wasm"), catch: missing(WASM) })
    const where = Effect.flatMap(
      Effect.try({ try: () => import.meta.resolve(`${WASM}/index_bg.wasm`), catch: missing(WASM) }),
      (href) => Effect.mapError(Effect.fromResult(Url.fromString(href)), missing(WASM))
    )
    const bytes = yield* Effect.flatMap(where, read)
    const module = yield* Effect.tryPromise({ try: () => WebAssembly.compile(new Uint8Array(bytes)), catch: failed })
    yield* initialized(resvg, module)
    const faces = yield* Effect.forEach(WEIGHTS, (w) => Effect.flatMap(faceFile(w), read), { concurrency: 1 })
    const engine: Engine = {
      reader: (given) => {
        const { fonts, ...names } = fontOptions(given, faces)
        const font = { fontBuffers: fonts, ...names }
        return Effect.succeed((svg, value) => new resvg.Resvg(svg, { fitTo: { mode: "zoom", value }, font }))
      },
      session: (options) =>
        pool === undefined
          ? inPlace(engine, options)
          : pooled(module, fontOptions(options.fonts ?? [], faces).fonts, pool, options)
    }
    return engine
  })

/** The worker threads a pool takes unless told: one fewer than the machine's cores, so the main thread keeps one. */
const defaultSize = (): number =>
  Math.max(1, (typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency) - 1)

/**
 * A worker thread a host starts for `layerWasmPool` where there are no Web Workers (Node's `worker_threads`): messages
 * posted to it with what they hand over rather than copy, its answers and failures, and its end.
 */
export interface Thread {
  readonly post: (message: unknown, transfer: ReadonlyArray<unknown>) => void
  /** Where the thread's answers go from now on, replacing where they went before. */
  readonly listen: (onMessage: (data: unknown) => void, onError: (reason: string) => void) => void
  readonly terminate: () => void
}

/** A pool's workers: how many, and how a host starts one (`layerWasmPool`'s `spawn`), Web Workers unless given. */
interface Pooling {
  readonly size: number
  readonly spawn: ((module: string) => Thread) | undefined
}

/** Web Workers, each started from a one-line module that imports the worker at `href` and runs it. */
const webSpawn = (href: string): Effect.Effect<() => PoolThread, PngError, Scope.Scope> =>
  Effect.gen(function*() {
    if (typeof Worker === "undefined") {
      return yield* new PngError({
        reason: "layerWasmPool needs Web Workers (Bun, Deno or a browser) or a host's spawn: use layerWasm"
      })
    }
    // A URL's text holds no quote: it is percent-encoded, so it is written into the module as it is.
    const boot = yield* Effect.acquireRelease(
      Effect.sync(() =>
        URL.createObjectURL(new Blob([`import { run } from "${href}"; run()`], { type: "text/javascript" }))
      ),
      (url) => Effect.sync(() => URL.revokeObjectURL(url))
    )
    return () => webThread(new Worker(boot, { type: "module" }))
  })

/** A session over the pool's workers, each running the worker module beside this one. */
const pooled = (
  wasm: WebAssembly.Module,
  fonts: ReadonlyArray<Uint8Array>,
  pool: Pooling,
  options: SessionOptions
): Effect.Effect<Session, PngError, Scope.Scope> =>
  Effect.gen(function*() {
    const invalid = badScale(options.scale)
    if (invalid !== undefined) return yield* invalid
    // The worker beside this module, as source (.ts) or as built (.js).
    const ext = String.endsWith(".ts")(import.meta.url) ? "ts" : "js"
    const worker = yield* Effect.mapError(
      Effect.fromResult(Url.fromString(`./internal/render/worker.${ext}`, import.meta.url)),
      failed
    )
    const host = pool.spawn
    const spawn = host === undefined ? yield* webSpawn(worker.href) : () => host(worker.href)
    const session = yield* poolSession(spawn, pool.size, {
      wasm,
      fonts,
      images: [...(options.images ?? NO_IMAGES)],
      scale: options.scale,
      format: options.format
    })
    return {
      concurrency: pool.size,
      render: (svg, images, target) =>
        Effect.mapError(session.render(svg, images, target), (reason) => new PngError({ reason }))
    }
  })

/** How many workers a pool takes: as given, else one fewer than the machine's cores. */
const sizeOf = (size: number | undefined): number => Math.max(1, Math.floor(size ?? defaultSize()))

const wasmService = (pool: Pooling | undefined) =>
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    return yield* serviceOf(wasmEngine(fs, path, pool))
  })

/**
 * resvg in WASM, with the default face: the module, its WASM and the face's three weights are read on the first PNG,
 * once per layer (a failed load is tried again on the next PNG), so a command that draws none never loads them, and
 * a host without them fails only its PNGs. Its sessions draw one frame at a time, on the calling fiber.
 * @stability unstable
 */
export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(Rasterizer, /*#__PURE__*/ wasmService(undefined))

/**
 * `layerWasm`, with sessions that draw on `size` worker threads (one fewer than the machine's cores unless given),
 * each holding resvg in WASM set up once with the session's fonts and pictures; the workers end with the session.
 * They are Web Workers unless the host gives `spawn`, which starts a thread that imports `module` (a URL) and calls its
 * `run` with the thread's port (Node's `worker_threads`: `parentPort`). Sessions fail where there are neither; PNGs
 * are drawn on the calling fiber, as `layerWasm` draws them.
 * @stability unstable
 */
export const layerWasmPool = (
  options?: {
    readonly size?: number | undefined
    readonly spawn?: ((module: string) => Thread) | undefined
  }
): Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(Rasterizer, wasmService({ size: sizeOf(options?.size), spawn: options?.spawn }))

/** What the native resvg module gives: its `Resvg`, read at run time (its own types would bring Node's globals). */
interface Native {
  readonly Resvg: new(svg: string, options: object) => Tree
}

const isNative = (m: unknown): m is Native => Predicate.hasProperty(m, "Resvg") && Predicate.isFunction(m.Resvg)

/** Imported by a name the type checker does not follow. */
const NATIVE = "@resvg/resvg-js"

/** FNV-1a over every byte of some faces: the key their files are kept under. */
const digestOf = (fonts: ReadonlyArray<Uint8Array>): string => {
  let h = 0x811c9dc5
  // pattern-exception: PAT-04 — a hash over a face's every byte (no Effect form: typed-array math)
  for (const bytes of fonts) {
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ (bytes[i] ?? 0), 0x01000193)
    h = Math.imul(h ^ bytes.length, 0x01000193)
  }
  return `${fonts.length}:${(h >>> 0).toString(36)}`
}

/** Some faces, equal to others by their bytes: the key `layerNative` keeps their files under. */
class FontSet implements Equal.Equal {
  readonly fonts: ReadonlyArray<Uint8Array>
  readonly digest: string
  constructor(fonts: ReadonlyArray<Uint8Array>) {
    this.fonts = fonts
    this.digest = digestOf(fonts)
  }
  [Equal.symbol](that: Equal.Equal): boolean {
    return that instanceof FontSet && that.digest === this.digest
  }
  [Hash.symbol](): number {
    return Hash.string(this.digest)
  }
}

/** How many sets of faces `layerNative` keeps as files at once. */
const KEPT_FACES = 16

const nativeService = /*#__PURE__*/ Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  /** Faces as files, in a folder kept while the set is (`ScopedCache`): removed when it is dropped or the layer ends. */
  const filesOf = (set: FontSet) =>
    Effect.gen(function*() {
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-fonts-" })
      return yield* Effect.forEach(set.fonts, (bytes, i) => {
        const file = path.join(dir, `face-${i}.ttf`)
        return Effect.as(fs.writeFile(file, bytes), file)
      }, { concurrency: 1 })
    }).pipe(Effect.mapError(failed))
  const load = Effect.gen(function*() {
    const resvg: unknown = yield* Effect.tryPromise({ try: () => import(NATIVE), catch: missing(NATIVE) })
    if (!isNative(resvg)) return yield* missing(NATIVE)("it has no Resvg")
    const faces = yield* Effect.mapError(
      Effect.forEach(WEIGHTS, (w) => Effect.flatMap(faceFile(w), (url) => path.fromFileUrl(url)), {
        concurrency: 1
      }),
      failed
    )
    const files = yield* ScopedCache.make({ lookup: filesOf, capacity: KEPT_FACES })
    const engine: Engine = {
      reader: (given) =>
        Effect.map(
          given.length === 0
            ? Effect.succeed<ReadonlyArray<string>>([])
            : ScopedCache.get(files, new FontSet(given)),
          (paths) => {
            const { fonts, ...names } = fontOptions(paths, faces)
            const font = { loadSystemFonts: false, fontFiles: fonts, ...names }
            return (svg, value) => new resvg.Resvg(svg, { fitTo: { mode: "zoom", value }, font })
          }
        ),
      session: (options) => inPlace(engine, options)
    }
    return engine
  })
  return yield* serviceOf(load)
})

/**
 * resvg as a native module (`@resvg/resvg-js`), with the default face and no system fonts (so a PNG is the same on
 * every machine). It reads faces from files only: faces given as bytes are written to a temporary folder, kept for
 * the next PNG or session that names the same faces (the last 16 sets) and removed with the layer. Its sessions draw
 * one frame at a time, on the calling fiber.
 * @stability unstable
 */
export const layerNative: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(Rasterizer, nativeService)

/** A layer that builds only where `pkg` loads, so `layerAuto` falls through to the next. */
const where = <E, R>(pkg: string, service: Effect.Effect<Rasterizer["Service"], E, R>) =>
  Layer.effect(
    Rasterizer,
    Effect.andThen(Effect.tryPromise({ try: () => import(pkg), catch: missing(pkg) }), service)
  )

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
  /*#__PURE__*/ Layer.catchCause(() =>
    where(
      WASM,
      Effect.suspend(() =>
        typeof Worker === "undefined"
          ? Effect.fail(new PngError({ reason: "no Web Workers here" }))
          : wasmService({ size: sizeOf(undefined), spawn: undefined })
      )
    )
  ),
  /*#__PURE__*/ Layer.catchCause(() => layerWasm)
)
