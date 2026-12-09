/**
 * Pictures for the writers that carry them. `Assets` turns an image's address (`Scene.Image`'s `href`) into its bytes
 * and media type, and reads a picture's own size from its header (`probe`): `layerFiles` reads under one folder
 * through `FileSystem` and `Path` (an `asset:` id names a file there), and `layerMemory` serves a map of addresses.
 * Each layer reads an address once and keeps what it read, so the frames of a video load a picture once. Raster data
 * URLs decode in place, with or without a service.
 *
 * Writers read the service where the program has one (`Effect.serviceOption`) and need it nowhere else:
 * `Svg.writeSelfContained` inlines pictures as data URLs, and `Png` hands the rasterizer their bytes beside the SVG,
 * never inside it. A picture nothing resolves is drawn as a dashed placeholder, and a warning says which and why.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Scene from "./Scene.ts"

// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class AssetError extends /*#__PURE__*/ Schema.TaggedError<AssetError>()("AssetError", {
  href: Schema.String,
  reason: Schema.String
}) {}

/** The raster kinds a picture may be. */
export type Mime = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif"

/** A picture's bytes and their kind, read from the bytes themselves. */
export interface Resolved {
  readonly bytes: Uint8Array
  readonly mime: Mime
}

/** A picture's own size, in pixels. */
export interface Size {
  readonly width: number
  readonly height: number
}

/** Pictures by address: their bytes, and their size from their header. */
export class Assets extends /*#__PURE__*/ Context.Service<Assets, {
  readonly resolve: (href: string) => Effect.Effect<Resolved, AssetError>
  readonly probe: (href: string) => Effect.Effect<Size, AssetError>
}>()("effect-diagram/Assets/Assets") {}

// Pictures by their first bytes -------------------------------------------------------------------------------------

const ENCODER = /*#__PURE__*/ new TextEncoder()
/** Whether the bytes at `at` spell `s`, a signature in ASCII. */
const ascii = (b: Uint8Array, at: number, s: string) => {
  const want = ENCODER.encode(s)
  for (let i = 0; i < want.length; i++) if (b[at + i] !== want[i]) return false
  return true
}
const u16be = (b: Uint8Array, at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0)
const u16le = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8)
const u24le = (b: Uint8Array, at: number) => u16le(b, at) | ((b[at + 2] ?? 0) << 16)
const u32be = (b: Uint8Array, at: number) => u16be(b, at) * 65536 + u16be(b, at + 2)

/** A picture's kind from its signature; none for anything else, SVG included. */
export const mimeOf = (b: Uint8Array): Mime | undefined =>
  b[0] === 0x89 && ascii(b, 1, "PNG\r\n\u001a\n")
    ? "image/png"
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
    ? "image/jpeg"
    : ascii(b, 0, "GIF8")
    ? "image/gif"
    : ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")
    ? "image/webp"
    : ascii(b, 4, "ftyp") && (ascii(b, 8, "avif") || ascii(b, 8, "avis"))
    ? "image/avif"
    : undefined

/** A JPEG's size from its first frame header (SOF0 to SOF15, but the tables that share their markers). */
const jpegSize = (b: Uint8Array): Size | undefined => {
  let at = 2
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return undefined
    const marker = b[at + 1] ?? 0
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (
      Number.between(marker, { minimum: 0xc0, maximum: 0xcf }) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    ) {
      return { width: u16be(b, at + 7), height: u16be(b, at + 5) }
    }
    at += 2 + u16be(b, at + 2)
  }
  return undefined
}

/** A WebP's size from its first chunk: lossy (`VP8 `), lossless (`VP8L`) or extended (`VP8X`). */
const webpSize = (b: Uint8Array): Size | undefined =>
  ascii(b, 12, "VP8 ")
    ? { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
    : ascii(b, 12, "VP8L")
    ? {
      width: 1 + ((b[21] ?? 0) | (((b[22] ?? 0) & 0x3f) << 8)),
      height: 1 + (((b[22] ?? 0) >> 6) | ((b[23] ?? 0) << 2) | (((b[24] ?? 0) & 0x0f) << 10))
    }
    : ascii(b, 12, "VP8X")
    ? { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) }
    : undefined

