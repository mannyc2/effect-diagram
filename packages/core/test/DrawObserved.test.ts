/** What a draw and its fitting tell the sink in effect (`Observe`) and the tracer, each thing once. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Fit from "@effect-diagram/core/Fit"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Tracer from "effect/Tracer"
import { asking, forms, widths } from "./attempts.ts"
import { box, type Loose, sceneOf, still, typed, word } from "./drawables.ts"
import { measure, measured } from "./fixtures.ts"
import { attempt } from "./sheets.ts"

const isSpan = (span: Tracer.AnySpan): span is Tracer.Span => Predicate.isTagged(span, "Span")
const nameOf = (spans: ReadonlyArray<Tracer.Span>, id: string) =>
  Option.getOrUndefined(Array.findFirst(spans, (s) => s.spanId === id))?.name

/** An event as a bundle writes it: a number it holds must be finite. */
const encodeEvent = Schema.encodeEffect(Observe.Event)

type EventOf<T extends Observe.Tag> = Extract<Observe.Event, { readonly _tag: T }>

/** The events of one case the entries hold, in order. */
const eventsOf = <T extends Observe.Tag>(entries: ReadonlyArray<Observe.Entry>, tag: T): ReadonlyArray<EventOf<T>> =>
  Array.filter(Array.map(entries, (e) => e.event), (e): e is EventOf<T> => Predicate.isTagged(e, tag))

describe("Fit.run observed", () => {
  it.effect("says a rung drawn at natural size to no finite width at width 0: an event holds finite numbers", () =>
    Effect.gen(function*() {
      for (const width of [Infinity, Number.NaN]) {
        const sink = yield* Observe.make({ mask: Observe.ALL, capacity: 100 })
        const run = Fit.run(() => Effect.succeed(Scene.empty(width, 20)), [], {}, {}, {})
        yield* Effect.provideService(run, Observe.Current, sink)
        const rungs = eventsOf(sink.snapshot(), "FitRung")
        expect(Array.map(rungs, (r) => [r.outcome, r.width])).toEqual([["fits", 0], ["chosen", 0]])
        for (const rung of rungs) expect(yield* encodeEvent(rung)).toMatchObject({ _tag: "FitRung", width: 0 })
      }
    }))
})

/** A sink that takes all, what an effect gave, and what it told the sink. */
const told = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const sink = yield* Observe.make({ mask: Observe.ALL, capacity: 1000 })
    const exit = yield* Effect.exit(Effect.provideService(self, Observe.Current, sink))
    return { exit, entries: sink.snapshot() }
  })

describe("each attempt of a fitting, told", () => {
  const LR = { op: "add", path: "/layout/direction", value: "LR" }
  const tighter = { op: "add", path: "/layout/spacing", value: { node: 16, rank: 24 } }
  /** What a fitting in 650 px tells of its attempts: 900 and 720 wide, then 500. */
  const rungs = (size: number, authored: Layout.Settings = {}, options: Partial<Fit.Options> = {}, list = forms) =>
    Effect.map(
      told(Fit.run(asking(widths, size).draw, list, {}, authored, { width: 650, ...options })),
      ({ entries }) => eventsOf(entries, "FitRung")
    )

  it.effect("is over its room, by what it would be scaled, until the one kept, which is said again as chosen", () =>
    Effect.gen(function*() {
      const all = { form: "wide", width: 650 }
      expect(yield* rungs(14)).toMatchObject([
        { ...all, rung: 0, outcome: "over", scale: 650 / 900, patch: [LR] },
        { ...all, rung: 1, outcome: "over", scale: 650 / 720, patch: [LR, tighter] },
        { ...all, rung: 1, outcome: "chosen", scale: 650 / 720, patch: [LR, tighter] }
      ])
    }))

  it.effect("fails where its form has no more to try, and fits with no scale said", () =>
    Effect.gen(function*() {
      const got = yield* rungs(12)
      expect(Array.map(got, (r) => [r.rung, r.form, r.outcome, r.scale === undefined])).toEqual([
        [0, "wide", "over", false],
        [1, "wide", "failed", false],
        [2, "tall", "fits", true],
        [2, "tall", "chosen", true]
      ])
    }))

  it.effect("is taken from an earlier one drawn alike, before it is judged", () =>
    Effect.gen(function*() {
      const got = yield* rungs(12, { direction: "LR" }, {}, forms.slice(0, 2))
      expect(Array.map(got, (r) => `${r.rung} ${r.form} ${r.outcome}`)).toEqual([
        "0 wide over",
        "1 wide failed",
        "2 tall reused",
        "2 tall over",
        "3 tall reused",
        "3 tall failed",
        "4 tall fits",
        "4 tall chosen"
      ])
    }))

  it.effect("is told of one passed by for its need, at the width it needs", () =>
    Effect.gen(function*() {
      const context = () => attempt()
      const first = { name: "first", needs: () => ({ width: 1300, smallestText: 12 }) }
      const got = yield* rungs(12, {}, { context }, [first, ...forms.slice(1)])
      expect(got.slice(0, 2)).toMatchObject([
        { rung: 0, form: "first", outcome: "over", scale: 0.5 },
        { rung: 1, form: "first", outcome: "failed", scale: 0.5 }
      ])
    }))

  it.effect("has the width drawn where there is no room, and a part taken out as its path alone", () =>
    Effect.gen(function*() {
      const [first] = yield* rungs(12, { direction: "LR" }, { width: undefined })
      expect(first).toEqual({ _tag: "FitRung", rung: 0, form: "wide", outcome: "fits", width: 900 })
      const short: Fit.Form<unknown> = { name: "short", restate: () => [{ op: "remove", path: "/title" }] }
      const { entries } = yield* told(Fit.run(asking(() => 5).draw, [short], { title: "T" }, {}, { width: 650 }))
      expect(eventsOf(entries, "FitRung")[0]?.patch).toEqual([{ op: "remove", path: "/title" }])
    }))

  it.effect("starts from the last drawing where that is what it drew, and says so by its name", () =>
    Effect.gen(function*() {
      const last = yield* Fit.run(asking(widths, 14).draw, forms, {}, {}, { width: 720 })
      const previous = yield* Visual.prepare(Visual.fromScene(last), { measure })
      const run = (options: Fit.Options) => told(Fit.run(asking(widths, 14).draw, forms, {}, {}, options))
      const cached = (entries: ReadonlyArray<Observe.Entry>) =>
        Array.map(eventsOf(entries, "CacheOp"), (e) => [e.cache, e.op, e.key])
      expect(cached((yield* run({ width: 650, previous })).entries))
        .toEqual([["fit/previous", "miss", "wide"], ["fit/previous", "hit", "wide (tight)"]])
      expect(cached((yield* run({ width: 650 })).entries)).toEqual([])
    }))
})

