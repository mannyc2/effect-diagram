/**
 * Pictures from the web: `Assets.layerHttp`, over the program's `HttpClient`, in a module of its own so a page that
 * reads no web address loads no HTTP client. Every address passes six checks before its bytes reach a writer:
 *
 * 1. the caller's `allow` on the address, and again on every redirect, which is followed here, by hand, never by the
 *    client (fetch is asked for `redirect: "manual"`), at most `maxRedirects` times;
 * 2. the host: an address written as an IP is refused when it is loopback, link-local, private (RFC 1918), unique-local,
 *    shared, multicast or reserved, in any form a socket reads (octal and hex IPv4, IPv4 carried in IPv6), as is
 *    `localhost`; with `resolveHost`, every address a name resolves to is checked the same way; and the addresses
 *    checked are handed to the client (`PinnedHost`), for it to connect to;
 * 3. the bytes' own signature, never `Content-Type`: PNG, JPEG, GIF or WebP, and SVG or XML (anything that opens with
 *    `<`) refused whatever the label says;
 * 4. size, counted as the body streams in and cut past `maxBytes` (`Content-Length` is never trusted, only used to
 *    refuse early), and every response released as its hop ends (`HttpClient.withScope`): a redirect, a refusal or a
 *    body cut short aborts its request, so no connection waits on a collector;
 * 5. pixels, read from the header (PNG IHDR, JPEG SOF, GIF, WebP) before any decoder sees the bytes: past `maxPixels`,
 *    refused;
 * 6. each refusal and each network failure an `AssetError` naming the address and why.
 *
 * What reads is kept (`Cache`, `cacheCapacity` addresses), so the frames of a video fetch a picture
 * once and lookups asked at once are one fetch; what fails is tried again next time.
 *
 * Under a sink that takes `WIDE` (`Observe.Current`, read once a fetch), each try of a request again and each redirect
 * followed is a wide event (`assets/http/retry`, `assets/http/redirect`) naming addresses without their query.
 *
 * The library resolves no names and opens no connections itself (it reads no platform): a host that wants every
 * address a name resolves to checked passes `resolveHost` (the command's host through its own resolver), and a host
 * that wants the connection pinned to the addresses checked, so a name that answers otherwise when looked up again
 * (DNS rebinding) is never reached, gives a client that connects only to the addresses `PinnedHost` hands it. A
 * client that resolves the name again itself, as fetch does, is checked but not pinned.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { canonicalIp, isLocalName, isPublicIp, readIp } from "./assetAddress.ts"
import type { AssetError } from "./assets.ts"
import { Assets, keyOf, make, refuse } from "./assets.ts"
import { mimeOf, sizeOf } from "./imageHeader.ts"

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
  /**
   * The addresses a name resolves to, each checked as an address written as an IP is, and handed to the client in
   * `PinnedHost` (none: names are not resolved here, and the client resolves them).
   */
  readonly resolveHost?: ((hostname: string) => Effect.Effect<ReadonlyArray<string>, AssetError>) | undefined
}

/**
 * A host a request of `layerHttp` goes to, and the addresses checked for it, each in its one canonical form: IPv4 in
 * dotted decimal, IPv6 as its eight groups in hex.
 * @stability unstable
 */
export interface Pinned {
  /** The host as the address names it: a name, or an IP as the URL writes it. */
  readonly hostname: string
  /** The addresses checked: the IP itself, or every address `resolveHost` gave the name. */
  readonly addresses: ReadonlyArray<string>
}

/**
 * The addresses `layerHttp` checked for the host of the request a client runs, in the context it runs the request in
 * (`Context.getOption(fiber.context, PinnedHost)` in an `HttpClient.make` runner). The library resolves no names and
 * opens no connections, so pinning is the client's: one that connects only to these addresses (the host kept for TLS
 * and `Host`) never reaches an address a name answers with when it is looked up again (DNS rebinding). A name is
 * handed over only when `resolveHost` resolved it.
 * @stability unstable
 */
export class PinnedHost
  extends /*#__PURE__*/ Context.Service<PinnedHost, Pinned>()("effect-diagram/Assets/PinnedHost")
{}

