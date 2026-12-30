/**
 * `Assets.layerHttp`'s security contract (spec 07 §2.2) over a web of the test's own, which never reaches the network:
 * the client is handed the addresses checked for the host it connects to, an address that carries a private one in any
 * form a URL or a resolver may write is refused, a redirect is checked and asked for as an address of its own, every
 * response is released (its request aborted or its body read) whatever it answered, and a data URL is held to the same
 * caps as a picture from the web.
 */
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as String from "effect/String"

/** A 1×1 PNG. */
const DOT = Result.getOrThrow(
  Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
)

/** A PNG's first 33 bytes: its signature and an IHDR that says `width` × `height`. */
const pngHeader = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  bytes.set([8, 6, 0, 0, 0], 24)
  return bytes
}

/** One request the web answered: where to, the addresses it was handed, and whether its response was let go. */
interface Exchange {
  readonly href: string
  /** The trace headers it was asked with. */
  readonly trace: ReadonlyArray<string>
  readonly pinned: Option.Option<{ readonly hostname: string; readonly addresses: ReadonlyArray<string> }>
  readonly signal: AbortSignal
  readonly body: { ended: boolean; cancelled: boolean }
  /** The response as the client returned it, held so no collector can abort it on the test's behalf. */
  readonly response: HttpClientResponse.HttpClientResponse
}

/** An answer: its status, headers, and body (bytes once, or 1 KB chunks that never end). */
interface Answer {
  readonly status: number
  readonly headers?: Record<string, string>
  readonly body: Uint8Array | "endless"
}

const released = (e: Exchange) => e.signal.aborted || e.body.ended || e.body.cancelled

/** A web that answers each address with `answers`, a 1×1 PNG where it has none, and keeps every exchange. */
const web = (answers: Readonly<Record<string, Answer>>) => {
  const exchanges: Array<Exchange> = []
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url, signal, fiber) =>
      Effect.sync(() => {
        const answer = answers[url.href] ?? { status: 200, body: DOT }
        const body = { ended: false, cancelled: false }
        let sent = false
        const stream = new ReadableStream<Uint8Array>({
          pull: (controller) => {
            if (answer.body === "endless") return controller.enqueue(new Uint8Array(1024))
            if (sent) {
              body.ended = true
              return controller.close()
            }
            sent = true
            controller.enqueue(answer.body)
          },
          cancel: () => {
            body.cancelled = true
          }
        })
        const response = HttpClientResponse.fromWeb(
          request,
          new Response(stream, { status: answer.status, headers: answer.headers ?? { "content-type": "image/png" } })
        )
        exchanges.push({
          href: url.href,
          trace: Array.filter(["b3", "traceparent", "tracestate"], (name) => Headers.has(request.headers, name)),
          pinned: Context.getOption(fiber.context, Assets.PinnedHost),
          signal,
          body,
          response
        })
        return response
      })
    )
  )
  return { exchanges, layer }
}

/**
 * What `resolve` makes of `href` through `layerHttp(options)` over `answers`, asked by the client `prepare` makes of
 * the web's: its media type or why it was refused.
 */
const through = (
  href: string,
  options: Partial<Assets.HttpAssetsOptions>,
  answers: Readonly<Record<string, Answer>> = {},
  prepare: (client: HttpClient.HttpClient) => HttpClient.HttpClient = (client) => client
) => {
  const { exchanges, layer } = web(answers)
  const client = Layer.effect(HttpClient.HttpClient, Effect.map(HttpClient.HttpClient, prepare)).pipe(
    Layer.provide(layer)
  )
  return Effect.gen(function*() {
    const assets = yield* Assets.Assets
    const outcome = yield* Effect.match(assets.resolve(href), {
      onFailure: (e) => `refused: ${e.reason}`,
      onSuccess: (r) => r.mime
    })
    return { outcome, exchanges }
  }).pipe(Effect.provide(Assets.layerHttp({ allow: () => true, ...options }).pipe(Layer.provide(client))))
}

