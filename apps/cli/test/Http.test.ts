/**
 * The bin's pictures by address (spec 07 §2.2, item 2): a config's `Assets.layerHttp` fetches over the host's client
 * (`Http.layerPinned`), here over a resolver and a transport of the test's own, which never reach the network. The
 * client resolves each name itself and checks every address it gets: a name that resolves to one that is not public
 * is refused before the transport is asked, and never asked again by a retry; one that resolves to public addresses is
 * pinned, the request sent to the first of them under the name's `Host` header and SNI, and to the next while one
 * cannot be reached.
 */
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Http from "../src/http.ts"

/** A 1×1 PNG, its bytes in an `ArrayBuffer` of their own, as a `Response` takes them: the transport's every answer. */
const DOT = Uint8Array.from(Result.getOrThrow(
  Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
))

/** A request the transport was asked to send: where to, its `Host`, and the fetch options it ran under. */
interface Sent {
  readonly href: string
  readonly host: string | undefined
  /** Bun's `tls.serverName`: the name sent in SNI, and the one the certificate is checked against. */
  readonly serverName: string | undefined
  readonly redirect: string | undefined
}

/**
 * A resolver that answers each name as `table` does (a name it lacks resolves to no address), and a transport that
 * answers every request with a 1×1 PNG, but those to an address in `down`, which it cannot reach, and those for a path
 * in `moved`, which it redirects: each keeps what it was asked.
 */
const fakes = (
  table: Readonly<Record<string, ReadonlyArray<string>>>,
  down: ReadonlyArray<string> = [],
  moved: Readonly<Record<string, string>> = {}
) => {
  const sent: Array<Sent> = []
  const looked: Array<string> = []
  const transport = HttpClient.make((request, url, _signal, fiber) =>
    Effect.suspend(() => {
      const init: BunFetchRequestInit = Option.getOrElse(
        Context.getOption(fiber.context, FetchHttpClient.RequestInit),
        () => ({})
      )
      sent.push({
        href: url.href,
        host: Option.getOrUndefined(Headers.get(request.headers, "host")),
        serverName: init.tls?.serverName,
        redirect: init.redirect
      })
      if (down.includes(url.hostname)) {
        const reason = new HttpClientError.TransportError({ request, description: "connection refused" })
        return Effect.fail(new HttpClientError.HttpClientError({ reason }))
      }
      const location = moved[url.pathname]
      const answer = location === undefined
        ? new Response(DOT, { headers: { "content-type": "image/png" } })
        : new Response(null, { status: 302, headers: { location } })
      return Effect.succeed(HttpClientResponse.fromWeb(request, answer))
    })
  )
  const resolve = (hostname: string) =>
    Effect.sync(() => {
      looked.push(hostname)
      return table[hostname] ?? []
    })
  return { sent, looked, transport, resolve }
}

/**
 * What `Assets.layerHttp` makes of `href` over the host's client, names resolved by `table`, and the library's
 * `resolveHost` when given: its media type or why it was refused, what was sent, and the names the host looked up.
 */
const through = (
  href: string,
  table: Readonly<Record<string, ReadonlyArray<string>>>,
  resolveHost?: (hostname: string) => Effect.Effect<ReadonlyArray<string>>,
  o: {
    readonly down?: ReadonlyArray<string>
    readonly moved?: Readonly<Record<string, string>>
    readonly retries?: number
  } = {}
) => {
  const { sent, looked, transport, resolve } = fakes(table, o.down, o.moved)
  const client = Layer.merge(Layer.succeed(HttpClient.HttpClient, transport), Layer.succeed(Http.Resolver, resolve))
  return Effect.gen(function*() {
    const assets = yield* Assets.Assets
    const outcome = yield* Effect.match(assets.resolve(href), {
      onFailure: (e) => `refused: ${e.reason}`,
      onSuccess: (r) => r.mime
    })
    return { outcome, sent, looked }
  }).pipe(
    Effect.provide(
      Assets.layerHttp({ allow: () => true, retry: Schedule.recurs(o.retries ?? 0), resolveHost }).pipe(
        Layer.provide(Http.layerPinned),
        Layer.provide(client)
      )
    )
  )
}

/** `layerHttp`'s words for a request to `https://<host>/a.png` the host's client refused, and why. */
const refusal = (host: string, why: string) =>
  `refused: it did not load: InvalidUrl: ${host} ${why} (GET https://${host}/a.png)`

