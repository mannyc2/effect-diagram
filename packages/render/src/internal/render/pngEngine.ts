/**
 * The resvg engines behind `Png`'s layers: resvg in WASM (each frame on the calling fiber, or a session's frames on a
 * pool of workers) and resvg as a native module, each loaded on its first use and kept while its layer is open
 * (`RcRef`; a load that fails is tried again), and the rasterizer service over one.
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as RcRef from "effect/RcRef"
import type * as Scope from "effect/Scope"
import * as ScopedCache from "effect/ScopedCache"
import * as String from "effect/String"
import * as Worker from "effect/workers/Worker"
import { resvgFace } from "./dataUrl.ts"
import { FontSet } from "./faces.ts"
import { pooled } from "./pool.ts"
import { badScale, failed, missing, PngError, Rasterizer } from "./rasterizer.ts"
import type { Session, SessionOptions } from "./rasterizer.ts"
import { drawFrame, FACE, pngOf } from "./resvg.ts"
import type { Parse, Tree } from "./resvg.ts"

const NO_IMAGES: ReadonlyMap<string, Uint8Array> = /*#__PURE__*/ new Map()
const STYLE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi
const CSS_URL = /url\("([^"]*)"\)/g

/** The faces embedded inside `<style>` that resvg reads: TrueType and OpenType data URLs. */
const embedded = (svg: string): Array<Uint8Array> => {
  const out: Array<Uint8Array> = []
  for (const [, , css = ""] of String.matchAll(svg, STYLE)) {
    for (const [, src = ""] of String.matchAll(css, CSS_URL)) {
      const face = resvgFace(src)
      if (face !== undefined) out.push(face)
    }
  }
  return out
}

/**
 * A resvg: a reader with some faces beside the default face, ready while the scope is open (the native one reads
 * faces from files only), and a session.
 */
interface Engine {
  readonly reader: (fonts: ReadonlyArray<Uint8Array>) => Effect.Effect<Parse, PngError, Scope.Scope>
  readonly session: (options: SessionOptions) => Effect.Effect<Session, PngError, Scope.Scope>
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
const serviceOf = (load: Effect.Effect<Engine, PngError, Scope.Scope>, engine: string) =>
  Effect.map(RcRef.make({ acquire: load, idleTimeToLive: Duration.infinity }), (ref) =>
    Rasterizer.of({
      engine,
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

/** The default face's weights, as the package's own files (`fonts/`, three folders up from this module). */
const faceFile = (weight: number): Effect.Effect<URL, PngError> =>
  Effect.mapError(Effect.fromResult(Url.fromString(`../../../fonts/geist-${weight}.ttf`, import.meta.url)), failed)

const WEIGHTS: ReadonlyArray<number> = [400, 500, 600]

/** resvg's font setup: the faces given, then the default face, which every generic family is. */
const fontOptions = <A>(given: ReadonlyArray<A>, faces: ReadonlyArray<A>) => ({
  defaultFontFamily: FACE,
  sansSerifFamily: FACE,
  monospaceFamily: FACE,
  fonts: [...given, ...faces]
})

export const WASM = "@resvg/resvg-wasm"

/** resvg's WASM set up in this process: its module keeps that it was, so a second layer's setup is already done. */
const initialized = (
  resvg: { readonly initWasm: (wasm: WebAssembly.Module) => Promise<void> },
  wasm: WebAssembly.Module
) =>
  Effect.tryPromise({ try: () => resvg.initWasm(wasm), catch: failed }).pipe(
    Effect.catchIf((e) => String.includes(e.reason, "Already initialized"), () => Effect.void)
  )

/** A pool's workers: how many, and the host's platform and spawner that start them. */
interface Pooling {
  readonly size: number
  readonly platform: Worker.WorkerPlatform["Service"]
  readonly spawner: Worker.SpawnerFn
}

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
          : pooled(module, fontOptions(options.fonts ?? [], faces).fonts, pool.size, options).pipe(
            Effect.provideService(Worker.WorkerPlatform, pool.platform),
            Effect.provideService(Worker.Spawner, pool.spawner)
          )
    }
    return engine
  })

/** The worker threads a pool takes unless told: one fewer than the machine's cores, so the main thread keeps one. */
const defaultSize = (): number =>
  Math.max(1, (typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency) - 1)

/** How many workers a pool takes: as given, else one fewer than the machine's cores. */
export const sizeOf = (size: number | undefined): number => Math.max(1, Math.floor(size ?? defaultSize()))

export const wasmService = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return yield* serviceOf(wasmEngine(fs, path, undefined), "resvg-wasm")
})

/** resvg in WASM on `size` workers, started through the host's `Worker.WorkerPlatform` and `Worker.Spawner`. */
export const wasmPoolService = (size: number) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const pool: Pooling = { size, platform: yield* Worker.WorkerPlatform, spawner: yield* Worker.Spawner }
    return yield* serviceOf(wasmEngine(fs, path, pool), "resvg-wasm-pool")
  })

/** What the native resvg module gives: its `Resvg`, read at run time (its own types would bring Node's globals). */
interface Native {
  readonly Resvg: new(svg: string, options: object) => Tree
}

const isNative = (m: unknown): m is Native => Predicate.hasProperty(m, "Resvg") && Predicate.isFunction(m.Resvg)

/** Imported by a name the type checker does not follow. */
export const NATIVE = "@resvg/resvg-js"

/** How many sets of faces `layerNative` keeps as files at once. */
const KEPT_FACES = 16

export const nativeService = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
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
  return yield* serviceOf(load, "resvg-native")
})

/** A layer that builds only where `pkg` loads, so `layerAuto` falls through to the next. */
export const where = <E, R>(pkg: string, service: Effect.Effect<Rasterizer["Service"], E, R>) =>
  Layer.effect(
    Rasterizer,
    Effect.andThen(Effect.tryPromise({ try: () => import(pkg), catch: missing(pkg) }), service)
  )
