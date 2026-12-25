/**
 * Pictures from the web: `Assets.layerHttp`, over the program's `HttpClient`, in a module of its own so a page that
 * reads no web address loads no HTTP client. Every address passes six checks before its bytes reach a writer:
 *
 * 1. the caller's `allow` on the address, and again on every redirect, which is followed here, by a request of its own
 *    for each address, never by the client (fetch is asked for `redirect: "manual"`), at most `maxRedirects` times;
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
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientError from "effect/http/HttpClientError"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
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
const ACCEPT = "image/png,image/jpeg,image/gif,image/webp"
/** The statuses whose `Location` is followed, the five that fetch itself follows. */
const REDIRECTS: ReadonlySet<number> = /*#__PURE__*/ new Set([301, 302, 303, 307, 308])
/** The client is asked to leave redirects to this layer: fetch follows them itself unless told not to. */
const MANUAL = /*#__PURE__*/ Effect.map(
  /*#__PURE__*/ Effect.serviceOption(FetchHttpClient.RequestInit),
  (given): globalThis.RequestInit => ({ ...Option.getOrUndefined(given), redirect: "manual" })
)
/** Two tries more, exponentially apart from 200 ms. */
const RETRY = /*#__PURE__*/ { schedule: /*#__PURE__*/ Schedule.exponential("200 millis"), times: 2 }

// Told to a sink ------------------------------------------------------------------------------------------------------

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
 * starts: the address it asks for, `url` (`keyOf`: no query), which retry it is, the ms since the try before ended by
 * the fiber's monotonic clock, which no wall clock set back moves (the wait the retry schedule chose, or a
 * `Retry-After`), and what the try before came to. Wrapped inside the retry, it runs each try; only one that does run
 * is told.
 */
const retriesTold = (given: HttpClient.HttpClient, sink: Observe.Sink, url: URL): HttpClient.HttpClient =>
  HttpClient.transformResponse(given, (response) => {
    // This request's tries so far: how many, when the last ended, and what it came to.
    const tries = { count: 0, ended: 0n, came: "" }
    return Effect.clockWith((clock) => {
      const now = clock.monotonicTimeNanosUnsafe()
      if (tries.count > 0) {
        const delayMs = globalThis.Number(now - tries.ended) / 1_000_000
        const fields = { url: keyOf(url.href), attempt: tries.count, delayMs, after: tries.came }
        sink.emit({ _tag: "WideEvent", unit: "assets/http/retry", ok: true, fields })
      }
      tries.count++
      return Effect.onExit(response, (exit) =>
        Effect.sync(() => {
          tries.ended = clock.monotonicTimeNanosUnsafe()
          tries.came = cameTo(exit)
        }))
    })
  })

// Checks --------------------------------------------------------------------------------------------------------------

/** Why `url` is never asked, whatever its host resolves to; undefined when its host decides. */
const barred = (url: URL, options: HttpAssetsOptions): string | undefined => {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return `${url.protocol} is not fetched: only http and https are`
  }
  if (url.username !== "" || url.password !== "") return "it carries credentials"
  if (!options.allow(url)) return `${url.host} is not allowed`
  return isLocalName(url.hostname) ? `${url.hostname} is this machine` : undefined
}

/**
 * The addresses a request to `url` may connect to, each checked to be public: the IP its host is, or what
 * `resolveHost` gives the name; none for a name nothing resolves here.
 */
const vet = /*#__PURE__*/ Effect.fnUntraced(
  function*(href: string, url: URL, options: HttpAssetsOptions) {
    const { hostname } = url
    const why = barred(url, options)
    if (why !== undefined) return yield* refuse(href, why)
    const isIp = Option.isSome(readIp(hostname))
    if (!isIp && options.resolveHost === undefined) return Option.none<Pinned>()
    const given = isIp || options.resolveHost === undefined ? [hostname] : yield* options.resolveHost(hostname)
    if (given.length === 0) return yield* refuse(href, `${hostname} resolves to no address`)
    const addresses = yield* Effect.forEach(
      given,
      (address) =>
        Option.match(Option.filter(readIp(address), isPublicIp), {
          onNone: () =>
            refuse(href, `${hostname} ${isIp ? "is" : `resolves to ${address}, which is`} not a public address`),
          onSome: (ip) => Effect.succeed(canonicalIp(ip))
        }),
      { concurrency: 1 }
    )
    return Option.some<Pinned>({ hostname, addresses })
  }
)

/**
 * Where an answer redirects, read against the address `asked` for, or why that is nowhere; undefined when it is no
 * redirect. Never read against the answer's own request: a client that connects to a checked IP (`PinnedHost`) has
 * put the IP in it for the host's name.
 */
const redirectOf = (
  { headers, status }: HttpClientResponse.HttpClientResponse,
  asked: URL
): Result.Result<URL, string> | undefined => {
  if (!REDIRECTS.has(status)) return undefined
  const { location } = headers
  if (location === undefined) return Result.fail(`it answered ${status} with no Location`)
  return Result.mapError(Url.fromString(location, asked), () => `its redirect ${location} does not read`)
}

/** Why an answer holds no picture to read, from its status and headers; undefined when its body may be read. */
const unread = ({ headers, status }: HttpClientResponse.HttpClientResponse, maxBytes: number): string | undefined => {
  if (!Number.between(status, { minimum: 200, maximum: 299 })) return `it answered ${status}`
  const declared = globalThis.Number(headers["content-length"])
  return declared > maxBytes ? `it says it is ${declared} bytes, more than ${maxBytes}` : undefined
}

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