/** An AVIF's size from its first image spatial extents (`ispe`) box, within the first 64 KB. */
const avifSize = (b: Uint8Array): Size | undefined => {
  const end = Math.min(b.length - 16, 65536)
  for (let at = 4; at < end; at++) {
    if (b[at] === 0x69 && ascii(b, at, "ispe")) return { width: u32be(b, at + 8), height: u32be(b, at + 12) }
  }
  return undefined
}

/** Where each kind keeps its size. */
const SIZES: { readonly [K in Mime]: (b: Uint8Array) => Size | undefined } = {
  "image/png": (b) => ({ width: u32be(b, 16), height: u32be(b, 20) }),
  "image/gif": (b) => ({ width: u16le(b, 6), height: u16le(b, 8) }),
  "image/jpeg": jpegSize,
  "image/webp": webpSize,
  "image/avif": avifSize
}

/** A picture's own size from its header; none when the header does not read. */
export const sizeOf = (b: Uint8Array): Size | undefined => {
  const mime = mimeOf(b)
  const size = mime === undefined ? undefined : SIZES[mime](b)
  return size !== undefined && size.width > 0 && size.height > 0 ? size : undefined
}

// Resolving ---------------------------------------------------------------------------------------------------------

const DATA = /^data:image\/[a-z]+;base64,/i

/** A short form of an address for messages: data URLs and long ones cut. */
const shown = (href: string) => (href.length > 80 ? `${String.slice(href, 0, 64)}… (${href.length} characters)` : href)
const refuse = (href: string, reason: string) => new AssetError({ href: shown(href), reason })

/** An address's bytes: a raster data URL decoded here, anything else through `load`. */
const read = (href: string, load: (href: string) => Effect.Effect<Uint8Array, AssetError>) => {
  if (Scene.safeImageHref(href) === undefined) return Effect.fail(refuse(href, "the address is refused"))
  if (!DATA.test(href)) return load(href)
  const bytes = Base64.decode(String.replace(href, DATA, ""))
  return Result.isSuccess(bytes) ? Effect.succeed(bytes.success) : Effect.fail(refuse(href, "its data does not decode"))
}

const resolveWith = (load: (href: string) => Effect.Effect<Uint8Array, AssetError>) => (href: string) =>
  Effect.flatMap(read(href, load), (bytes) => {
    const mime = mimeOf(bytes)
    return mime === undefined
      ? Effect.fail(refuse(href, "it is not a PNG, JPEG, WebP, GIF or AVIF picture"))
      : Effect.succeed({ bytes, mime })
  })

/** The most pictures a layer keeps. */
const KEPT = 256

/** Without a service: raster data URLs decode, and nothing else resolves. */
const alone = /*#__PURE__*/ resolveWith((href) => Effect.fail(refuse(href, "no Assets service resolves it")))

/** The service over `load`: each address read once, what reads kept, what fails tried again next time. */
const make = (load: (href: string) => Effect.Effect<Uint8Array, AssetError>) =>
  Effect.map(
    Cache.makeWith(resolveWith(load), {
      capacity: KEPT,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)
    }),
    (cache) => {
      const resolve = (href: string) => Cache.get(cache, href)
      return Assets.of({
        resolve,
        probe: (href) =>
          Effect.flatMap(resolve(href), (r) => {
            const size = sizeOf(r.bytes)
            return size === undefined ? Effect.fail(refuse(href, "its size does not read")) : Effect.succeed(size)
          })
      })
    }
  )

const isMap = (p: unknown): p is ReadonlyMap<string, Uint8Array> => p instanceof Map

/**
 * Pictures from a map of addresses to bytes: tests, and pages that hold their pictures.
 * @stability unstable
 */
export const layerMemory = (
  pictures: ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>
): Layer.Layer<Assets> =>
  Layer.effect(
    Assets,
    make((href) => {
      const bytes = isMap(pictures) ? pictures.get(href) : Record.has(pictures, href) ? pictures[href] : undefined
      return bytes === undefined ? Effect.fail(refuse(href, "no picture has this address")) : Effect.succeed(bytes)
    })
  )

const decoded = (s: string) => Effect.try({ try: () => decodeURIComponent(s), catch: () => undefined })

/**
 * Pictures from files under `root`: an `asset:` id and a relative address both name a file there (its query and
 * fragment dropped, `%` escapes decoded). An address that leaves the folder, through `..` or a link, is refused, and so
 * is a web address: this layer reads no network.
 * @stability unstable
 */