describe("the host's client", () => {
  it.effect("refuses a name that resolves to loopback or link-local, every address checked, before sending", () =>
    Effect.gen(function*() {
      const table = {
        "loop.test": ["127.0.0.1"],
        "metadata.test": ["169.254.169.254"],
        // A public address listed first lets no private one through.
        "mixed.test": ["93.184.216.34", "10.0.0.1"],
        "six.test": ["2606:2800:220:1:248:1893:25c8:1946", "::1"]
      }
      const refused = yield* Effect.forEach(
        ["loop.test", "metadata.test", "mixed.test", "six.test", "nowhere.test"],
        (host) => Effect.map(through(`https://${host}/a.png`, table), (r) => [r.outcome, r.sent.length]),
        { concurrency: 1 }
      )
      expect(refused).toEqual([
        [refusal("loop.test", "resolves to 127.0.0.1, which is not a public address"), 0],
        [refusal("metadata.test", "resolves to 169.254.169.254, which is not a public address"), 0],
        [refusal("mixed.test", "resolves to 10.0.0.1, which is not a public address"), 0],
        [refusal("six.test", "resolves to ::1, which is not a public address"), 0],
        [refusal("nowhere.test", "resolves to no address"), 0]
      ])
      // Asked for directly, not through the library, an address written as an IP is checked as itself.
      const { transport, resolve, sent } = fakes({})
      const direct = yield* Effect.flip(
        Http.pinned(transport, resolve).execute(HttpClientRequest.get("http://169.254.169.254/latest/meta-data"))
      )
      expect([direct.message, sent]).toEqual([
        "InvalidUrl: 169.254.169.254 is not a public address (GET http://169.254.169.254/latest/meta-data)",
        []
      ])
    }))

  it.effect("pins a name that resolves to public addresses: sent to the first, under the name's Host and SNI", () =>
    Effect.gen(function*() {
      const table = {
        "cdn.test": ["93.184.216.34", "93.184.216.35"],
        "six.test": ["2606:2800:220:1:248:1893:25c8:1946"],
        "plain.test": ["93.184.216.36"]
      }
      const tls = yield* through("https://cdn.test:8443/a.png?size=2", table)
      expect([tls.outcome, tls.sent, tls.looked]).toEqual([
        "image/png",
        [{
          href: "https://93.184.216.34:8443/a.png?size=2",
          host: "cdn.test:8443",
          serverName: "cdn.test",
          redirect: "manual"
        }],
        ["cdn.test"]
      ])
      expect((yield* through("https://six.test/a.png", table)).sent).toEqual([
        {
          href: "https://[2606:2800:220:1:248:1893:25c8:1946]/a.png",
          host: "six.test",
          serverName: "six.test",
          redirect: "manual"
        }
      ])
      // Plain HTTP has no TLS to name.
      expect((yield* through("http://plain.test/a.png", table)).sent).toEqual([
        { href: "http://93.184.216.36/a.png", host: "plain.test", serverName: undefined, redirect: "manual" }
      ])
    }))

  it.effect("a refusal is never retried: the name is looked up once, however many retries the layer allows", () =>
    Effect.gen(function*() {
      const refused = yield* through("https://loop.test/a.png", { "loop.test": ["127.0.0.1"] }, undefined, {
        retries: 2
      })
      expect([refused.outcome, refused.sent, refused.looked]).toEqual([
        refusal("loop.test", "resolves to 127.0.0.1, which is not a public address"),
        [],
        ["loop.test"]
      ])
    }))

  it.effect("tries the next address checked while one cannot be reached, and says the last one's error", () =>
    Effect.gen(function*() {
      const table = { "cdn.test": ["93.184.216.34", "93.184.216.35", "93.184.216.36"] }
      const sentTo = (r: { readonly sent: ReadonlyArray<Sent> }) => Array.map(r.sent, (s) => s.href)
      // The first is down: the second answers, and the third is never asked.
      const second = yield* through("https://cdn.test/a.png", table, undefined, { down: ["93.184.216.34"] })
      expect([second.outcome, sentTo(second), second.sent[1]?.host, second.sent[1]?.serverName]).toEqual([
        "image/png",
        ["https://93.184.216.34/a.png", "https://93.184.216.35/a.png"],
        "cdn.test",
        "cdn.test"
      ])
      // All three down: each asked once, and the last one's error is said.
      const none = yield* through("https://cdn.test/a.png", table, undefined, { down: table["cdn.test"] })
      expect([none.outcome, sentTo(none)]).toEqual([
        "refused: it did not load: Transport: connection refused (GET https://93.184.216.36/a.png)",
        ["https://93.184.216.34/a.png", "https://93.184.216.35/a.png", "https://93.184.216.36/a.png"]
      ])
    }))

  it.effect("follows a redirect under the name asked for, not the IP the request went to, each hop looked up", () =>
    Effect.gen(function*() {
      const table = { "cdn.test": ["93.184.216.34"], "inner.test": ["10.0.0.5"] }
      const cdn = (path: string) => ({
        href: `https://93.184.216.34${path}`,
        host: "cdn.test",
        serverName: "cdn.test",
        redirect: "manual"
      })
      const from = (location: string) =>
        through("https://cdn.test/moved.png", table, undefined, { moved: { "/moved.png": location } })
      const relative = yield* from("/dot.png")
      expect([relative.outcome, relative.sent, relative.looked]).toEqual([
        "image/png",
        [cdn("/moved.png"), cdn("/dot.png")],
        ["cdn.test", "cdn.test"]
      ])
      // To a name that resolves to a private address: refused, nothing sent to it.
      const inner = yield* from("https://inner.test/a.png")
      expect([inner.outcome, inner.sent]).toEqual([
        refusal("inner.test", "resolves to 10.0.0.5, which is not a public address"),
        [cdn("/moved.png")]
      ])
    }))

  it.effect("connects to the addresses the library checked, when its resolveHost gave them, and looks up none", () =>
    Effect.gen(function*() {
      // The host's resolver would answer otherwise: it is not asked.
      const handed = yield* through(
        "https://cdn.test/a.png",
        { "cdn.test": ["127.0.0.1"] },
        () => Effect.succeed(["93.184.216.37"])
      )
      expect([handed.outcome, handed.sent, handed.looked]).toEqual([
        "image/png",
        [{ href: "https://93.184.216.37/a.png", host: "cdn.test", serverName: "cdn.test", redirect: "manual" }],
        []
      ])
    }))
})