// Fetching ------------------------------------------------------------------------------------------------------------

/**
 * How a load of `href` asks for an address, its own or one it is redirected to: the address is checked (`vet`) and its
 * checked addresses handed to the client, then the program's client prepares and sends a request made for this address
 * alone, tried again on a network failure or a 5xx. Nothing of a request goes on to the next, so what the client adds
 * for one host (a key, a signature) reaches no other. Every try belongs to the scope it is asked in, and is aborted
 * when that closes: a response the load does not read to its end (a redirect, a refusal, a body past `maxBytes`)
 * releases its connection then, not when a collector finds it.
 */
const asking = (
  given: HttpClient.HttpClient,
  options: HttpAssetsOptions,
  href: string,
  sink: Observe.Sink | undefined
) =>
(url: URL) =>
  Effect.flatMap(vet(href, url, options), (pinned) => {
    const told = sink === undefined ? given : retriesTold(given, sink, url)
    const tried = HttpClient.retryTransient(told, options.retry === undefined ? RETRY : { schedule: options.retry })
    // As text: a `URL` has its query written anew, and a server that signs its addresses refuses that.
    const sent = HttpClient.withScope(tried).get(url.href, { headers: { accept: ACCEPT } }).pipe(
      Effect.provideServiceEffect(FetchHttpClient.RequestInit, MANUAL),
      // A picture's host is a stranger: it is told nothing of the trace that asks.
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.mapError((e) => refuse(href, `it did not load: ${e.message}`))
    )
    return Option.match(pinned, { onNone: () => sent, onSome: (p) => Effect.provideService(sent, PinnedHost, p) })
  })

/**
 * Pictures from web addresses over the program's `HttpClient`, each checked six ways before a writer sees it (the
 * caller's `allow` on every hop, the host's addresses, the bytes' signature with SVG refused, size as it streams,
 * pixels from the header, and every refusal an `AssetError`), and kept once read. Raster data URLs decode in place,
 * held to the same signature, `maxBytes` and `maxPixels`; any other address is refused.
 * @stability unstable
 */
export const layerHttp = (options: HttpAssetsOptions): Layer.Layer<Assets, never, HttpClient.HttpClient> => {
  const { cacheCapacity = 128, maxBytes = 20 * MIB, maxPixels = 64_000_000, timeout = Duration.seconds(10) } = options
  const maxRedirects = Number.clamp(options.maxRedirects ?? 5, { minimum: 0, maximum: MOST_REDIRECTS })
  const most = Number.clamp(Math.floor(maxBytes), { minimum: 0, maximum: globalThis.Number.MAX_SAFE_INTEGER })
  const tooLarge = (href: string) => refuse(href, `it is larger than ${maxBytes} bytes`)

  /** The bytes an answer that is no redirect holds, cut off as they stream in once they pass `maxBytes`. */
  const bodyOf = (
    href: string,
    response: HttpClientResponse.HttpClientResponse
  ): Effect.Effect<Uint8Array, AssetError> => {
    const why = unread(response, maxBytes)
    if (why !== undefined) return Effect.fail(refuse(href, why))
    const body = Stream.mapError(response.stream, (e) => refuse(href, `its body did not arrive: ${e.message}`))
    return Stream.mkUint8Array(Stream.limitBytes(body, most, () => Stream.fail(tooLarge(href))))
  }

  /** The picture at `href`, hop by hop; the sink in effect read once, for its retries and redirects (`WIDE`). */
  const load = (given: HttpClient.HttpClient, href: string): Effect.Effect<Uint8Array, AssetError> =>
    Effect.gen(function*() {
      const first = Url.fromString(href)
      if (Result.isFailure(first)) return yield* refuse(href, "it is not a web address")
      const sink = yield* Observe.bound(Observe.WIDE)
      const ask = asking(given, options, href, sink)

      /** One hop, `hops` redirects on: the picture's bytes, or the address to ask next, its request let go by then. */
      const hop = (url: URL, hops: number): Effect.Effect<Uint8Array | URL, AssetError> =>
        Effect.scoped(Effect.gen(function*() {
          const response = yield* ask(url)
          const next = redirectOf(response, url)
          if (next === undefined) return yield* bodyOf(href, response)
          if (Result.isFailure(next)) return yield* refuse(href, next.failure)
          if (hops >= maxRedirects) return yield* refuse(href, `it redirects more than ${maxRedirects} times`)
          sink?.emit({
            _tag: "WideEvent",
            unit: "assets/http/redirect",
            ok: true,
            fields: { from: keyOf(url.href), to: keyOf(next.success.href), status: response.status, hop: hops + 1 }
          })
          return next.success
        }))
      const from = (url: URL, hops: number): Effect.Effect<Uint8Array, AssetError> =>
        Effect.filterOrElse(hop(url, hops), Predicate.isUint8Array, (next) => from(next, hops + 1))
      return yield* from(first.success, 0)
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () => refuse(href, `it took longer than ${Duration.format(Duration.fromInputUnsafe(timeout))}`)
      })
    )

  return Layer.effect(
    Assets,
    Effect.flatMap(HttpClient.HttpClient, (given) =>
      make(
        (href) => (/^https?:/i.test(href) ? load(given, href) : refuse(href, "layerHttp fetches web addresses")),
        cacheCapacity,
        // Every picture, a data URL's too, which no fetch counted: its size, its signature and its pixels.
        (href, bytes) => (bytes.length > maxBytes ? tooLarge(href) : vetted(href, bytes, maxPixels))
      ))
  )
}
