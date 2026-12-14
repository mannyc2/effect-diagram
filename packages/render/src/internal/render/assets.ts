/**
 * Pictures for the writers that carry them, with no file system: the `Assets` service, a picture's kind and size read
 * from its bytes, the resolution the writers read (`pictures`, `resolveAll`, `findAll`) and the memory layer. The
 * file layer is `assetFiles.ts`, so a page that writes SVG (a board among them) loads no `FileSystem` or `Path`.
 * `Assets.ts` re-exports both.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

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
type Size = Scene.Size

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
    : ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a")
    ? "image/gif"
    : ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")
    ? "image/webp"
    : ascii(b, 4, "ftyp") && (ascii(b, 8, "avif") || ascii(b, 8, "avis"))
    ? "image/avif"
    : undefined

/** Whether a JPEG marker is a frame header: SOF0 to SOF15, but DHT, JPG and DAC, which share their range. */
const isFrame = (m: number) =>
  Number.between(m, { minimum: 0xc0, maximum: 0xcf }) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc
/** Whether a JPEG marker stands alone, no length after it: TEM, RST0 to RST7, SOI. (EOI ends the picture.) */
const standsAlone = (m: number) => m === 0x01 || Number.between(m, { minimum: 0xd0, maximum: 0xd8 })

/**
 * Where a JPEG's next marker starts at or after `at`, as a decoder finds it: past entropy-coded data, its stuffed bytes
 * (FF 00) and restart markers, and past any other byte that is no marker.
 */
const nextMarker = (b: Uint8Array, at: number): number => {
  let i = at
  while (i + 1 < b.length) {
    const next = b[i + 1] ?? 0
    if (b[i] === 0xff && next !== 0x00 && !Number.between(next, { minimum: 0xd0, maximum: 0xd7 })) return i
    i++
  }
  return b.length
}

/** The larger of two sizes by their pixels. */
const larger = (
  a: Size | undefined,
  b: Size
): Size => (a !== undefined && a.width * a.height >= b.width * b.height ? a : b)

/**
 * A JPEG's size: the largest of its frame headers, every one a decoder may meet read, through its scans to EOI, and
 * markers with no length stepped over as such. A frame header cut short, or with no width or height (its height left
 * to a DNL marker), is no size.
 */
const jpegSize = (b: Uint8Array): Size | undefined => {
  let at = 2
  let size: Size | undefined
  while (at + 1 < b.length) {
    const marker = b[at + 1] ?? 0
    if (b[at] !== 0xff || marker === 0x00) at = nextMarker(b, at)
    else if (marker === 0xd9) break
    else if (marker === 0xff) at += 1
    else if (standsAlone(marker)) at += 2
    else {
      if (isFrame(marker)) {
        const frame = { width: u16be(b, at + 7), height: u16be(b, at + 5) }
        if (at + 9 > b.length || frame.width === 0 || frame.height === 0) return undefined
        size = larger(size, frame)
      }
      at += 2 + Math.max(2, u16be(b, at + 2))
      if (marker === 0xda) at = nextMarker(b, at)
    }
  }
  return size
}

/**
 * A WebP's size from its first chunk, read only where the chunk holds it whole: lossy (`VP8 `, its size after the start
 * code 9D 01 2A), lossless (`VP8L`, after its signature byte 2F) or extended (`VP8X`, its canvas). A header cut short is
 * no size, never 1 × 1.
 */
const webpSize = (b: Uint8Array): Size | undefined => {
  if (ascii(b, 12, "VP8 ")) {
    const whole = b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a
    return whole ? { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff } : undefined
  }
  if (ascii(b, 12, "VP8L")) {
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24)
    return b.length >= 25 && b[20] === 0x2f
      ? { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
      : undefined
  }
  return ascii(b, 12, "VP8X") && b.length >= 30 ? { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) } : undefined
}

/** An AVIF's size from its first image spatial extents (`ispe`) box, within the first 64 KB. */
const avifSize = (b: Uint8Array): Size | undefined => {
  const end = Math.min(b.length - 16, 65536)
  for (let at = 4; at < end; at++) {
    if (b[at] === 0x69 && ascii(b, at, "ispe")) return { width: u32be(b, at + 8), height: u32be(b, at + 12) }
  }
  return undefined
}