export const layerFiles = (root: string): Layer.Layer<Assets, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Assets,
    Effect.gen(function*() {
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const home = path.resolve(root)
      const under = (file: string, base: string) => {
        const rel = path.relative(base, file)
        return rel === "" || !(String.startsWith(rel, "..") || path.isAbsolute(rel))
      }
      return yield* make((href) =>
        Effect.gen(function*() {
          if (/^https?:/i.test(href)) return yield* refuse(href, "layerFiles reads files, not web addresses")
          const name = yield* Effect.mapError(
            decoded(String.replace(String.replace(href, /^asset:/i, ""), /[?#].*$/, "")),
            () => refuse(href, "its % escapes do not decode")
          )
          const file = path.join(home, name)
          if (!under(file, home)) return yield* refuse(href, "it leaves the assets folder")
          const fail = (e: { readonly message: string }) => refuse(href, e.message)
          const [real, realHome] = yield* Effect.mapError(
            Effect.all([fs.realPath(file), fs.realPath(home)], { concurrency: 2 }),
            fail
          )
          if (!under(real, realHome)) return yield* refuse(href, "it links outside the assets folder")
          return yield* Effect.mapError(fs.readFile(real), fail)
        })
      )
    })
  )

// What writers read -------------------------------------------------------------------------------------------------

/** No pictures. */
const NONE: ReadonlyMap<string, Resolved> = /*#__PURE__*/ new Map()

/**
 * Every picture a scene's images name, through the program's `Assets` when it has one: each address's bytes and kind,
 * those nothing resolves left out with a warning (they draw as placeholders). Raster data URLs need no service.
 */
export const pictures = (scene: Scene.Scene): Effect.Effect<ReadonlyMap<string, Resolved>> =>
  resolveAll(Array.dedupe(Array.flatMap(scene.marks, (m) => (m._tag === "Image" ? [m.href] : []))))

/**
 * The pictures at `hrefs`, as `pictures` reads a scene's: through the program's `Assets` when it has one, those
 * nothing resolves left out with a warning. `Frames` reads every picture of a video's frames this way, once.
 */
export const resolveAll = (hrefs: ReadonlyArray<string>): Effect.Effect<ReadonlyMap<string, Resolved>> =>
  Effect.gen(function*() {
    if (hrefs.length === 0) return NONE
    const assets = yield* Effect.serviceOption(Assets)
    const resolve = Option.isSome(assets) ? assets.value.resolve : alone
    const found = yield* Effect.forEach(
      hrefs,
      (href) =>
        resolve(href).pipe(
          Effect.map((r): ReadonlyArray<readonly [string, Resolved]> => [[href, r]]),
          Effect.catch((e) =>
            Effect.as(Effect.logWarning(`missing-image: ${e.href}: ${e.reason}; drawn as a placeholder`), [])
          )
        ),
      { concurrency: 8 }
    )
    return new Map(Array.flatten(found))
  })

/** What `findAll` reads: each picture that resolves, and each address nothing resolves with why. */
export interface Found {
  readonly pictures: ReadonlyMap<string, Resolved>
  readonly missing: ReadonlyMap<string, AssetError>
}

/**
 * The pictures at `hrefs`, read as `resolveAll` reads them, and each address nothing resolves with why, both keyed by
 * the address. Nothing is logged: the caller reports the misses (an agent's answer has a `missing-image` problem each).
 * @stability unstable
 */
export const findAll: (hrefs: ReadonlyArray<string>) => Effect.Effect<Found> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Assets/findAll"
)(function*(hrefs) {
  const resolve = Option.match(yield* Effect.serviceOption(Assets), { onNone: () => alone, onSome: (a) => a.resolve })
  const tried = yield* Effect.forEach(
    hrefs,
    (href) => Effect.map(Effect.result(resolve(href)), (r) => [href, r] as const),
    { concurrency: 8 }
  )
  return {
    pictures: new Map(Array.flatMap(tried, ([href, r]) => (Result.isSuccess(r) ? [[href, r.success] as const] : []))),
    missing: new Map(Array.flatMap(tried, ([href, r]) => (Result.isFailure(r) ? [[href, r.failure] as const] : [])))
  }
})
