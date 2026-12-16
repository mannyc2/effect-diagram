/**
 * The board's clock and its store (spec 04 §3.3, contract C4's `Persistence`): a replica's clock only moves on, and
 * the memory store tells every kept entry in clock order, then each one appended later, an entry appended while a
 * reader reads the kept ones included. Each check runs against the real module and against the planted mutant it
 * exists to catch, `v2/p4-board`'s store among them.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as PubSub from "effect/PubSub"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Hlc from "../../../board/src/internal/board/hlc.ts"

const at = (wallMs: number, logical: number, replicaId: string): Board.Hlc => ({ wallMs, logical, replicaId })

/** An entry that names itself: its patch sets the title to its name. */
const entry = (name: string, hlc: Board.Hlc): Board.Entry => ({
  hlc,
  patch: [{ op: "replace", path: "/title", value: name }],
  target: "model"
})
const nameOf = (e: Board.Entry): string => {
  const op = e.patch[0]
  return op !== undefined && "value" in op && typeof op.value === "string" ? op.value : ""
}

describe("Hlc", () => {
  it("ticks past the last time, whatever the wall clock says", () => {
    const last = at(5, 2, "r")
    expect(Hlc.tick(last, 9)).toEqual(at(9, 0, "r"))
    expect(Hlc.tick(last, 5)).toEqual(at(5, 3, "r"))
    expect(Hlc.tick(last, 3)).toEqual(at(5, 3, "r"))
    expect(Hlc.tick(last, Number.NaN)).toEqual(at(5, 3, "r"))
    expect(Hlc.tick(last, Number.POSITIVE_INFINITY)).toEqual(at(5, 3, "r"))
  })

  it("hears another replica's time and moves past both", () => {
    expect(Hlc.receive(at(5, 1, "a"), at(7, 4, "b"), 6)).toEqual(at(7, 5, "a"))
    expect(Hlc.receive(at(7, 2, "a"), at(7, 4, "b"), 3)).toEqual(at(7, 5, "a"))
    expect(Hlc.receive(at(8, 2, "a"), at(7, 4, "b"), 3)).toEqual(at(8, 3, "a"))
    expect(Hlc.receive(at(5, 1, "a"), at(6, 0, "b"), 9)).toEqual(at(9, 0, "a"))
  })

  it("orders by wall time, then counter, then replica", () => {
    const times = [at(5, 0, "b"), at(3, 9, "a"), at(5, 1, "a"), at(5, 0, "a")]
    expect(Array.sort(times, Hlc.Order)).toEqual([at(3, 9, "a"), at(5, 0, "a"), at(5, 0, "b"), at(5, 1, "a")])
  })

  // A replica's times only grow: each tick is later than the one before, the wall clock going back, standing still,
  // or no number at all. The mutant trusts the wall clock, and goes back with it.
  const grows = (tick: (local: Board.Hlc, nowMs: number) => Board.Hlc): boolean => {
    let last = at(0, 0, "r")
    for (const now of [5, 3, 3, Number.NaN, 8, -1]) {
      const next = tick(last, now)
      if (Hlc.Order(next, last) <= 0) return false
      last = next
    }
    return true
  }
  const trustsTheWall = (local: Board.Hlc, nowMs: number): Board.Hlc => ({
    wallMs: nowMs,
    logical: 0,
    replicaId: local.replicaId
  })

  it("only moves on; a clock that trusts the wall goes back", () => {
    expect(grows(Hlc.tick)).toBe(true)
    expect(grows(trustsTheWall)).toBe(false)
  })
})

