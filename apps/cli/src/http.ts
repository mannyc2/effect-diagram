/**
 * Pictures by address on the command's host: the `HttpClient` a config's `Assets.layerHttp` fetches over (spec 07
 * §2.2, item 2). The library resolves no names and opens no connections: it checks each address written as an IP,
 * and those its `resolveHost` gives, and hands the addresses it checked to the client (`Assets.PinnedHost`). This
 * client finishes the defence against DNS rebinding, by default: where the library handed none over, it resolves the
 * host's name itself (`Resolver`: the system's, through Bun); it checks every address with the library's own check
 * (`Assets.isPublicAddress`), so a name that resolves to a loopback, link-local or private address is refused, unsent,
 * with an `InvalidUrlError` that no retry asks again; and it connects to the addresses checked, in turn while one
 * cannot be reached, the name kept for the `Host` header and for TLS (SNI, and the name the certificate is checked
 * against), so a name that answers otherwise when it is looked up again is never reached.
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** Every address a host name resolves to, as text: IPv4 dotted, IPv6 in groups of hex. */
export class Resolver extends /*#__PURE__*/ Context.Service<
  Resolver,
  (hostname: string) => Effect.Effect<ReadonlyArray<string>, Cause.UnknownError>
>()("effect-diagram-cli/Resolver") {}

/** The system's resolver, as Bun asks it (`getaddrinfo`, so the hosts file too). */
export const layerResolver: Layer.Layer<Resolver> = /*#__PURE__*/ Layer.succeed(
  Resolver,
  (hostname: string) =>
    Effect.map(
      Effect.tryPromise({
        try: () => Bun.dns.lookup(hostname, { backend: "system" }),
        catch: (cause) => new Cause.UnknownError(cause, `${hostname} does not resolve`)
      }),
      Array.map((found) => found.address)
    )
)

/** Whether a host is written as an IP, in any form a socket reads, rather than a name. */
const isIp = (host: string): boolean => Option.isSome(Assets.isPublicAddress(host))

/** An address as a URL writes its host: IPv6 in brackets. */
const hostOf = (address: string): string =>
  String.includes(":")(address) && !String.startsWith("[")(address) ? `[${address}]` : address

/** A request refused before it is sent, and why: an `InvalidUrlError`, which `retryTransient` never asks again. */
const refused = (request: HttpClientRequest.HttpClientRequest, description: string) =>
  new HttpClientError.HttpClientError({ reason: new HttpClientError.InvalidUrlError({ request, description }) })

/** A name that did not resolve: a `TransportError`, which may pass, so `retryTransient` asks again. */
const unresolved = (request: HttpClientRequest.HttpClientRequest, description: string) =>
  new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, description }) })

/** Whether a client's failure is the transport's: no answer came back. */
const isTransportError = /*#__PURE__*/ Data.taggedEnum<HttpClientError.HttpClientErrorReason>().$is("TransportError")

/** Whether a request failed short of an answer: the address could not be reached, and the next may be. */
const unreached = (e: HttpClientError.HttpClientError): boolean => isTransportError(e.reason)

/** Why `hostname` is refused, where `address`, the first of its addresses that is not public, is reached. */
const notPublic = (hostname: string, address: string): string =>
  hostname === address
    ? `${hostname} is not a public address`
    : `${hostname} resolves to ${address}, which is not a public address`

/**
 * The addresses `url`'s host may be reached at: those the library handed over for it, its own when it is an IP, else
 * every address its name resolves to.
 */
const addressesOf = (
  url: URL,
  resolve: Resolver["Service"]
): Effect.Effect<ReadonlyArray<string>, Cause.UnknownError> =>
  Effect.flatMap(
    Effect.serviceOption(Assets.PinnedHost),
    (handed) =>
      Option.match(Option.filter(handed, (pinned) => pinned.hostname === url.hostname), {
        onSome: (pinned) => Effect.succeed(pinned.addresses),
        onNone: () => (isIp(url.hostname) ? Effect.succeed([url.hostname]) : resolve(url.hostname))
      })
  )

/**
 * The fetch options in context, with Bun's `tls.serverName`: the name sent in SNI, and the one the certificate is
 * checked against, when the address connected to is an IP.
 */
const serverNamed = (given: Option.Option<globalThis.RequestInit>, serverName: string): BunFetchRequestInit => {
  const init: BunFetchRequestInit = Option.getOrElse(given, () => ({}))
  return { ...init, tls: { ...init.tls, serverName } }
}

/**
 * `request` to `url`'s host, pinned: sent to the addresses checked for it, the host's name kept, each in turn while
 * one cannot be reached; the last one's error when none can.
 */
const sendPinned = /*#__PURE__*/ Effect.fnUntraced(function*(
  transport: HttpClient.HttpClient,
  resolve: Resolver["Service"],
  request: HttpClientRequest.HttpClientRequest,
  url: URL
) {
  const addresses = yield* Effect.mapError(
    addressesOf(url, resolve),
    (e) => unresolved(request, `${url.hostname} does not resolve: ${e.message}`)
  )
  const outside = Array.findFirst(
    addresses,
    (address) => !Option.getOrElse(Assets.isPublicAddress(address), () => false)
  )
  if (Option.isSome(outside)) return yield* refused(request, notPublic(url.hostname, outside.value))
  if (!Array.isReadonlyArrayNonEmpty(addresses)) {
    return yield* refused(request, `${url.hostname} resolves to no address`)
  }
  const named = url.protocol === "https:" && !isIp(url.hostname)
  const given = yield* Effect.serviceOption(FetchHttpClient.RequestInit)
  const sendTo = (address: string) => {
    const sent = transport.execute(
      HttpClientRequest.setHeader(
        HttpClientRequest.setUrl(request, Url.setHostname(url, hostOf(address)).href),
        "host",
        url.host
      )
    )
    return named ? Effect.provideService(sent, FetchHttpClient.RequestInit, serverNamed(given, url.hostname)) : sent
  }
  const [first, ...rest] = addresses
  return yield* Array.reduce(
    rest,
    sendTo(first),
    (tried, address) => Effect.catchIf(tried, unreached, () => sendTo(address))
  )
})

/**
 * `transport`, each request pinned (`sendPinned`): a host with an address that is not public, or with none, is
 * refused unsent, with an `InvalidUrlError` that says why. A request whose address does not read is the transport's to
 * refuse.
 */
export const pinned = (transport: HttpClient.HttpClient, resolve: Resolver["Service"]): HttpClient.HttpClient =>
  HttpClient.makeWith(
    Effect.flatMap((request): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> =>
      Result.match(Url.fromString(request.url), {
        onFailure: () => transport.execute(request),
        onSuccess: (url) => sendPinned(transport, resolve, request, url)
      })
    ),
    (request: HttpClientRequest.HttpClientRequest) => Effect.succeed(request)
  )

/** The client over the `HttpClient` and the `Resolver` in context, each request pinned (`pinned`). */
export const layerPinned: Layer.Layer<HttpClient.HttpClient, never, HttpClient.HttpClient | Resolver> =
  /*#__PURE__*/ Layer.effect(
    HttpClient.HttpClient,
    /*#__PURE__*/ Effect.gen(function*() {
      return pinned(yield* HttpClient.HttpClient, yield* Resolver)
    })
  )

/** The host's client: fetch, each request pinned to an address the system's resolver gave and the check passed. */
export const layer: Layer.Layer<HttpClient.HttpClient> = /*#__PURE__*/ Layer.provide(
  layerPinned,
  /*#__PURE__*/ Layer.merge(FetchHttpClient.layer, layerResolver)
)