const MIB = 1024 * 1024
/** The most redirects any options may ask to follow. */
const MOST_REDIRECTS = 10
/** The kinds fetched: no AVIF, which no header check here reads before decoding. */
const FETCHED: ReadonlySet<string> = /*#__PURE__*/ new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])

// Fetching ------------------------------------------------------------------------------------------------------------

const REDIRECTS: ReadonlySet<number> = /*#__PURE__*/ new Set([301, 302, 303, 307, 308])

/** What one hop ends in: the picture's bytes, or the address it redirects to. */
type Hop = { readonly _tag: "Bytes"; readonly bytes: Uint8Array } | { readonly _tag: "Redirect"; readonly url: URL }
const { $is: hopIs } = /*#__PURE__*/ Data.taggedEnum<Hop>()
/** Whether a hop ended in the picture's bytes. */
const isBytes = /*#__PURE__*/ hopIs("Bytes")

/** What a try of a request came to, as a retry tells it: its status, or the kind of error it failed with. */
const cameTo = (exit: Exit.Exit<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError>): string => {
  if (Exit.isSuccess(exit)) return `status ${exit.value.status}`
  return Option.match(Cause.findErrorOption(exit.cause), {
    onNone: () => (Cause.hasInterruptsOnly(exit.cause) ? "interrupt" : "defect"),
    onSome: (error) => error.reason._tag
  })
}

/**
 * `given`, each try of a request after its first told to `sink` as a wide event (`assets/http/retry`), as the try
 * starts: the address it asks for (`keyOf`: no query), which retry it is, the ms since the try before ended by the
 * fiber's monotonic clock, which no wall clock set back moves (the wait the retry schedule chose, or a
 * `Retry-After`), and what the try before came to. Wrapped inside the retry, it runs each try; only one that does run
 * is told.
 */
