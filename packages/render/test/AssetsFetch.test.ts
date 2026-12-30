/**
 * What `Assets.layerHttp` lets through and what it says of the rest, over a web that is a function of the test's own:
 * what a host may be, how large, how many tries and how long on a clock the test turns, and what it tells of these.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Schedule from "effect/Schedule"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { pngOf } from "./pictures.ts"

/** What the web answers one request: a response, no connection, or never anything. */
type Answer = Response | "offline" | "silence"

/** One request as the web saw it: when, where to, what it asked for and how a redirect is to be taken. */
interface Asked {
  readonly at: number
  readonly href: string
  readonly request: HttpClientRequest.HttpClientRequest
  readonly init: globalThis.RequestInit | undefined
}

const dot = (init?: ResponseInit) => new Response(pngOf(3, 2), init)

/** The service over a web that answers each request, by its address and how many came before it, with `answer`. */
const over = (answer: (href: string, before: number) => Answer, options: Partial<Assets.HttpAssetsOptions> = {}) => {
  const asked: Array<Asked> = []
  const client = HttpClient.make((request, url, _, fiber) =>
    Effect.gen(function*() {
      const init = Context.getOrUndefined(fiber.context, FetchHttpClient.RequestInit)
      const given = answer(url.href, asked.length)
      asked.push({ at: yield* Clock.currentTimeMillis, href: url.href, request, init })
      if (given === "silence") return yield* Effect.never
      if (given === "offline") {
        const reason = new HttpClientError.TransportError({ request, description: "no route" })
        return yield* new HttpClientError.HttpClientError({ reason })
      }
      return HttpClientResponse.fromWeb(request, given)
    })
  )
  const layer = Assets.layerHttp({ allow: () => true, ...options }).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client))
  )
  return { asked, layer }
}

/** What the picture at `href` comes to: its kind, or why there is none. */
const outcome = (href: string) =>
  Effect.flatMap(
    Assets.Assets,
    (assets) => Effect.match(assets.resolve(href), { onFailure: (e) => e.reason, onSuccess: ({ mime }) => mime })
  )

const PHOTO = "https://cdn.test/photo.png"
/** What `PHOTO` comes to where the web answers with `answer`, and how many requests that took. */
const photo = (answer: () => Answer, options: Partial<Assets.HttpAssetsOptions> = {}) => {
  const { asked, layer } = over(answer, { retry: Schedule.recurs(0), ...options })
  return Effect.map(Effect.provide(outcome(PHOTO), layer), (said) => [said, asked.length] as const)
}

