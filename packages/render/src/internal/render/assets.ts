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
import * as MutableHashMap from "effect/MutableHashMap"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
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

/**
 * A picture asked for by its address: the request `Assets.resolve` makes of a layer's resolver. Equal requests (the
 * same address) are one: asked together in a batch or again in a later frame, the layer reads the address once.
 */
export class ResolveImage extends /*#__PURE__*/ Request.TaggedClass("ResolveImage")<
  { readonly href: string },
  Resolved,
  AssetError
> {}

/** What an address resolves to as a layer keeps it: `K` is the address, or the request for it. */
interface Kept<K, A> {
  /** The cache's name in what it tells a sink. */
  readonly name: string
  readonly cache: Cache.Cache<K, A, AssetError>
  readonly hrefOf: (key: K) => string
  /** The bytes a kept value holds, when it tells them. */
  readonly bytesOf?: ((value: A) => number) | undefined
}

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

/** The keys a cache of `size` drops, oldest first, to take one more within `capacity`. */
const dropped = <K>(keys: Iterable<K>, size: number, capacity: number): Array<K> => {
  const out: Array<K> = []
  for (const key of keys) {
    if (out.length >= size + 1 - capacity) break
    out.push(key)
  }
  return out
}

/**
 * Whether the cache holds `value` for `key` now. A read whose entry the cache dropped to make room while it ran (a
 * lookup beside it missed) is handed to its callers but not kept, and an entry since made again is another read's.
 */
const keeps = <K, A>(cache: Cache.Cache<K, A, AssetError>, key: K, value: A): boolean =>
  Option.exists(MutableHashMap.get(cache.map, key), (entry) => {
    const exit = entry.fiber.pollUnsafe()
    return exit !== undefined && Exit.isSuccess(exit) && exit.value === value
  })

/**
 * `Cache.get`, told to `sink` as the cache's `CacheOp`s, keyed by the address (`keyOf`): a `hit` when the cache holds
 * the address (read, or being read), else a `miss`, an `evict` for each oldest address it drops to make room (a cache
 * past its capacity drops the oldest, as soon as the miss's entry is made: a lookup always waits a turn, so even one
 * that fails makes room), and a `store` of what it read and keeps (`keeps`: what fails is not kept, nor a read dropped
 * by lookups that missed at once beside it).
 */
const observedGet = <K, A>(
  { bytesOf, cache, hrefOf, name }: Kept<K, A>,
  at: K,
  sink: Observe.Sink
): Effect.Effect<A, AssetError> =>
  Effect.gen(function*() {
    const key = keyOf(hrefOf(at))
    if (yield* Cache.has(cache, at)) {
      sink.emit({ _tag: "CacheOp", cache: name, op: "hit", key })
      return yield* Cache.get(cache, at)
    }
    const size = yield* Cache.size(cache)
    const evicted = size >= cache.capacity ? dropped(yield* Cache.keys(cache), size, cache.capacity) : []
    sink.emit({ _tag: "CacheOp", cache: name, op: "miss", key })
    const exit = yield* Effect.exit(Cache.get(cache, at))
    for (const old of evicted) sink.emit({ _tag: "CacheOp", cache: name, op: "evict", key: keyOf(hrefOf(old)) })
    if (Exit.isSuccess(exit) && keeps(cache, at, exit.value)) {
      const held = bytesOf === undefined ? undefined : { size: bytesOf(exit.value) }
      sink.emit({ _tag: "CacheOp", cache: name, op: "store", key, ...held })
    }
    return yield* exit
  })

/** A lookup in a layer's cache; the sink in effect read once, and told under one that takes `CACHE`. */
const lookup = <K, A>(kept: Kept<K, A>, at: K): Effect.Effect<A, AssetError> =>
  Effect.flatMap(
    Observe.bound(Observe.CACHE),
    (sink) => (sink === undefined ? Cache.get(kept.cache, at) : observedGet(kept, at, sink))
  )

/**
 * Pictures read a batch at a time: the lookups asked in one turn, `READS` to a batch, and no more than `READS` reading
 * at once however many batches wait (they share `reads`). Each read runs in the context of the lookup that asked for
 * it, so it tells that one's sink, and answers it as soon as it ends: a slow picture holds up none beside it. A batch
 * waits a turn before it reads, as a full one starts inside the lookup that filled it.
 */
const batched = (
  read: (href: string) => Effect.Effect<Resolved, AssetError>,
  reads: Semaphore.Semaphore
): RequestResolver.RequestResolver<ResolveImage> =>
  RequestResolver.batchN(
    RequestResolver.make<ResolveImage>((entries) =>
      Effect.andThen(
        Effect.yieldNow,
        Effect.forEach(
          entries,
          (entry) =>
            Semaphore.withPermit(reads, read(entry.request.href)).pipe(
              Effect.updateContext((_: Context.Context<never>) => entry.context),
              Effect.exit,
              Effect.flatMap((exit) => Request.complete(entry, exit))
            ),
          { concurrency: READS, discard: true }
        )
      )
    ),
    READS
  )

/**
 * The service over `load`: each address read once through a `RequestResolver` that reads in bounded batches
 * (`batched`) and whose requests are kept in a cache (`RequestResolver.asCache`), so lookups asked at once are one read
 * and a later frame's lookup is none; what reads is kept, and what fails is tried again next time (`keptFor`, which
 * `withCache` cannot say). `check` is asked of every picture's bytes, a raster data URL's (decoded here, never through
 * `load`) among them. A picture's size is kept beside it in a cache of its own, which outlives its bytes. Each lookup
 * is told to a sink that takes `CACHE` (`observedGet`): the pictures' as `render/assets`, the sizes' as
 * `render/probes`.
 */
export const make = (
  load: (href: string) => Effect.Effect<Uint8Array, AssetError>,
  capacity: number = KEPT,
  check: Check = passed
) =>
  Effect.gen(function*() {
    const resolver = batched(resolveWith(load, check), yield* Semaphore.make(READS))
    const pictures: Kept<ResolveImage, Resolved> = {
      name: "render/assets",
      cache: yield* RequestResolver.asCache(resolver, { capacity, timeToLive: keptFor }),
      hrefOf: (request) => request.href,
      bytesOf: (picture) => picture.bytes.length
    }
    const resolve = (href: string) => lookup(pictures, new ResolveImage({ href }))
    const measure = (href: string): Effect.Effect<Scene.Size, AssetError> =>
      Effect.flatMap(Effect.andThen(Effect.yieldNow, resolve(href)), (picture) => {
        const size = sizeOf(picture.bytes)
        return size === undefined ? Effect.fail(refuse(href, "its size does not read")) : Effect.succeed(size)
      })
    const sizes: Kept<string, Scene.Size> = {
      name: "render/probes",
      cache: yield* Cache.makeWith(measure, { capacity: KEPT, timeToLive: keptFor }),
      hrefOf: (href) => href
    }
    return Assets.of({ resolve, probe: (href) => lookup(sizes, href) })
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

/** No pictures. */
const NONE: ReadonlyMap<string, Resolved> = /*#__PURE__*/ new Map()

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
