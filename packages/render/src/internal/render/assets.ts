/**
 * Pictures for the writers that carry them, with no file system: the `Assets` service (a picture's kind and size read
 * from its bytes by `imageHeader.ts`), the resolution the writers read (`pictures`, `resolveAll`, `findAll`) and the
 * memory layer. The
 * file layer is `assetFiles.ts`, so a page that writes SVG (a board among them) loads no `FileSystem` or `Path`.
 * `Assets.ts` re-exports both.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as String from "effect/String"
import { isImage } from "../svg/tags.ts"
import { decoded, parseDataUrl } from "./dataUrl.ts"
import { mimeOf, sizeOf } from "./imageHeader.ts"
import type { Mime } from "./imageHeader.ts"

export class AssetError extends /*#__PURE__*/ Schema.TaggedError<
  AssetError,
  { readonly "~effect-diagram/render/AssetError": unique symbol }
>()("AssetError", {
  href: Schema.String,
  reason: Schema.String
}) {
  override get message(): string {
    return `${this.href}: ${this.reason}`
  }
}

/** A picture's bytes and their kind, read from the bytes themselves. */
export interface Resolved {
  readonly bytes: Uint8Array
  readonly mime: Mime
}

/** Pictures by address: their bytes, and their size from their header. */
export class Assets extends /*#__PURE__*/ Context.Service<Assets, {
  readonly resolve: (href: string) => Effect.Effect<Resolved, AssetError>
  readonly probe: (href: string) => Effect.Effect<Scene.Size, AssetError>
}>()("effect-diagram/Assets/Assets") {}

// Resolving ---------------------------------------------------------------------------------------------------------

/** The kinds of picture a data URL is read in place for: any raster image. */
const IMAGE = /^image\/[a-z]+$/i

/** A short form of an address for messages: data URLs and long ones cut. */
const shown = (href: string) => (href.length > 80 ? `${String.slice(href, 0, 64)}… (${href.length} characters)` : href)
/** An address refused, and why: the address shortened for messages. */
export const refuse = (href: string, reason: string) => new AssetError({ href: shown(href), reason })

/** An address's bytes: a raster data URL decoded here, anything else through `load`. */
const read = (href: string, load: (href: string) => Effect.Effect<Uint8Array, AssetError>) => {
  if (Option.isNone(Scene.safeImageHref(href))) return Effect.fail(refuse(href, "the address is refused"))
  const data = parseDataUrl(href)
  if (data === undefined || !IMAGE.test(data.kind)) return load(href)
  const bytes = decoded(data.data)
  return bytes === undefined ? Effect.fail(refuse(href, "its data does not decode")) : Effect.succeed(bytes)
}

/** What a layer asks of every picture's bytes, a data URL's too, before it serves them: these bytes, or why not. */
type Check = (href: string, bytes: Uint8Array) => Effect.Effect<Uint8Array, AssetError>

const passed: Check = (_, bytes) => Effect.succeed(bytes)

const resolveWith =
  (load: (href: string) => Effect.Effect<Uint8Array, AssetError>, check: Check = passed) => (href: string) =>
    Effect.flatMap(Effect.flatMap(read(href, load), (bytes) => check(href, bytes)), (bytes) => {
      const mime = mimeOf(bytes)
      return mime === undefined
        ? Effect.fail(refuse(href, "it is not a PNG, JPEG, WebP, GIF or AVIF picture"))
        : Effect.succeed({ bytes, mime })
    })

/** The most pictures a layer keeps, unless told, and the most sizes. */
const KEPT = 256

/** How many pictures a layer reads at once, and the most it reads in one batch. */
const READS = 8

/** Without a service: raster data URLs decode, and nothing else resolves. */
const alone = /*#__PURE__*/ resolveWith((href) => Effect.fail(refuse(href, "no Assets service resolves it")))

/** What reads is kept, and what fails is kept for no time, so the next lookup tries again. */
const keptFor = (exit: Exit.Exit<unknown, unknown>): Duration.Duration =>
  Exit.isSuccess(exit) ? Duration.infinity : Duration.zero