/** `v2/p4-board`'s store (persistence.ts:45-48): it reads the kept entries, and subscribes once they are told. */
const subscribesAfterReading: Layer.Layer<Board.Persistence> = Layer.effect(
  Board.Persistence,
  Effect.gen(function*() {
    const kept = yield* Ref.make<ReadonlyArray<Board.Entry>>([])
    const fresh = yield* PubSub.unbounded<Board.Entry>()
    return Board.Persistence.of({
      append: (e) => Effect.asVoid(Effect.andThen(Ref.update(kept, (all) => [...all, e]), PubSub.publish(fresh, e))),
      entries: Stream.unwrap(
        Effect.map(
          Ref.get(kept),
          (all) => Stream.fromIterable(Array.sort(all, (a: Board.Entry, b: Board.Entry) => Hlc.Order(a.hlc, b.hlc)))
        )
      ).pipe(Stream.concat(Stream.fromPubSub(fresh)))
    })
  })
)

const isEnd = (name: string) => String.startsWith(name, "end")

/**
 * What a reader is told of the store when an entry, `x`, is appended while it handles the last kept one, `b`. Once
 * it goes on, entries named `end…` are appended, one a turn, until it hears one: whatever it was subscribed to by
 * then, it hears. The names it was told, the `end`s left out.
 */
const toldAcrossTheRead = (store: Layer.Layer<Board.Persistence>) =>
  Effect.gen(function*() {
    const persistence = yield* Board.Persistence
    yield* persistence.append(entry("a", at(1, 0, "r")))
    yield* persistence.append(entry("b", at(2, 0, "r")))
    const onLast = yield* Deferred.make<void>()
    const goOn = yield* Deferred.make<void>()
    const told: Array<string> = []
    const reader = yield* Effect.forkChild(Stream.runForEach(persistence.entries, (e) =>
      Effect.gen(function*() {
        told.push(nameOf(e))
        if (nameOf(e) !== "b") return
        yield* Deferred.succeed(onLast, undefined)
        yield* Deferred.await(goOn)
      })))
    yield* Deferred.await(onLast)
    yield* persistence.append(entry("x", at(3, 0, "r")))
    yield* Deferred.succeed(goOn, undefined)
    for (let i = 0; i < 100 && !Array.some(told, isEnd); i++) {
      yield* persistence.append(entry(`end${i}`, at(10 + i, 0, "r")))
      yield* Effect.yieldNow
    }
    yield* Fiber.interrupt(reader)
    return Array.filter(told, (name) => !isEnd(name))
  }).pipe(Effect.provide(store))

describe("layerPersistenceMemory", () => {
  it.effect("tells every kept entry in clock order, then each one appended later", () =>
    Effect.gen(function*() {
      const persistence = yield* Board.Persistence
      yield* persistence.append(entry("c", at(5, 0, "b")))
      yield* persistence.append(entry("a", at(3, 0, "a")))
      yield* persistence.append(entry("b", at(5, 0, "a")))
      const head = yield* Deferred.make<void>()
      const later = yield* Deferred.make<ReadonlyArray<string>>()
      yield* Effect.forkChild(
        persistence.entries.pipe(
          Stream.take(5),
          Stream.tap((e) => (nameOf(e) === "c" ? Deferred.succeed(head, undefined) : Effect.void)),
          Stream.runCollect,
          Effect.flatMap((all) => Deferred.succeed(later, Array.map(all, nameOf)))
        )
      )
      yield* Deferred.await(head)
      // Told after the kept ones in the order they were appended, though `e`'s time is before every kept one's.
      yield* persistence.append(entry("d", at(9, 0, "a")))
      yield* persistence.append(entry("e", at(1, 0, "a")))
      expect(yield* Deferred.await(later)).toEqual(["a", "b", "c", "d", "e"])
    }).pipe(Effect.provide(Board.layerPersistenceMemory)))

  it.effect("tells an entry appended while a reader reads the kept ones once; p4's store lost it", () =>
    Effect.gen(function*() {
      expect(yield* toldAcrossTheRead(Board.layerPersistenceMemory)).toEqual(["a", "b", "x"])
      expect(yield* toldAcrossTheRead(subscribesAfterReading)).toEqual(["a", "b"])
    }))
})
