/**
 * What an `Assets` layer keeps and how it reads: a picture's size read once, sizes asked at once one read, a failure
 * never kept, and many pictures read in bounded batches, each read in its own caller's context.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Assets from "@effect-diagram/render/Assets"
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** A 1×1 PNG. */
const DOT = Result.getOrThrow(
  Base64.decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="
  )
)

/** The address of a picture called `name`. */
const at = (name: string | number) => `https://cdn.test/${name}`
const hrefs = (n: number) => Array.makeBy(n, (i) => at(i))

/** What `load` gives for an address: its bytes, or the status it is refused with. */
type Load = (href: string) => Effect.Effect<Uint8Array | number>

/** The web layer's service over a client that answers with `load`; it keeps `cacheCapacity` pictures. */
const make = (load: Load, cacheCapacity?: number) => {
  const client = HttpClient.make((request, url) =>
    Effect.map(load(url.href), (answer) =>
      HttpClientResponse.fromWeb(
        request,
        typeof answer === "number" ? new Response(null, { status: answer }) : new Response(new Uint8Array(answer))
      ))
  )
  return Effect.map(
    Layer.build(Assets.layerHttp({ allow: () => true, cacheCapacity })).pipe(
      Effect.provideService(HttpClient.HttpClient, client)
    ),
    (context) => Context.get(context, Assets.Assets)
  )
}

/** A reader that takes a few turns, counting its reads and how many ran at once. */
const reader = () => {
  const told = { reads: 0, now: 0, most: 0 }
  const load = () =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        told.reads++
        told.now++
        told.most = Math.max(told.most, told.now)
      }),
      () => Effect.as(Effect.forEach(Array.range(1, 5), () => Effect.yieldNow, { concurrency: 1 }), DOT),
      () =>
        Effect.sync(() => {
          told.now--
        })
    )
  return { told, load }
}

const isCacheOp = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("CacheOp")

const cacheOf = (r: Observe.FlightRecorder): ReadonlyArray<string> =>
  Array.flatMap(r.snapshot(), ({ event: e }) => (isCacheOp(e) ? [`${e.cache} ${e.op} ${e.key}`] : []))

describe("Assets.probe", () => {
  it.effect("keeps a size once read, past the picture it was read from", () =>
    Effect.gen(function*() {
      const { load, told } = reader()
      // One picture kept: reading `b` drops `a`'s bytes, and not its size.
      const assets = yield* make(load, 1)
      expect(yield* assets.probe(at("a"))).toEqual({ width: 1, height: 1 })
      yield* assets.resolve(at("b"))
      expect(yield* assets.probe(at("a"))).toEqual({ width: 1, height: 1 })
      expect(told.reads).toBe(2)
    }))

  it.effect("reads once for probes asked at once, one of them interrupted", () =>
    Effect.gen(function*() {
      const open = yield* Deferred.make<void>()
      const asked = yield* Deferred.make<void>()
      const told = { reads: 0 }
      const assets = yield* make(() =>
        Effect.gen(function*() {
          told.reads++
          yield* Deferred.succeed(asked, undefined)
          yield* Deferred.await(open)
          return DOT
        })
      )
      const first = yield* Effect.forkChild(assets.probe(at("a")))
      yield* Deferred.await(asked)
      const rest = yield* Effect.forkChild(
        Effect.forEach(Array.range(1, 10), () => assets.probe(at("a")), { concurrency: 10 }),
        { startImmediately: true }
      )
      yield* Fiber.interrupt(first)
      yield* Deferred.succeed(open, undefined)
      expect(yield* Fiber.join(rest)).toEqual(Array.makeBy(10, () => ({ width: 1, height: 1 })))
      expect(told.reads).toBe(1)
    }))

  it.effect("tries again after a failure", () =>
    Effect.gen(function*() {
      const told = { reads: 0 }
      const assets = yield* make(() => Effect.sync(() => (++told.reads === 1 ? 404 : DOT)))
      expect((yield* Effect.flip(assets.probe(at("a")))).reason).toBe("it answered 404")
      expect(yield* assets.probe(at("a"))).toEqual({ width: 1, height: 1 })
      yield* assets.probe(at("a"))
      expect(told.reads).toBe(2)
    }))

  it.effect("tells its own cache's operations, beside the picture's", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL, capacity: 256 })
      const assets = yield* make(() => Effect.succeed(DOT))
      yield* Effect.andThen(assets.probe(at("a")), assets.probe(at("a"))).pipe(Observe.withSink(r))
      expect(cacheOf(r)).toEqual([
        `render/probes miss ${at("a")}`,
        `render/assets miss ${at("a")}`,
        `render/probes hit ${at("a")}`
      ])
    }))
})

describe("Assets.resolve, for many pictures", () => {
  it.effect("reads at most eight at once, however many are asked", () =>
    Effect.gen(function*() {
      const { load, told } = reader()
      const assets = yield* make(load)
      const found = yield* Effect.forEach(hrefs(50), (href) => assets.resolve(href), { concurrency: 50 })
      expect(found).toHaveLength(50)
      expect([told.reads, told.most]).toEqual([50, 8])
    }))

  it.effect("draws a scene of many pictures in bounded batches, each address read once", () =>
    Effect.gen(function*() {
      const { load, told } = reader()
      const assets = yield* make(load)
      const scene = Scene.overlay(
        Scene.empty(400, 400),
        Array.map([...hrefs(20), ...hrefs(20)], (href, i): Scene.Mark => ({
          _tag: "Image",
          id: `p${i}`,
          role: "node",
          x: i * 10,
          y: 0,
          width: 10,
          height: 10,
          href
        }))
      )
      const svg = yield* Svg.writeSelfContained(scene, {}).pipe(
        Effect.provide(Layer.merge(Layer.succeed(Assets.Assets, assets), Text.layerFontsBuiltin))
      )
      expect(String.split(svg, "data:image/png").length - 1).toBe(40)
      expect([told.reads, told.most]).toEqual([20, 8])
    }))

  it.effect("answers each lookup as its read ends: one that fails or never ends holds up none beside it", () =>
    Effect.gen(function*() {
      const assets = yield* make((href) =>
        href === at(0) ? Effect.never : href === at(1) ? Effect.succeed(404) : Effect.succeed(DOT)
      )
      const stuck = yield* Effect.forkChild(assets.resolve(at(0)), { startImmediately: true })
      const rest = yield* Effect.forEach(hrefs(30).slice(1), (href) => Effect.result(assets.resolve(href)), {
        concurrency: 30
      })
      expect(Array.filter(rest, Result.isFailure)).toHaveLength(1)
      expect(Array.filter(rest, Result.isSuccess)).toHaveLength(28)
      yield* Fiber.interrupt(stuck)
    }))

  it.effect("reads each picture of a batch in its own caller's context", () =>
    Effect.gen(function*() {
      const heard: Array<string> = []
      const assets = yield* make((href) =>
        Effect.as(
          Effect.map(Observe.bound(Observe.WIDE), (sink) =>
            heard.push(`${href} ${sink === undefined ? "none" : "told"}`)),
          DOT
        )
      )
      const r = yield* Observe.make({ mask: Observe.ALL, capacity: 256 })
      yield* Effect.all([
        assets.resolve(at("a")).pipe(Observe.withSink(r)),
        assets.resolve(at("b"))
      ], { concurrency: 2 })
      expect(heard).toEqual([`${at("a")} told`, `${at("b")} none`])
    }))
})