/** The longest key an event names an address by. */
const KEY_LENGTH = 200

/**
 * An address as an event names it, with nothing secret in it: a data URL by its kind and length, a web address by its
 * scheme, host and path (no credentials, query or fragment), any other without its query or fragment; at most 200
 * characters.
 */
export const keyOf = (href: string): string => {
  const data = parseDataUrl(href)
  if (data !== undefined) return `data:${data.kind} (${href.length} characters)`
  const web = /^https?:/i.test(href) ? Url.fromString(href) : undefined
  const key = web !== undefined && Result.isSuccess(web)
    ? `${web.success.protocol}//${web.success.host}${web.success.pathname}`
    : String.replace(href, /[?#][\s\S]*$/, "")
  return key.length > KEY_LENGTH ? `${String.slice(key, 0, KEY_LENGTH - 1)}…` : key
}

/** `Cache.get`, told to the sink in effect as a hit (read, or being read) or a miss when it takes `CACHE`. */
const lookup = <A>(
  name: string,
  cache: Cache.Cache<string, A, AssetError>,
  href: string
): Effect.Effect<A, AssetError> =>
  Effect.flatMap(
    Observe.bound(Observe.CACHE),
    (sink) =>
      sink === undefined ? Cache.get(cache, href) : Effect.flatMap(Cache.has(cache, href), (held) => {
        sink.emit({ _tag: "CacheOp", cache: name, op: held ? "hit" : "miss", key: keyOf(href) })
        return Cache.get(cache, href)
      })
  )

/**
 * The service over `load`: each address read once, at most `READS` at a time, and kept (`Cache`): lookups asked at
 * once are one read, what reads is kept, and what fails is tried again next time (`keptFor`). `check` is asked of
 * every picture's bytes, a raster data URL's (decoded here, never through `load`) among them. A picture's size is kept
 * beside it in a cache of its own, which outlives its bytes. Each lookup is told to a sink that takes `CACHE`.
 */
export const make = (
  load: (href: string) => Effect.Effect<Uint8Array, AssetError>,
  capacity: number = KEPT,
  check: Check = passed
) =>
  Effect.gen(function*() {
    const reads = yield* Semaphore.make(READS)
    const resolved = resolveWith(load, check)
    const pictures = yield* Cache.makeWith((href: string) => Semaphore.withPermit(reads, resolved(href)), {
      capacity,
      timeToLive: keptFor
    })
    const resolve = (href: string) => lookup("render/assets", pictures, href)
    const measure = (href: string): Effect.Effect<Scene.Size, AssetError> =>
      Effect.flatMap(resolve(href), (picture) => {
        const size = sizeOf(picture.bytes)
        return size === undefined ? Effect.fail(refuse(href, "its size does not read")) : Effect.succeed(size)
      })
    const sizes = yield* Cache.makeWith(measure, { capacity: KEPT, timeToLive: keptFor })
    return Assets.of({ resolve, probe: (href) => lookup("render/probes", sizes, href) })
  })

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

/**
 * Every picture a scene's images name, through the program's `Assets` when it has one: each address's bytes and kind,
 * those nothing resolves left out with a warning (they draw as placeholders). Raster data URLs need no service.
 */
export const pictures = (scene: Scene.Scene): Effect.Effect<ReadonlyMap<string, Resolved>> =>
  resolveAll(Array.dedupe(Array.flatMap(scene.marks, (m) => (isImage(m) ? [m.href] : []))))

/**
 * The pictures at `hrefs`, as `pictures` reads a scene's: through the program's `Assets` when it has one, those
 * nothing resolves left out with a warning. `Frames` reads every picture of a video's frames this way, once.
 */
export const resolveAll = (hrefs: ReadonlyArray<string>): Effect.Effect<ReadonlyMap<string, Resolved>> =>
  Effect.flatMap(findAll(hrefs), ({ missing, pictures }) => {
    const warned = Effect.forEach(
      missing.values(),
      (e) => Effect.logWarning(`missing-image: ${e.href}: ${e.reason}; drawn as a placeholder`),
      { concurrency: 1, discard: true }
    )
    return Effect.as(warned, pictures)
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
