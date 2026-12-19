/**
 * A law run tells of every model it checks (`law/model`, `Observe.WIDE`): one wide event a check, with the law, the
 * type, the seed, which check it was (`run`), the draws it made, whether it held (and why not), and its time by the
 * fiber's clock, filed under the check's own span. Each is checked against the spans the run made, read by a tracer
 * of the test's: the checks are the `effect-diagram/law/model` spans, a check's draws the `effect-diagram/draw` spans
 * under it. With no sink, a law's result and its spans are what they were.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Observe from "effect-diagram/Observe"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Tracer from "effect/Tracer"
import { drawing, Model, options, Toy } from "./toy.ts"

/** The library's events this file tells apart. */
const isWideEvent = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("WideEvent")

const MODEL = "effect-diagram/law/model"
const DRAW = "effect-diagram/draw"

/** `effect` run under a tracer of the test's, which keeps every span it makes (the native tracer's own). */
const traced = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    const spans: Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (o) => {
        const span = Tracer.nativeTracer.span(o)
        spans.push(span)
        return span
      }
    })
    return Effect.map(Effect.withTracer(effect, tracer), (value) => ({ value, spans }))
  })

/** `effect` with a flight recorder that takes `mask` (every category) in effect: its value, and what it kept. */
const recorded = <A, E, R>(effect: Effect.Effect<A, E, R>, mask: number = Observe.ALL) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask, capacity: 100_000 })
    const value = yield* Observe.withSink(effect, recorder)
    return { value, entries: recorder.snapshot() }
  })

/** The wide events of a law's checks, in the order told. */
const checks = (entries: ReadonlyArray<Observe.Entry>) =>
  Array.flatMap(
    Observe.select(entries, "WideEvent", { unit: "law/model" }),
    (entry) => isWideEvent(entry.event) ? [{ entry, event: entry.event }] : []
  )

/** A check's draws, as the test's tracer saw them: the draw spans annotated with its `run`. */
const drawsOf = (spans: ReadonlyArray<Tracer.Span>, run: unknown) =>
  Array.filter(spans, (s) => s.name === DRAW && s.attributes.get("run") === run).length

/** A drawing that throws on a model of more than four nodes (as `laws/replay.test.ts`'s). */
const Crowded = Diagram.make(Model, {
  ...options,
  name: "toy-crowded",
  drawing: (model, context) => {
    if (model.nodes.length > 4) throw new Error(`${model.nodes.length} nodes`)
    return drawing(model, context)
  }
})

describe("a law tells of each model it checks", () => {
  it.effect("nearStill: one law/model event a check, its run, its draws and its span the spans say", () =>
    Effect.gen(function*() {
      const { entries, value: { spans, value: result } } = yield* recorded(
        traced(Testing.nearStill(Toy, { runs: 3, seed: 5 }))
      )
      expect(result).toEqual({ law: "nearStill", ok: true })
      const told = checks(entries)
      const models = Array.filter(spans, (s) => s.name === MODEL)
      // The guide example, then the three drawn: four checks, each told once, in order.
      expect(models.length).toBe(4)
      expect(Array.map(told, ({ event }) => event.fields["run"])).toEqual([0, 1, 2, 3])
      expect(Observe.assertTrace(entries, [{ tag: "WideEvent", where: { unit: "law/model" }, exactly: 4 }])).toEqual([])
      for (const { entry, event } of told) {
        const run = event.fields["run"]
        const span = Array.findFirst(models, (s) => s.attributes.get("run") === run)
        expect(span._tag).toBe("Some")
        if (Option.isSome(span)) expect([entry.trace, entry.span]).toEqual([span.value.traceId, span.value.spanId])
        // Each width (none, 390, 1440) drawn, then drawn again from its own scene: six draws a model.
        expect(event.fields["draws"]).toBe(drawsOf(spans, run))
        expect(event.fields["draws"]).toBe(6)
        expect(event).toMatchObject({ ok: true, ms: 0, fields: { law: "nearStill", type: Toy.name, seed: 5 } })
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a law that breaks tells each check that broke it, why, and the shrinking's checks too", () =>
    Effect.gen(function*() {
      const { entries, value: result } = yield* recorded(Testing.drawTotal(Crowded, { runs: 20, seed: 1 }))
      expect(result.ok).toBe(false)
      const told = checks(entries)
      const broke = Array.filter(told, ({ event }) => !event.ok)
      expect(broke.length).toBeGreaterThan(0)
      // The law's message is the last broken check's: the smallest model that still breaks it.
      expect(Array.last(broke).pipe(Option.map((last) => last.event.fields["message"]), Option.getOrUndefined))
        .toBe(result.message)
      expect(Array.every(told, ({ event }) => event.fields["type"] === "toy-crowded")).toBe(true)
      expect(Array.map(told, ({ event }) => event.fields["run"])).toEqual(Array.range(0, told.length - 1))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("counts a check's draws with Effect's native tracer left in effect, as a drag reads it to trace", () =>
    Effect.gen(function*() {
      // Each draw prepares its text measure, inside the check: whether the tracer there is still the native one, which
      // a drag takes for no host that keeps spans (and traces nothing).
      const text = yield* Text.TextMetrics
      const native: Array<boolean> = []
      const spying = Text.TextMetrics.of({
        prepare: (fonts) =>
          Effect.withFiber((fiber) => {
            native.push(fiber.getRef(Tracer.Tracer) === Tracer.nativeTracer)
            return text.prepare(fonts)
          })
      })
      const { entries, value: result } = yield* recorded(
        Effect.provideService(Testing.nearStill(Toy, { runs: 3, seed: 5 }), Text.TextMetrics, spying)
      )
      expect(result).toEqual({ law: "nearStill", ok: true })
      expect(native.length).toBeGreaterThan(0)
      expect(Array.every(native, (n) => n)).toBe(true)
      // Still six draws a check, as the spans count them where a tracer keeps them (above).
      expect(Array.map(checks(entries), ({ event }) => event.fields["draws"])).toEqual([6, 6, 6, 6])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("with the tracer off, a check's event is filed under no span, not the off tracer's noop ids", () =>
    Effect.gen(function*() {
      const { entries } = yield* recorded(Effect.withTracerEnabled(Testing.nearStill(Toy, { runs: 1, seed: 5 }), false))
      const told = checks(entries)
      // The guide example and the one drawn: two checks, each told, none with a trace or a span.
      expect(told.length).toBe(2)
      expect(Array.map(told, ({ entry }) => [entry.trace, entry.span])).toEqual([
        [undefined, undefined],
        [undefined, undefined]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("with no sink, or one that takes no wide events, a law's result and spans are what they were", () =>
    Effect.gen(function*() {
      const law = Testing.nearStill(Toy, { runs: 3, seed: 5 })
      const names = (spans: ReadonlyArray<Tracer.Span>) => Array.map(spans, (s) => s.name)
      const plain = yield* traced(law)
      const told = yield* recorded(traced(law))
      const narrowed = yield* recorded(traced(law), Observe.ALL & ~Observe.WIDE)
      expect(told.value.value).toEqual(plain.value)
      expect(names(told.value.spans)).toEqual(names(plain.spans))
      expect(narrowed.value.value).toEqual(plain.value)
      expect(checks(narrowed.entries)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})