/** A resolver of the test's own: each name the addresses the table gives it, any other name a public address. */
const resolver = (table: Readonly<Record<string, ReadonlyArray<string>>>) => (hostname: string) =>
  Effect.succeed(table[hostname] ?? ["93.184.216.34"])

describe("Assets.layerHttp: the connection", () => {
  it.effect("asks for an address as it is written, its query's spelling kept: a signed one is refused otherwise", () =>
    Effect.gen(function*() {
      const query = "?sig=a%20b~c%2Fd&flag&x=(1)"
      const signed = `https://cdn.test/dot.png${query}`
      const { exchanges, outcome } = yield* through(`https://a.test/moved.png${query}`, {}, {
        [`https://a.test/moved.png${query}`]: { status: 302, headers: { location: signed }, body: DOT }
      })
      expect([outcome, Array.map(exchanges, (e) => e.href)]).toEqual([
        "image/png",
        [`https://a.test/moved.png${query}`, signed]
      ])
    }))

  it.effect("tells an outside host nothing of the trace it is fetched in, on any hop", () =>
    Effect.gen(function*() {
      const { exchanges, outcome } = yield* Effect.withSpan(
        through("https://a.test/dot.png", {}, {
          "https://a.test/dot.png": { status: 302, headers: { location: "https://b.test/dot.png" }, body: DOT }
        }),
        "page"
      )
      expect(outcome).toBe("image/png")
      expect(Array.map(exchanges, (e) => e.trace)).toEqual([[], []])
    }))

  it.effect("is handed the addresses checked for its host, in their one canonical form, on every hop", () =>
    Effect.gen(function*() {
      const resolveHost = resolver({
        "cdn.test": ["93.184.216.34"],
        // 93.184.216.34 written in octal, as inet_aton reads it: the client must connect to the address checked.
        "octal.test": ["0135.0270.0330.042"],
        "mirror.test": ["2606:2800:220:1:248:1893:25c8:1946", "93.184.216.35"]
      })
      const pins = (r: { readonly exchanges: ReadonlyArray<Exchange> }) =>
        Array.map(r.exchanges, (e) => [e.href, Option.getOrUndefined(e.pinned)] as const)
      expect(pins(yield* through("https://cdn.test/dot.png", { resolveHost }))).toEqual([
        ["https://cdn.test/dot.png", { hostname: "cdn.test", addresses: ["93.184.216.34"] }]
      ])
      expect(pins(yield* through("https://octal.test/dot.png", { resolveHost }))).toEqual([
        ["https://octal.test/dot.png", { hostname: "octal.test", addresses: ["93.184.216.34"] }]
      ])
      expect(pins(yield* through("http://93.184.216.34/dot.png", {}))).toEqual([
        ["http://93.184.216.34/dot.png", { hostname: "93.184.216.34", addresses: ["93.184.216.34"] }]
      ])
      // A redirect to another host: the second request is handed the second host's addresses.
      const moved = { status: 302, headers: { location: "https://mirror.test/dot.png" }, body: "endless" } as const
      expect(
        pins(yield* through("https://cdn.test/moved.png", { resolveHost }, { "https://cdn.test/moved.png": moved }))
      )
        .toEqual([
          ["https://cdn.test/moved.png", { hostname: "cdn.test", addresses: ["93.184.216.34"] }],
          [
            "https://mirror.test/dot.png",
            { hostname: "mirror.test", addresses: ["2606:2800:220:1:248:1893:25c8:1946", "93.184.216.35"] }
          ]
        ])
      // With no resolver, a name is not resolved here, so there is nothing to pin: the client resolves it.
      expect(pins(yield* through("https://cdn.test/dot.png", {}))).toEqual([["https://cdn.test/dot.png", undefined]])
    }))
})

