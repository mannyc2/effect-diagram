/**
 * What an `Assets` layer keeps and how it reads: a picture's size read once, sizes asked at once one read, a failure
 * never kept, and many pictures read in bounded batches, each read in its own caller's context.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Assets from "effect-diagram/Assets"
import * as Observe from "effect-diagram/Observe"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { make, refuse } from "../../render/src/internal/render/assets.ts"

/** A 1×1 PNG. */
const DOT = Result.getOrThrow(
  Base64.decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="
  )
)

const hrefs = (n: number) => Array.makeBy(n, (i) => `asset:${i}`)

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
      expect(yield* assets.probe("asset:a")).toEqual({ width: 1, height: 1 })
      yield* assets.resolve("asset:b")
      expect(yield* assets.probe("asset:a")).toEqual({ width: 1, height: 1 })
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
      const first = yield* Effect.forkChild(assets.probe("asset:a"))
      yield* Deferred.await(asked)
      const rest = yield* Effect.forkChild(
        Effect.forEach(Array.range(1, 10), () => assets.probe("asset:a"), { concurrency: 10 }),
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
      const assets = yield* make((href) =>
        Effect.suspend(() => (++told.reads === 1 ? Effect.fail(refuse(href, "offline")) : Effect.succeed(DOT)))
      )
      expect((yield* Effect.flip(assets.probe("asset:a"))).reason).toBe("offline")
      expect(yield* assets.probe("asset:a")).toEqual({ width: 1, height: 1 })
      yield* assets.probe("asset:a")
      expect(told.reads).toBe(2)
    }))

  it.effect("tells its own cache's operations, beside the picture's", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL, capacity: 256 })
      const assets = yield* make(() => Effect.succeed(DOT))
      yield* Effect.andThen(assets.probe("asset:a"), assets.probe("asset:a")).pipe(Observe.withSink(r))
      expect(cacheOf(r)).toEqual([
        "render/probes miss asset:a",
        "render/assets miss asset:a",
        "render/assets store asset:a",
        "render/probes store asset:a",
        "render/probes hit asset:a"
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
        href === "asset:0" ? Effect.never : href === "asset:1" ? Effect.fail(refuse(href, "gone")) : Effect.succeed(DOT)
      )
      const stuck = yield* Effect.forkChild(assets.resolve("asset:0"), { startImmediately: true })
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
        assets.resolve("asset:a").pipe(Observe.withSink(r)),
        assets.resolve("asset:b")
      ], { concurrency: 2 })
      expect(heard).toEqual(["asset:a told", "asset:b none"])
    }))
})
