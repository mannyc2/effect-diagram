/**
 * Pictures from the web: `Assets.layerHttp`, over the program's `HttpClient`, in a module of its own so a page that
 * reads no web address loads no HTTP client. Every address passes six checks before its bytes reach a writer:
 *
 * 1. the caller's `allow` on the address, and again on every redirect, which is followed here, by hand, never by the
 *    client (fetch is asked for `redirect: "manual"`), at most `maxRedirects` times;
 * 2. the host: an address written as an IP is refused when it is loopback, link-local, private (RFC 1918), unique-local,
 *    shared, multicast or reserved, as is `localhost`; with `resolveHost`, every address a name resolves to is checked
 *    the same way;
 * 3. the bytes' own signature, never `Content-Type`: PNG, JPEG, GIF or WebP, and SVG or XML (anything that opens with
 *    `<`) refused whatever the label says;
 * 4. size, counted as the body streams in and cut past `maxBytes` (`Content-Length` is never trusted, only used to
 *    refuse early);
 * 5. pixels, read from the header (PNG IHDR, JPEG SOF, GIF, WebP) before any decoder sees the bytes: past `maxPixels`,
 *    refused;
 * 6. each refusal and each network failure an `AssetError` naming the address and why.
 *
 * What reads is kept (`RequestResolver.asCache`, `cacheCapacity` addresses), so the frames of a video fetch a picture
 * once and lookups asked at once are one fetch; what fails is tried again next time.
 *
 * The library resolves no names itself (it reads no platform): a host that wants every address a name resolves to
 * checked passes `resolveHost` (the command's host through its own resolver), and a host that also wants the
 * connection pinned to the address it checked gives a client that connects to it.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { isLocalName, isPublicIp, readIp } from "./assetAddress.ts"
import type { AssetError } from "./assets.ts"
import { Assets, make, mimeOf, refuse, sizeOf } from "./assets.ts"

/**
 * A parsed web address as `allow` reads it: the parts of a `URL` it may decide on, written out so a program without
 * the DOM's types can name it. A `URL` is one.
 */
export interface WebAddress {
  readonly href: string
  readonly origin: string
  readonly protocol: string
  readonly host: string
  readonly hostname: string
  readonly port: string
  readonly pathname: string
  readonly search: string
}

/**
 * What `Assets.layerHttp` may fetch, and how much: `allow` is required, every other field has a default.
 * @stability unstable
 */
export interface HttpAssetsOptions {
  /** Which addresses may be fetched: asked of the first address and of every redirect. */
  readonly allow: (url: WebAddress) => boolean
  /** The most redirects followed (`5`; never more than `10`). */
  readonly maxRedirects?: number | undefined
  /** The most bytes a picture may have, counted as they stream in (`20 * 1024 * 1024`). */
  readonly maxBytes?: number | undefined
  /** The most pixels a picture may have, read from its header before any decoder sees it (`64_000_000`). */
  readonly maxPixels?: number | undefined
  /** How long one picture may take, redirects included (`"10 seconds"`). */
  readonly timeout?: Duration.Input | undefined
  /** When to try again after a network failure or a 5xx (two tries more, exponentially apart from 200 ms). */
  readonly retry?: Schedule.Schedule<unknown, unknown> | undefined
  /** How many addresses' pictures are kept (`128`). */
  readonly cacheCapacity?: number | undefined
  /** The addresses a name resolves to, each checked as an address written as an IP is (none: names are not resolved). */
  readonly resolveHost?: ((hostname: string) => Effect.Effect<ReadonlyArray<string>, AssetError>) | undefined
}

const MIB = 1024 * 1024
/** The most redirects any options may ask to follow. */
const MOST_REDIRECTS = 10
/** The kinds fetched: no AVIF, which no header check here reads before decoding. */
const FETCHED: ReadonlySet<string> = /*#__PURE__*/ new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])

// Fetching ------------------------------------------------------------------------------------------------------------

const REDIRECTS: ReadonlySet<number> = /*#__PURE__*/ new Set([301, 302, 303, 307, 308])

/** The bytes as they stream in, cut once they pass `most`. */
const bounded = (href: string, response: HttpClientResponse.HttpClientResponse, most: number) =>
  Effect.map(
    Stream.runFoldEffect(
      Stream.mapError(response.stream, (e) => refuse(href, `its body did not arrive: ${e.message}`)),
      (): { readonly chunks: Array<Uint8Array>; readonly size: number } => ({ chunks: [], size: 0 }),
      (acc, chunk) => {
        const size = acc.size + chunk.length
        if (size > most) return Effect.fail(refuse(href, `it is larger than ${most} bytes`))
        acc.chunks.push(chunk)
        return Effect.succeed({ chunks: acc.chunks, size })
      }
    ),
    ({ chunks, size }) => {
      const bytes = new Uint8Array(size)
      let at = 0
      for (const chunk of chunks) {
        bytes.set(chunk, at)
        at += chunk.length
      }
      return bytes
    }
  )

/** Whether the bytes open with `<` (after a byte-order mark and white space): SVG, XML or HTML. */
const isMarkup = (bytes: Uint8Array): boolean => {
  let at = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  while (at < bytes.length && (bytes[at] === 0x20 || bytes[at] === 0x09 || bytes[at] === 0x0a || bytes[at] === 0x0d)) {
    at++
  }
  return bytes[at] === 0x3c
}