describe("Assets.isPublicAddress", () => {
  it("refuses every form that carries a private address, worked out by hand", () => {
    const table: ReadonlyArray<readonly [string, boolean, string]> = [
      ["93.184.216.34", true, "a public IPv4 address"],
      ["2606:2800:220:1:248:1893:25c8:1946", true, "a public IPv6 address"],
      ["64:ff9b::93.184.216.34", true, "well-known NAT64 carrying a public address"],
      ["0x5d.0xb8.0xd8.0x22", true, "93.184.216.34 in hex"],
      ["::ffff:0:127.0.0.1", false, "IPv4-translated (::ffff:0:0/96) carrying 127.0.0.1"],
      ["::ffff:0:7f00:1", false, "the same as a URL writes it"],
      ["64:ff9b:1::a00:1", false, "local-use NAT64 (64:ff9b:1::/48), never routed publicly"],
      ["64:ff9b::10.0.0.1", false, "well-known NAT64 carrying 10.0.0.1"],
      ["2001::1", false, "Teredo (2001::/32)"],
      ["2001:0:4136:e378:8000:63bf:3fff:fdd2", false, "a Teredo address with a server and client in it"],
      ["012.0.0.1", false, "10.0.0.1 with its first part in octal, as inet_aton reads it"],
      ["0177.0.0.1", false, "127.0.0.1 in octal"],
      ["0x7f.1", false, "127.0.0.1 in hex and short form"],
      ["127.1", false, "127.0.0.1 in short form"],
      ["2130706433", false, "127.0.0.1 as one number"],
      ["0xa9.0xfe.0xa9.0xfe", false, "169.254.169.254 in hex"]
    ]
    expect(Array.map(table, ([address, , what]) => [what, Assets.isPublicAddress(address)])).toStrictEqual(
      Array.map(table, ([, expected, what]) => [what, Option.some(expected)])
    )
  })

  it.effect("refuses such an address written in a URL or given by the resolver, before asking for it", () =>
    Effect.gen(function*() {
      const resolveHost = resolver({
        "translated.test": ["::ffff:0:7f00:1"],
        "nat64.test": ["64:ff9b:1::a00:1"],
        "teredo.test": ["2001::1"],
        "octal.test": ["012.0.0.1"],
        "number.test": ["2130706433"]
      })
      const hrefs = [
        "http://[::ffff:0:127.0.0.1]/dot.png",
        "http://[64:ff9b:1::a00:1]/dot.png",
        "http://[2001::1]/dot.png",
        "http://012.0.0.1/dot.png",
        "http://0x7f.1/dot.png",
        "https://translated.test/dot.png",
        "https://nat64.test/dot.png",
        "https://teredo.test/dot.png",
        "https://octal.test/dot.png",
        "https://number.test/dot.png"
      ]
      const seen = yield* Effect.forEach(
        hrefs,
        (href) => Effect.map(through(href, { resolveHost }), (r) => [href, r.outcome, r.exchanges.length] as const),
        { concurrency: 1 }
      )
      expect(Array.filter(seen, ([, outcome, asked]) => !String.startsWith("refused")(outcome) || asked > 0)).toEqual(
        []
      )
    }))
})

describe("Assets.layerHttp: responses", () => {
  const answers: Readonly<Record<string, Answer>> = {
    "https://cdn.test/moved.png": { status: 302, headers: { location: "/dot.png" }, body: "endless" },
    "https://cdn.test/missing.png": { status: 404, body: "endless" },
    "https://cdn.test/busy.png": { status: 503, body: "endless" },
    "https://cdn.test/declared.png": {
      status: 200,
      headers: { "content-type": "image/png", "content-length": "1000000000" },
      body: "endless"
    },
    "https://cdn.test/endless.png": { status: 200, body: "endless" }
  }
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["a redirect, followed", "https://cdn.test/moved.png"],
    ["a 404", "https://cdn.test/missing.png"],
    ["a 503, tried again", "https://cdn.test/busy.png"],
    ["a Content-Length past maxBytes", "https://cdn.test/declared.png"],
    ["a body that streams past maxBytes", "https://cdn.test/endless.png"]
  ]
  for (const [what, href] of cases) {
    it.effect(`are each released once read: ${what}`, () =>
      Effect.gen(function*() {
        const { exchanges } = yield* through(href, { maxBytes: 16 * 1024, retry: Schedule.recurs(1) }, answers)
        expect(exchanges.length).toBeGreaterThan(0)
        expect(Array.map(exchanges, (e) => [e.href, released(e)])).toEqual(
          Array.map(exchanges, (e) => [e.href, true])
        )
      }))
  }
})