/** The wide events of a draw a run told, one for each draw. */
const drawsOf = (entries: ReadonlyArray<Observe.Entry>) =>
  Array.filter(eventsOf(entries, "WideEvent"), (w) => w.unit === "draw")

describe("a draw, told once it ends", () => {
  // Two words at one place, and two boxes at none.
  const scene = sceneOf(word("nodes/a"), word("nodes/b"), box("nodes/c", { x: NaN }), box("nodes/d", { y: NaN }))
  const nothing = { engines: "", placedByEffectEngines: 0, placedBySolver: 0 }

  it.effect("is its type, its room, its work, and the marks, form and problems of its drawing", () =>
    Effect.gen(function*() {
      const { entries } = yield* told(Diagram.draw(still(scene), {}, { width: 300 }))
      expect(drawsOf(entries)).toEqual([{
        _tag: "WideEvent",
        unit: "draw",
        ms: expect.any(Number),
        ok: true,
        fields: {
          ...nothing,
          type: "toy",
          width: 300,
          passes: 1,
          // One attempt: a unit a mark given, and one more.
          units: 5,
          marks: 2,
          form: "only",
          problems: 3,
          problemCodes: "omitted,overlap"
        }
      }])
    }).pipe(Effect.provide(measured)))

  it.effect("has no width where the room has no end", () =>
    Effect.gen(function*() {
      const { entries } = yield* told(Diagram.draw(still(scene), {}, { width: Infinity }))
      expect(drawsOf(entries)[0]?.fields).not.toHaveProperty("width")
    }).pipe(Effect.provide(measured)))

  it.effect("counts the graphs an engine of a name of its own placed, and those the solver did, and names each engine", () =>
    Effect.gen(function*() {
      const graph: Layout.Graph = {
        direction: "LR",
        nodes: [{ id: "a", width: 4, height: 4 }],
        edges: [],
        groups: [],
        rules: []
      }
      const placed: Layout.Placed = {
        width: 4,
        height: 4,
        x: Float64Array.of(2),
        y: Float64Array.of(2),
        routes: [],
        groups: Float64Array.of(),
        unmet: []
      }
      const engine = (name: string): Layout.Engine => ({ name, honors: [], run: () => Effect.succeed(placed) })
      /** A type that has each of its engines place one graph, and the first a second. */
      const type = typed<Loose>((_, { engines }) =>
        Effect.gen(function*() {
          for (const by of [...engines, ...engines.slice(0, 1)]) yield* by.run(graph, { node: 1, rank: 2, edge: 3 })
          return { ...Scene.empty(4, 4), engine: engines[0]?.name ?? "" }
        }), { engines: [engine("mine"), engine("grid")] })
      const solver = Solver.Solver.of({
        capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
        solve: () => Effect.succeed(placed)
      })
      const { entries } = yield* told(Effect.provideService(Diagram.draw(type, {}), Solver.Solver, solver))
      expect(drawsOf(entries)[0]?.fields)
        .toMatchObject({ engines: "mine", placedByEffectEngines: 2, placedBySolver: 1 })
      const alone = yield* told(Diagram.draw(type, {}))
      expect(drawsOf(alone.entries)[0]?.fields).toMatchObject({ placedByEffectEngines: 2, placedBySolver: 0 })
    }).pipe(Effect.provide(measured)))

  const unplaced = new Solver.LayoutError({ reason: "Unresolved", node: "a", dimensions: [], owners: [] })
  const past = Kernel.cooperative<null, Scene.Scene>({ init: () => null, step: (_, units) => ({ units }) })
  const failures: ReadonlyArray<readonly [string, Diagram.Drawing<Loose>, string]> = [
    ["the error an engine gave", () => Effect.fail(unplaced), "Unresolved"],
    ["the budget it ran past", () => past, "BudgetExceeded"],
    ["a defect, where it threw", () => Effect.die("no"), "defect"]
  ]
  for (const [name, drawing, reason] of failures) {
    it.effect(`says a draw failed by ${name}: with no drawing, or with the empty one drawTotal gives`, () =>
      Effect.gen(function*() {
        const failed = drawsOf((yield* told(Diagram.draw(typed(drawing), {}, { width: 300 }))).entries)
        expect(failed).toMatchObject([{ ok: false, fields: { reason, passes: 0, width: 300 } }])
        expect(failed[0]?.fields).not.toHaveProperty("marks")
        const total = drawsOf((yield* told(Diagram.drawTotal(typed(drawing), {}, { width: 300 }))).entries)
        expect(total).toMatchObject([{ ok: false, fields: { reason, passes: 0, marks: 0, problems: 1 } }])
      }).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.limits(), maxUnits: 40 }),
        Effect.provide(measured)
      ))
  }

  it.effect("says one was interrupted", () =>
    Effect.gen(function*() {
      const sink = yield* Observe.make({ mask: Observe.ALL, capacity: 100 })
      const draw = Effect.provideService(Diagram.drawTotal(typed(() => Effect.never), {}), Observe.Current, sink)
      yield* Fiber.interrupt(yield* Effect.forkChild(draw, { startImmediately: true }))
      expect(drawsOf(sink.snapshot())).toMatchObject([{ ok: false, fields: { reason: "interrupted" } }])
    }).pipe(Effect.provide(measured)))
})

