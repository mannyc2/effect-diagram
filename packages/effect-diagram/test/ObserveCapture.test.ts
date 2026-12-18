/**
 * A capture at its edges: an `ed.obs.*` span event decoded only when the recorder takes its case, a span not sampled
 * left out, a span that ended taking no more events and letting go of those it held, the span ring frozen with its
 * recorder, and a span's length never negative. On the `TestClock`, every number worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as TestClock from "effect/testing/TestClock"

const drag: Observe.Event = { _tag: "DragFrame", session: "s1", phase: "move", x: 1, y: 2 }
const kernel: Observe.Event = {
  _tag: "KernelSlice",
  run: "best",
  slice: 0,
  units: 4,
  ms: 1.5,
  budgetMs: 4,
  per: 4,
  overrun: false,
  done: false
}

/** `event`'s span-event attributes, with a count of each time one is read. */
const counted = (event: Observe.Event) => {
  const reads = { n: 0 }
  const attributes: Record<string, unknown> = {}
  for (const [key, value] of Record.toEntries(Observe.toSpanEvent(event).attributes)) {
    Object.defineProperty(attributes, key, {
      enumerable: true,
      get: () => {
        reads.n++
        return value
      }
    })
  }
  return { name: Observe.toSpanEvent(event).name, attributes, reads }
}

/** What a span holds until it ends: a captured span's own field, read without a cast. */
const toldOf = (span: unknown): unknown => (Predicate.hasProperty(span, "told") ? span.told : "not captured")

describe("span events", () => {
  it.effect("an `ed.obs.*` event of a case the recorder does not take is not decoded", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const frame = counted(drag)
      yield* Effect.gen(function*() {
        const span = yield* Effect.currentSpan
        span.event(frame.name, 0n, frame.attributes)
        span.event("ed.obs.Nope", 0n, frame.attributes)
        span.event("ed.obs.toString", 0n, frame.attributes)
      }).pipe(Effect.withSpan("drag"))
      expect(frame.reads.n).toBe(0)
      expect(capture.recorder.size).toBe(0)
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", mask: Observe.WIDE }))))

  it.effect("one of a case it takes is decoded and kept under its span", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const frame = counted(drag)
      const span = yield* Effect.currentSpan.pipe(
        Effect.tap((span) => Effect.sync(() => span.event(frame.name, 0n, frame.attributes))),
        Effect.withSpan("drag")
      )
      expect(frame.reads.n).toBeGreaterThan(0)
      expect(Array.map(capture.recorder.snapshot(), (e) => [e.event, e.span])).toEqual([[drag, span.spanId]])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", mask: Observe.INTERACTIVE }))))
})

describe("spans", () => {
  it.effect("a span not sampled is not kept", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      yield* Effect.void.pipe(Effect.withSpan("quiet", { sampled: false }))
      yield* Effect.void.pipe(Effect.withSpan("loud"))
      expect(Array.map(capture.spans(), (s) => s.name)).toEqual(["loud"])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 8 }))))

  it.effect("a span that ended takes no more events, and lets go of those it held", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const span = yield* Effect.currentSpan.pipe(
        Effect.tap((span) => Effect.sync(() => span.event("note", 0n, { a: 1 }))),
        Effect.withSpan("work")
      )
      expect(toldOf(span)).toBeUndefined()
      const late = Observe.toSpanEvent(kernel)
      span.event(late.name, 0n, { ...late.attributes })
      span.event("late", 0n, { b: 2 })
      expect(toldOf(span)).toBeUndefined()
      expect(capture.recorder.size).toBe(0)
      expect(capture.spans()[0]?.events).toEqual([{ name: "note", ms: 0, attrs: { a: 1 } }])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 8 }))))

  it.effect("while the recorder is frozen, a span begun after it overwrites none; one open at the freeze is kept", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      // a and b fill the ring at 0; outer begins at 1, the failure freezes the recorder at 2, c begins at 3.
      for (const name of ["a", "b"]) yield* Effect.void.pipe(Effect.withSpan(name))
      yield* TestClock.adjust(1)
      yield* Effect.gen(function*() {
        yield* TestClock.adjust(1)
        yield* Observe.emit({ _tag: "Failure", severity: "Error", tag: "Boom", message: "boom", defect: false })
        expect(capture.recorder.frozen).toBe(true)
        yield* TestClock.adjust(1)
        yield* Effect.void.pipe(Effect.withSpan("c"))
      }).pipe(Effect.withSpan("outer"))
      yield* Effect.void.pipe(Effect.withSpan("d"))
      // outer was open at the freeze: kept over a. c and d began after it: lost.
      expect(Array.map(capture.spans(), (s) => s.name)).toEqual(["b", "outer"])
      expect(capture.spansDropped).toBe(3)
      expect(capture.bundle().dropped).toBe(3)
      capture.recorder.thaw()
      yield* Effect.void.pipe(Effect.withSpan("e"))
      expect(Array.map(capture.spans(), (s) => s.name)).toEqual(["outer", "e"])
      expect(capture.spansDropped).toBe(4)
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 2, freezeOn: ["Failure"] }))))

  it.effect("while the recorder is frozen, a span begun after it is kept into room the ring has", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      yield* Effect.void.pipe(Effect.withSpan("a"))
      yield* Observe.emit({ _tag: "Failure", severity: "Error", tag: "Boom", message: "boom", defect: false })
      yield* TestClock.adjust(1)
      yield* Effect.void.pipe(Effect.withSpan("b"))
      expect(Array.map(capture.spans(), (s) => s.name)).toEqual(["a", "b"])
      expect(capture.spansDropped).toBe(0)
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 4, freezeOn: ["Failure"] }))))

  it.effect("a span's length is never negative; its events keep their times as told", () =>
    Effect.gen(function*() {
      yield* TestClock.adjust(10)
      const span = yield* Effect.currentSpan.pipe(Effect.withSpan("s"))
      // Ended at 5 ms, before its start at 10; an event told at 4 ms.
      const data = Observe.spanDataOf(span, 5_000_000n, [["e", 4_000_000n, { k: 1 }]])
      expect([data.start, data.ms]).toEqual([10, 0])
      expect(data.events).toEqual([{ name: "e", ms: -6, attrs: { k: 1 } }])
    }))
})