describe("Assets.layerHttp: redirects", () => {
  const to = (status: number, location?: string): Answer => ({
    status,
    headers: location === undefined ? {} : { location },
    body: "endless"
  })
  const answers: Readonly<Record<string, Answer>> = {
    "https://cdn.test/300.png": to(300, "/dot.png"),
    "https://cdn.test/301.png": to(301, "/dot.png"),
    "https://cdn.test/303.png": to(303, "https://other.test/dot.png"),
    "https://cdn.test/308.png": to(308, "dot.png"),
    "https://cdn.test/twice.png": to(302, "/301.png"),
    "https://cdn.test/nowhere.png": to(302),
    "https://cdn.test/lost.png": to(302, "/nowhere.png")
  }

  it.effect("follows a redirect to the address it names, read against the one it came from, and no other 3xx", () =>
    Effect.gen(function*() {
      const other = "https://other.test/dot.png"
      const dot = "https://cdn.test/dot.png"
      for (const [from, last] of [["301", dot], ["303", other], ["308", dot]] as const) {
        const { exchanges, outcome } = yield* through(`https://cdn.test/${from}.png`, {}, answers)
        expect([from, outcome, ...Array.map(exchanges, (e) => e.href)]).toEqual(
          [from, "image/png", `https://cdn.test/${from}.png`, last]
        )
      }
      // A 300 offers a choice of addresses. fetch does not follow it either.
      const choice = yield* through("https://cdn.test/300.png", {}, answers)
      expect([choice.outcome, choice.exchanges.length]).toEqual(["refused: it answered 300", 1])
    }))

  it.effect("says why it stops: too many, or an answer that names no address, also at the last one allowed", () =>
    Effect.gen(function*() {
      const why = (name: string, maxRedirects: number) =>
        Effect.map(through(`https://cdn.test/${name}.png`, { maxRedirects }, answers), (r) => r.outcome)
      expect(yield* why("twice", 2)).toBe("image/png")
      expect(yield* why("twice", 1)).toBe("refused: it redirects more than 1 times")
      expect(yield* why("twice", 0)).toBe("refused: it redirects more than 0 times")
      expect(yield* why("nowhere", 5)).toBe("refused: it answered 302 with no Location")
      expect(yield* why("lost", 1)).toBe("refused: it answered 302 with no Location")
    }))

  it.effect("refuses a redirect to an address it would not ask for itself, and sends nothing there", () =>
    Effect.gen(function*() {
      const table = [
        ["http://169.254.169.254/latest/meta-data", "169.254.169.254 is not a public address"],
        // 127.0.0.1 carried in IPv6: 127.0 is 7f00 in hex, and 0.1 is 1.
        ["http://[::ffff:127.0.0.1]/dot.png", "[::ffff:7f00:1] is not a public address"],
        ["https://inner.test/dot.png", "inner.test resolves to 10.0.0.5, which is not a public address"],
        ["http://localhost/dot.png", "localhost is this machine"],
        ["https://me:secret@cdn.test/dot.png", "it carries credentials"],
        ["file:///etc/hosts", "file: is not fetched: only http and https are"],
        ["https://closed.test/dot.png", "closed.test is not allowed"]
      ] as const
      const options: Partial<Assets.HttpAssetsOptions> = {
        allow: (url) => url.hostname !== "closed.test",
        resolveHost: resolver({ "inner.test": ["10.0.0.5"] })
      }
      for (const [location, why] of table) {
        const moved = "https://cdn.test/moved.png"
        const { exchanges, outcome } = yield* through(moved, options, { [moved]: to(302, location) })
        expect([location, outcome, ...Array.map(exchanges, (e) => e.href)]).toEqual(
          [location, `refused: ${why}`, moved]
        )
      }
    }))

  it.effect("asks each address with a request of its own: a key the program adds for one host reaches no other", () =>
    Effect.gen(function*() {
      const keyed = HttpClient.mapRequest((request) =>
        String.startsWith("https://cdn.test/")(request.url)
          ? HttpClientRequest.setHeader(request, "x-api-key", "secret")
          : request
      )
      const chain = {
        "https://cdn.test/first.png": to(302, "https://b.test/second.png"),
        "https://b.test/second.png": to(302, "https://cdn.test/dot.png")
      }
      const { exchanges, outcome } = yield* through("https://cdn.test/first.png", {}, chain, keyed)
      expect(outcome).toBe("image/png")
      expect(Array.map(exchanges, (e) => [e.href, e.response.request.headers["x-api-key"]])).toEqual([
        ["https://cdn.test/first.png", "secret"],
        ["https://b.test/second.png", undefined],
        ["https://cdn.test/dot.png", "secret"]
      ])
    }))

  it.effect("goes by the address asked for, not by the one the program's own client sends it through", () =>
    Effect.gen(function*() {
      // The program chose a proxy inside its own network: https://cdn.test/x is asked of it as /cdn.test/x.
      const proxied = HttpClient.mapRequest((request) =>
        HttpClientRequest.setUrl(request, String.replace(request.url, "https://", "http://10.0.0.2/"))
      )
      const allow = (url: Assets.WebAddress) => url.hostname === "cdn.test"
      const moved = { "http://10.0.0.2/cdn.test/moved.png": to(302, "/dot.png") }
      const { exchanges, outcome } = yield* through("https://cdn.test/moved.png", { allow }, moved, proxied)
      expect([outcome, ...Array.map(exchanges, (e) => e.href)]).toEqual([
        "image/png",
        "http://10.0.0.2/cdn.test/moved.png",
        "http://10.0.0.2/cdn.test/dot.png"
      ])
    }))

  it.effect("asks allow and resolveHost as methods of the options they were given in", () =>
    Effect.gen(function*() {
      const options = {
        own: "cdn.test",
        allow(url: Assets.WebAddress) {
          return url.hostname === this.own
        },
        resolveHost(hostname: string) {
          return Effect.succeed(hostname === this.own ? ["93.184.216.34"] : [])
        }
      }
      expect((yield* through("https://cdn.test/dot.png", options)).outcome).toBe("image/png")
      expect((yield* through("https://b.test/dot.png", options)).outcome).toBe("refused: b.test is not allowed")
    }))
})

describe("Assets.layerHttp: data URLs", () => {
  it.effect("holds a data URL to maxPixels and maxBytes, as it holds a picture from the web", () =>
    Effect.gen(function*() {
      const data = (bytes: Uint8Array) => `data:image/png;base64,${Base64.encode(bytes)}`
      // A 300 × 150 header is 45,000 pixels: past a cap of 100.
      const bomb = yield* through(data(pngHeader(300, 150)), { maxPixels: 100 })
      expect(bomb.outcome).toMatch(/^refused: .*300×150/)
      // A 1×1 PNG is 68 bytes: past a cap of 64.
      const large = yield* through(data(DOT), { maxBytes: 64 })
      expect(large.outcome).toMatch(/^refused: .*64 bytes/)
      // Within both caps it reads, and asks no web for it.
      const dot = yield* through(data(DOT), {})
      expect([dot.outcome, dot.exchanges.length]).toEqual(["image/png", 0])
    }))
})