const retriesTold = (
  given: HttpClient.HttpClient,
  sink: Observe.Sink,
  url: URL
): HttpClient.HttpClient =>
  HttpClient.transformResponse(given, (response) => {
    // This request's tries so far: how many, when the last ended, and what it came to.
    const tries = { count: 0, ended: 0n, came: "" }
    return Effect.clockWith((clock) => {
      const now = clock.monotonicTimeNanosUnsafe()
      if (tries.count > 0) {
        sink.emit({
          _tag: "WideEvent",
          unit: "assets/http/retry",
          ok: true,
          fields: {
            url: keyOf(url.href),
            attempt: tries.count,
            delayMs: globalThis.Number(now - tries.ended) / 1_000_000,
            after: tries.came
          }
        })
      }
      tries.count++
      return Effect.onExit(response, (exit) =>
        Effect.sync(() => {
          tries.ended = clock.monotonicTimeNanosUnsafe()
          tries.came = cameTo(exit)
        }))
    })
  })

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
 * pixels from the header, and every refusal an `AssetError`), and kept once read. Raster data URLs decode in place,
 * held to the same signature, `maxBytes` and `maxPixels`; any other address is refused.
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
      // Every request the client sends (each try again included) belongs to the scope of the hop that sent it, and is
      // aborted when that scope closes: a response this layer does not read to its end (a redirect, a refusal, a body
      // past `maxBytes`) releases its connection then, not when a collector finds it.
      const retried = (inner: HttpClient.HttpClient) =>
        HttpClient.withScope(
          options.retry === undefined
            ? HttpClient.retryTransient(inner, { schedule: Schedule.exponential(Duration.millis(200)), times: 2 })
            : HttpClient.retryTransient(inner, { schedule: options.retry })
        )
      const client = retried(given)
      // The client is asked to leave redirects to this layer: fetch follows them itself unless told not to.
      const manual = Effect.map(
        Effect.serviceOption(FetchHttpClient.RequestInit),
        (given): globalThis.RequestInit => ({ ...Option.getOrUndefined(given), redirect: "manual" })
      )

      /**
       * Whether `url` may be fetched (allowed, on the web, without credentials, and on a public address), and the
       * addresses checked for its host: none for a name when no `resolveHost` resolves it.
       */
      const vet = (href: string, url: URL): Effect.Effect<Option.Option<Pinned>, AssetError> =>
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
            return Option.some({ hostname: url.hostname, addresses: [canonicalIp(literal.value)] })
          }
          if (options.resolveHost === undefined) return Option.none()
          const addresses = yield* options.resolveHost(url.hostname)
          if (addresses.length === 0) return yield* refuse(href, `${url.hostname} resolves to no address`)
          const read = Array.map(addresses, (a) => [a, readIp(a)] as const)
          const inner = Array.findFirst(read, ([, ip]) => !Option.exists(ip, isPublicIp))
          if (Option.isSome(inner)) {
            return yield* refuse(href, `${url.hostname} resolves to ${inner.value[0]}, which is not a public address`)
          }
          return Option.some({
            hostname: url.hostname,
            addresses: Array.map(Array.getSomes(Array.map(read, ([, ip]) => ip)), canonicalIp)
          })
        })

      /**
       * The response to a GET of `url`, the addresses checked for its host handed to the client; under `sink`, its
       * retries told (`retriesTold`).
       */
      const get = (href: string, url: URL, pinned: Option.Option<Pinned>, sink: Observe.Sink | undefined) => {
        // As text: a `URL` has its query written anew, and a server that signs its addresses refuses that.
        const request = HttpClientRequest.get(url.href, {
          headers: { accept: "image/png,image/jpeg,image/gif,image/webp" }
        })
        const via = sink === undefined ? client : retried(retriesTold(given, sink, url))
        const sent = via.execute(request).pipe(
          Effect.provideServiceEffect(FetchHttpClient.RequestInit, manual),
          // A picture's host is a stranger: it is told nothing of the trace that asks.
          Effect.provideService(HttpClient.TracerPropagationEnabled, false),
          Effect.mapError((e) => refuse(href, `it did not load: ${e.message}`))
        )
        return Option.match(pinned, { onNone: () => sent, onSome: (p) => Effect.provideService(sent, PinnedHost, p) })
      }

      /**
       * One hop: the picture's bytes, or the address it redirects to, its requests released as it ends, whatever they
       * answered. Under `sink`, a redirect followed is a wide event (`assets/http/redirect`): from and to (`keyOf`: no
       * query), its status and which hop it is.
       */
      const hop = (
        href: string,
        url: URL,
        hops: number,
        sink: Observe.Sink | undefined
      ): Effect.Effect<Hop, AssetError> =>
        Effect.scoped(Effect.gen(function*() {
          const response = yield* get(href, url, yield* vet(href, url), sink)
          if (REDIRECTS.has(response.status)) {
            if (hops >= maxRedirects) return yield* refuse(href, `it redirects more than ${maxRedirects} times`)
            const location = Headers.get(response.headers, "location")
            if (Option.isNone(location)) return yield* refuse(href, `it answered ${response.status} with no Location`)
            const next = Url.fromString(location.value, url)
            if (Result.isFailure(next)) return yield* refuse(href, `its redirect ${location.value} does not read`)
            if (sink !== undefined) {
              sink.emit({
                _tag: "WideEvent",
                unit: "assets/http/redirect",
                ok: true,
                fields: { from: keyOf(url.href), to: keyOf(next.success.href), status: response.status, hop: hops + 1 }
              })
            }
            return { _tag: "Redirect", url: next.success }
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
          return { _tag: "Bytes", bytes: yield* bounded(href, response, maxBytes) }
        }))

      /** The picture at `href`, hop by hop; the sink in effect read once, for its retries and redirects (`WIDE`). */
      const load = (href: string): Effect.Effect<Uint8Array, AssetError> =>
        Effect.gen(function*() {
          const sink = yield* Observe.bound(Observe.WIDE)
          let url = yield* Effect.fromResult(
            Result.mapError(Url.fromString(href), () => refuse(href, "it is not a web address"))
          )
          let hops = 0
          while (true) {
            const next = yield* hop(href, url, hops, sink)
            if (isBytes(next)) return next.bytes
            url = next.url
            hops = hops + 1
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
        options.cacheCapacity ?? 128,
        // Every picture, a data URL's too, which no fetch counted: its size, its signature and its pixels.
        (href, bytes) =>
          bytes.length > maxBytes
            ? Effect.fail(refuse(href, `it is larger than ${maxBytes} bytes`))
            : vetted(href, bytes, maxPixels)
      )
    })
  )