/** A PNG's size from its IHDR, which must be its first chunk, 13 bytes long, as every decoder requires. */
const pngSize = (b: Uint8Array): Size | undefined =>
  u32be(b, 8) === 13 && ascii(b, 12, "IHDR") && b.length >= 24
    ? { width: u32be(b, 16), height: u32be(b, 20) }
    : undefined

/** Where each kind keeps its size. */
const SIZES: { readonly [K in Mime]: (b: Uint8Array) => Size | undefined } = {
  "image/png": pngSize,
  // The logical screen descriptor, whole: its width and height, then its flags, background and aspect bytes.
  "image/gif": (b) => (b.length >= 13 ? { width: u16le(b, 6), height: u16le(b, 8) } : undefined),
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
/** An address refused, and why: the address shortened for messages. */
export const refuse = (href: string, reason: string) => new AssetError({ href: shown(href), reason })

/** An address's bytes: a raster data URL decoded here, anything else through `load`. */
const read = (href: string, load: (href: string) => Effect.Effect<Uint8Array, AssetError>) => {
  if (Option.isNone(Scene.safeImageHref(href))) return Effect.fail(refuse(href, "the address is refused"))
  if (!DATA.test(href)) return load(href)
  const bytes = Base64.decode(String.replace(href, DATA, ""))
  return Result.isSuccess(bytes) ? Effect.succeed(bytes.success) : Effect.fail(refuse(href, "its data does not decode"))
}

/** What a layer asks of every picture's bytes, a data URL's too, before it serves them: these bytes, or why not. */
export type Check = (href: string, bytes: Uint8Array) => Effect.Effect<Uint8Array, AssetError>

const passed: Check = (_, bytes) => Effect.succeed(bytes)

const resolveWith =
  (load: (href: string) => Effect.Effect<Uint8Array, AssetError>, check: Check = passed) => (href: string) =>
    Effect.flatMap(Effect.flatMap(read(href, load), (bytes) => check(href, bytes)), (bytes) => {
      const mime = mimeOf(bytes)
      return mime === undefined
        ? Effect.fail(refuse(href, "it is not a PNG, JPEG, WebP, GIF or AVIF picture"))
        : Effect.succeed({ bytes, mime })
    })

/** The most pictures a layer keeps. */
const KEPT = 256

/** Without a service: raster data URLs decode, and nothing else resolves. */
const alone = /*#__PURE__*/ resolveWith((href) => Effect.fail(refuse(href, "no Assets service resolves it")))

/**
 * A picture asked for by its address: the request `Assets.resolve` makes of a layer's resolver. Equal requests (the
 * same address) are one: asked together in a batch or again in a later frame, the layer reads the address once.
 */
export class ResolveImage extends /*#__PURE__*/ Request.TaggedClass("ResolveImage")<
  { readonly href: string },
  Resolved,
  AssetError
> {}

/**
 * The service over `load`: each address read once through a `RequestResolver` whose requests are kept in a cache
 * (`RequestResolver.asCache`), so lookups asked at once are one read and a later frame's lookup is none; what reads is
 * kept, and what fails is tried again next time (a failure is kept for no time, which `withCache` cannot say). `check`
 * is asked of every picture's bytes, a raster data URL's (decoded here, never through `load`) among them.
 */
export const make = (
  load: (href: string) => Effect.Effect<Uint8Array, AssetError>,
  capacity: number = KEPT,
  check: Check = passed
) =>
  Effect.map(
    RequestResolver.asCache(
      RequestResolver.fromEffect((entry: Request.Entry<ResolveImage>) => resolveWith(load, check)(entry.request.href)),
      {
        capacity,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)
      }
    ),
    (cache) => {
      const resolve = (href: string) => Cache.get(cache, new ResolveImage({ href }))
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
    const resolve = Option.match(assets, { onNone: () => alone, onSome: (a) => a.resolve })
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