describe("which address Assets.layerHttp asks for", () => {
  const refused: ReadonlyArray<readonly [string, string, string, Partial<Assets.HttpAssetsOptions>?]> = [
    ["an asset's id", "asset:logo", "layerHttp fetches web addresses"],
    ["a relative address", "art/a.png", "layerHttp fetches web addresses"],
    ["no address a URL can be", "https://a.test:port/a.png", "it is not a web address"],
    ["a name and a password", "https://me:secret@a.test/a.png", "it carries credentials"],
    ["a name alone", "https://me@a.test/a.png", "it carries credentials"],
    ["a password alone", "https://:secret@a.test/a.png", "it carries credentials"],
    ["a host the program does not allow", "https://a.test:81/a.png", "a.test:81 is not allowed", {
      allow: () => false
    }],
    ["this machine by name", "http://localhost:3000/a.png", "localhost is this machine"],
    ["this machine by a name under its own", "http://LOCAL.localhost./a.png", "local.localhost. is this machine"],
    ["a private address", "http://10.0.0.1/a.png", "10.0.0.1 is not a public address"],
    [
      "a name that resolves to nothing",
      "https://a.test/a.png",
      "a.test resolves to no address",
      { resolveHost: () => Effect.succeed([]) }
    ],
    [
      "a name with one address that is not public among others",
      "https://a.test/a.png",
      "a.test resolves to 10.0.0.5, which is not a public address",
      { resolveHost: () => Effect.succeed(["8.8.8.8", "10.0.0.5"]) }
    ],
    [
      "a name that resolves to a name",
      "https://a.test/a.png",
      "a.test resolves to b.test, which is not a public address",
      { resolveHost: () => Effect.succeed(["b.test"]) }
    ],
    [
      "a name the resolver itself refuses",
      "https://a.test/a.png",
      "no such name",
      { resolveHost: (href) => Effect.fail(new Assets.AssetError({ href, reason: "no such name" })) }
    ]
  ]
  for (const [what, href, reason, options] of refused) {
    it.effect(`is never ${what}`, () =>
      Effect.gen(function*() {
        const { asked, layer } = over(() => dot(), options)
        expect([yield* Effect.provide(outcome(href), layer), asked]).toEqual([reason, []])
      }))
  }

  it.effect("is a name that only ends or starts as this machine's does", () =>
    Effect.gen(function*() {
      for (const host of ["notlocalhost", "localhost.test"]) {
        const { layer } = over(() => dot())
        expect([host, yield* Effect.provide(outcome(`https://${host}/a.png`), layer)]).toEqual([host, "image/png"])
      }
    }))

  it.effect("is told to the program part by part", () =>
    Effect.gen(function*() {
      const seen: Array<ReadonlyArray<string>> = []
      const { layer } = over(() => dot(), {
        allow: (url) => {
          seen.push([url.origin, url.protocol, url.host, url.hostname, url.port, url.pathname, url.search])
          return true
        }
      })
      yield* Effect.provide(outcome("https://a.test:81/b/c.png?d=1#e"), layer)
      expect(seen).toEqual([["https://a.test:81", "https:", "a.test:81", "a.test", "81", "/b/c.png", "?d=1"]])
    }))
})

describe("how Assets.layerHttp asks", () => {
  it.effect("wants the four kinds it takes, and redirects left to it, beside what the program asks of fetch", () =>
    Effect.gen(function*() {
      const { asked, layer } = over(() => dot())
      yield* outcome(PHOTO).pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { credentials: "omit", redirect: "follow" }),
        Effect.provide(layer)
      )
      const [first] = asked
      expect([first?.request.method, first?.request.headers["accept"], first?.init]).toEqual([
        "GET",
        "image/png,image/jpeg,image/gif,image/webp",
        { credentials: "omit", redirect: "manual" }
      ])
    }))

  const chain = (href: string): Answer => {
    const n = Number(String.replace(href, "https://cdn.test/", ""))
    return n === 0 ? dot() : new Response(null, { status: 302, headers: { location: `/${n - 1}` } })
  }
  const hops: ReadonlyArray<readonly [string, number | undefined, number, string]> = [
    ["five unless told", undefined, 5, "image/png"],
    ["no sixth unless told", undefined, 6, "it redirects more than 5 times"],
    ["ten at most, however many are allowed", 99, 10, "image/png"],
    ["no eleventh, however many are allowed", 99, 11, "it redirects more than 10 times"],
    ["none where less than none are allowed", -1, 1, "it redirects more than 0 times"]
  ]
  for (const [what, maxRedirects, n, expected] of hops) {
    it.effect(`follows redirects: ${what}`, () =>
      Effect.gen(function*() {
        const { layer } = over(chain, { maxRedirects })
        expect(yield* Effect.provide(outcome(`https://cdn.test/${n}`), layer)).toBe(expected)
      }))
  }

  it.effect("says so where a redirect's address does not read", () =>
    Effect.gen(function*() {
      const lost = () => new Response(null, { status: 307, headers: { location: "https://a.test:port/" } })
      expect(yield* photo(lost)).toEqual(["its redirect https://a.test:port/ does not read", 1])
    }))
})