/** The bytes, if they are a picture this layer passes on: its kind from its signature, its pixels from its header. */
const vetted = (href: string, bytes: Uint8Array, maxPixels: number): Effect.Effect<Uint8Array, AssetError> => {
  if (isMarkup(bytes)) return Effect.fail(refuse(href, "it is SVG or XML, which is never fetched, whatever its label"))
  const mime = mimeOf(bytes)
  if (mime === undefined || !FETCHED.has(mime)) {
    return Effect.fail(refuse(href, "it is not a PNG, JPEG, GIF or WebP picture, whatever its label"))
  }
  const size = sizeOf(bytes)
  if (size === undefined) return Effect.fail(refuse(href, "its size does not read from its header"))
  if (size.width * size.height > maxPixels) {
    return Effect.fail(refuse(href, `it is ${size.width}×${size.height}, more than ${maxPixels} pixels`))
  }
  return Effect.succeed(bytes)
}

/**
 * Pictures from web addresses over the program's `HttpClient`, each checked six ways before a writer sees it (the
 * caller's `allow` on every hop, the host's addresses, the bytes' signature with SVG refused, size as it streams,
 * pixels from the header, and every refusal an `AssetError`), and kept once read. Raster data URLs decode in place;
 * any other address is refused.
 * @stability unstable
 */
export const layerHttp = (options: HttpAssetsOptions): Layer.Layer<Assets, never, HttpClient.HttpClient> =>
  Layer.effect(
    Assets,
    Effect.gen(function*() {
      const maxRedirects = Number.clamp(options.maxRedirects ?? 5, { minimum: 0, maximum: MOST_REDIRECTS })
      const maxBytes = options.maxBytes ?? 20 * MIB
      const maxPixels = options.maxPixels ?? 64_000_000
      const timeout = options.timeout ?? Duration.seconds(10)
      const given = yield* HttpClient.HttpClient
      const client = options.retry === undefined
        ? HttpClient.retryTransient(given, { schedule: Schedule.exponential(Duration.millis(200)), times: 2 })
        : HttpClient.retryTransient(given, { schedule: options.retry })
      // The client is asked to leave redirects to this layer: fetch follows them itself unless told not to.
      const manual = Effect.map(
        Effect.serviceOption(FetchHttpClient.RequestInit),
        (given): globalThis.RequestInit => ({ ...Option.getOrUndefined(given), redirect: "manual" })
      )

      /** Whether `url` may be fetched: allowed, on the web, without credentials, and on a public address. */
      const vet = (href: string, url: URL) =>
        Effect.gen(function*() {
          if (url.protocol !== "http:" && url.protocol !== "https:") {
            return yield* refuse(href, `${url.protocol} is not fetched: only http and https are`)
          }
          if (url.username !== "" || url.password !== "") return yield* refuse(href, "it carries credentials")
          if (!options.allow(url)) return yield* refuse(href, `${url.host} is not allowed`)
          if (isLocalName(url.hostname)) return yield* refuse(href, `${url.hostname} is this machine`)
          const literal = readIp(url.hostname)
          if (Option.isSome(literal)) {
            if (!isPublicIp(literal.value)) return yield* refuse(href, `${url.hostname} is not a public address`)
            return
          }
          if (options.resolveHost === undefined) return
          const addresses = yield* options.resolveHost(url.hostname)
          if (addresses.length === 0) return yield* refuse(href, `${url.hostname} resolves to no address`)
          const inner = Array.findFirst(addresses, (a) => !Option.exists(readIp(a), isPublicIp))
          if (Option.isSome(inner)) {
            return yield* refuse(href, `${url.hostname} resolves to ${inner.value}, which is not a public address`)
          }
        })

      const get = (href: string, url: URL) =>
        client.execute(HttpClientRequest.get(url, { headers: { accept: "image/png,image/jpeg,image/gif,image/webp" } }))
          .pipe(
            Effect.provideServiceEffect(FetchHttpClient.RequestInit, manual),
            Effect.mapError((e) => refuse(href, `it did not load: ${e.message}`))
          )

      const load = (href: string): Effect.Effect<Uint8Array, AssetError> =>
        Effect.gen(function*() {
          const first = yield* Effect.fromResult(
            Result.mapError(Url.fromString(href), () => refuse(href, "it is not a web address"))
          )
          let [url, hops] = [first, 0]
          while (true) {
            yield* vet(href, url)
            const response = yield* get(href, url)
            if (REDIRECTS.has(response.status)) {
              if (hops >= maxRedirects) return yield* refuse(href, `it redirects more than ${maxRedirects} times`)
              const location = Headers.get(response.headers, "location")
              if (Option.isNone(location)) return yield* refuse(href, `it answered ${response.status} with no Location`)
              const next = Url.fromString(location.value, url)
              if (Result.isFailure(next)) return yield* refuse(href, `its redirect ${location.value} does not read`)
              ;[url, hops] = [next.success, hops + 1]
              continue
            }
            if (!Number.between(response.status, { minimum: 200, maximum: 299 })) {
              return yield* refuse(href, `it answered ${response.status}`)
            }
            const declared = Option.flatMap(
              Headers.get(response.headers, "content-length"),
              (n) => Option.fromUndefinedOr(globalThis.Number.isFinite(+n) ? +n : undefined)
            )
            if (Option.isSome(declared) && declared.value > maxBytes) {
              return yield* refuse(href, `it says it is ${declared.value} bytes, more than ${maxBytes}`)
            }
            return yield* vetted(href, yield* bounded(href, response, maxBytes), maxPixels)
          }
        }).pipe(
          Effect.timeoutOrElse({
            duration: timeout,
            orElse: () =>
              Effect.fail(refuse(href, `it took longer than ${Duration.format(Duration.fromInputUnsafe(timeout))}`))
          })
        )

      return yield* make(
        (href) => (/^https?:/i.test(href) ? load(href) : Effect.fail(refuse(href, "layerHttp fetches web addresses"))),
        options.cacheCapacity ?? 128
      )
    })
  )