describe("a drawing's marks, told as fitted and as painted", () => {
  it.effect("are each a box by its id and part, a number SVG does not draw as 0, and a mark left out not painted", () =>
    Effect.gen(function*() {
      const { part: _, ...chrome } = box("frame", { x: 1, y: 2, width: 3, height: 4 })
      const wide = box("nodes/c", { width: 3.5e38 })
      const { entries } = yield* told(Diagram.draw(still(sceneOf(box("nodes/a"), chrome, wide)), {}))
      const boxes = [
        { id: "nodes/a#box", part: "nodes/a", x: 10, y: 40, w: 30, h: 20 },
        { id: "frame#box", x: 1, y: 2, w: 3, h: 4 }
      ]
      const [fitted, painted, ...more] = eventsOf(entries, "PassSnapshot")
      expect([fitted?.stage, fitted?.pass, painted?.stage, painted?.pass, more])
        .toEqual(["draw/pass", 1, "draw/paint", 1, []])
      expect(fitted?.boxes).toEqual([...boxes, { id: "nodes/c#box", part: "nodes/c", x: 10, y: 40, w: 0, h: 20 }])
      expect(painted?.boxes).toEqual(boxes)
    }).pipe(Effect.provide(measured)))
})

describe("the spans of a draw", () => {
  /** The spans an effect made, as they began. */
  const spansOf = <A, E, R>(self: Effect.Effect<A, E, R>) =>
    Effect.gen(function*() {
      const spans: Array<Tracer.Span> = []
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options)
          spans.push(span)
          return span
        }
      })
      yield* Effect.withTracer(self, tracer)
      return spans
    })
  const within = (spans: ReadonlyArray<Tracer.Span>) =>
    Array.map(spans, (s) => {
      const parent = Option.getOrUndefined(Option.filter(s.parent, isSpan))
      return `${s.name} in ${parent === undefined ? "none" : nameOf(spans, parent.spanId)}`
    })

  it.effect("are the draw's, with its type, width and marks, and in it one for measuring, for the layout and for painting", () =>
    Effect.gen(function*() {
      const type = still(sceneOf(box("nodes/a"), box("nodes/b", { x: NaN })))
      const spans = yield* spansOf(Diagram.draw(type, {}, { width: 300 }))
      expect(within(spans)).toEqual([
        "effect-diagram/draw in none",
        "effect-diagram/measure in effect-diagram/draw",
        "effect-diagram/layout in effect-diagram/draw",
        "effect-diagram/paint in effect-diagram/draw"
      ])
      expect(Record.fromEntries(spans[0]?.attributes ?? [])).toEqual({ type: "toy", width: 300, marks: 1 })
      const bare = yield* spansOf(Diagram.draw(type, {}))
      expect(Record.fromEntries(bare[0]?.attributes ?? [])).toEqual({ type: "toy", marks: 1 })
    }).pipe(Effect.provide(measured)))
})