describe("what Assets.layerHttp takes for a picture", () => {
  const body = (...parts: ReadonlyArray<string | Uint8Array<ArrayBuffer>>) => () =>
    new Response(new Blob([...parts]), { headers: { "content-type": "image/png" } })
  const markup = "it is SVG or XML, which is never fetched, whatever its label"
  const other = "it is not a PNG, JPEG, GIF or WebP picture, whatever its label"
  const cases: ReadonlyArray<readonly [string, () => Answer, string]> = [
    ["a picture with a wrong label", () => dot({ headers: { "content-type": "text/html" } }), "image/png"],
    ["SVG with a picture's label", body("<svg xmlns=\"http://www.w3.org/2000/svg\"/>"), markup],
    ["XML after white space of each kind", body(" \t\r\n<?xml version=\"1.0\"?>"), markup],
    ["XML after a byte-order mark", body(new Uint8Array([0xef, 0xbb, 0xbf]), " <svg/>"), markup],
    ["words", body("a < b"), other],
    ["nothing", body(), other],
    ["AVIF, whose header is not read before it is drawn", body("\0\0\0\u001cftypavif"), other],
    ["a picture whose header is cut", body(pngOf(3, 2).slice(0, 20)), "its size does not read from its header"],
    ["an answer that is no answer to read", () => new Response("gone", { status: 410 }), "it answered 410"]
  ]
  for (const [what, answer, expected] of cases) {
    it.effect(`goes by the bytes: ${what}`, () =>
      Effect.gen(function*() {
        expect(yield* photo(answer)).toEqual([expected, 1])
      }))
  }

  // The picture is 33 bytes and says it is 3 × 2.
  const limits: ReadonlyArray<readonly [string, Partial<Assets.HttpAssetsOptions>, ResponseInit, string]> = [
    ["as many bytes as may be", { maxBytes: 33 }, {}, "image/png"],
    ["a byte more than may be", { maxBytes: 32 }, {}, "it is larger than 32 bytes"],
    [
      "more by its own word than may be",
      { maxBytes: 40 },
      { headers: { "content-length": "41" } },
      "it says it is 41 bytes, more than 40"
    ],
    ["as many by its own word as may be", { maxBytes: 40 }, { headers: { "content-length": "40" } }, "image/png"],
    [
      "more than it says, and than may be",
      { maxBytes: 32 },
      { headers: { "content-length": "9" } },
      "it is larger than 32 bytes"
    ],
    ["as many pixels as may be", { maxPixels: 6 }, {}, "image/png"],
    ["more pixels than may be", { maxPixels: 5 }, {}, "it is 3×2, more than 5 pixels"]
  ]
  for (const [what, options, init, expected] of limits) {
    it.effect(`goes by its limits: ${what}`, () =>
      Effect.gen(function*() {
        expect(yield* photo(() => dot(init), options)).toEqual([expected, 1])
      }))
  }

  it.effect("has limits where none are given: 64 million pixels, 20 MiB", () =>
    Effect.gen(function*() {
      const sized = (width: number, height: number) => photo(() => new Response(pngOf(width, height)))
      expect(yield* sized(64_000, 1000)).toEqual(["image/png", 1])
      expect(yield* sized(64_000, 1001)).toEqual(["it is 64000×1001, more than 64000000 pixels", 1])
      const said = (bytes: number) => photo(() => dot({ headers: { "content-length": `${bytes}` } }))
      expect(yield* said(20_971_520)).toEqual(["image/png", 1])
      expect(yield* said(20_971_521)).toEqual(["it says it is 20971521 bytes, more than 20971520", 1])
    }))
})

describe("how long Assets.layerHttp tries", () => {
  /** What `PHOTO` comes to after `wait`, and how many ms after the start each request was made. */
  const after = (
    wait: Duration.Input,
    answer: (href: string, before: number) => Answer,
    options: Partial<Assets.HttpAssetsOptions> = {}
  ) =>
    Effect.gen(function*() {
      const { asked, layer } = over(answer, options)
      const start = yield* Clock.currentTimeMillis
      const asking = yield* Effect.forkChild(Effect.provide(outcome(PHOTO), layer))
      yield* TestClock.adjust(wait)
      const done = asking.pollUnsafe()
      const said = done === undefined ? "still asking" : yield* Fiber.join(asking)
      yield* Fiber.interrupt(asking)
      return [said, Array.map(asked, (a) => a.at - start)]
    })
  const busy = () => new Response("", { status: 503 })

  it.effect("asks twice more of a host that is busy, 200 ms and then 400 ms later", () =>
    Effect.gen(function*() {
      expect(yield* after("5 seconds", busy)).toEqual(["it answered 503", [0, 200, 600]])
    }))

  it.effect("asks again where there was no connection, and takes the picture when it comes", () =>
    Effect.gen(function*() {
      expect(yield* after("5 seconds", (_, before) => (before === 0 ? "offline" : dot()))).toEqual(["image/png", [
        0,
        200
      ]])
    }))

  it.effect("asks once of a host that has no such picture", () =>
    Effect.gen(function*() {
      expect(yield* after("5 seconds", () => new Response("", { status: 404 }))).toEqual(["it answered 404", [0]])
    }))

  it.effect("asks again as often as it is told to, and says why it did not load", () =>
    Effect.gen(function*() {
      const [said, times] = yield* after("5 seconds", () => "offline", {
        retry: Schedule.upTo(Schedule.spaced("1 second"), { times: 1 })
      })
      expect(times).toEqual([0, 1000])
      expect(said).toMatch(/^it did not load: .*no route/)
    }))

  it.effect("gives up after ten seconds unless told, however many addresses these went to", () =>
    Effect.gen(function*() {
      const silence = () => "silence" as const
      expect(yield* after("9999 millis", silence)).toEqual(["still asking", [0]])
      expect(yield* after("10 seconds", silence)).toEqual(["it took longer than 10s", [0]])
      expect(yield* after("3 seconds", silence, { timeout: "3 seconds" })).toEqual(["it took longer than 3s", [0]])
    }))
})

describe("what Assets.layerHttp keeps", () => {
  it.effect("asks for a picture once while it is kept, and for one it dropped again", () =>
    Effect.gen(function*() {
      const { asked, layer } = over(() => dot(), { cacheCapacity: 2 })
      yield* Effect.forEach(["a", "b", "a", "c", "b", "c"], (name) => outcome(`https://cdn.test/${name}`), {
        concurrency: 1
      }).pipe(Effect.provide(layer))
      // With `a` asked for again, `b` is the one longest unasked when `c` comes, and is asked for anew.
      expect(Array.map(asked, (a) => String.replace(a.href, "https://cdn.test/", ""))).toEqual(["a", "b", "c", "b"])
    }))
})

describe("what Assets.layerHttp tells", () => {
  const isWide = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("WideEvent")

  it.effect("is each try again with how long after what, and each redirect with where to, no query in either", () =>
    Effect.gen(function*() {
      const { layer } = over((href, before) =>
        before === 0 ?
          new Response("", { status: 503 }) :
          before === 1 ?
          "offline" :
          String.includes("photo")(href)
          ? new Response(null, { status: 301, headers: { location: "/moved.png?key=2" } })
          : dot()
      )
      const told = yield* Observe.make({ mask: Observe.WIDE, capacity: 16 })
      const asking = yield* outcome(`${PHOTO}?key=1`).pipe(
        Effect.provide(layer),
        Observe.withSink(told),
        Effect.forkChild
      )
      yield* TestClock.adjust("5 seconds")
      expect(yield* Fiber.join(asking)).toBe("image/png")
      const events = Array.flatMap(told.snapshot(), ({ event: e }) => (isWide(e) ? [[e.unit, e.ok, e.fields]] : []))
      expect(events).toEqual([
        ["assets/http/retry", true, { url: PHOTO, attempt: 1, delayMs: 200, after: "status 503" }],
        ["assets/http/retry", true, { url: PHOTO, attempt: 2, delayMs: 400, after: "TransportError" }],
        ["assets/http/redirect", true, { from: PHOTO, to: "https://cdn.test/moved.png", status: 301, hop: 1 }]
      ])
    }))
})
