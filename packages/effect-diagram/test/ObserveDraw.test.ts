/**
 * The draw pipeline observed (`Observe`): a draw reads the sink in effect once, inside its span, and says what it did
 * through it. One wide event a draw (`WideEvent`, unit "draw") with the type, the room, the marks, the form, the passes
 * and the problems; each fitting rung (`FitRung`), ending in the one chosen, the form drawn; each pass's boxes and the
 * painted scene's (`PassSnapshot`); and whether a rung starts from the last drawing (`CacheOp` of `fit/previous`).
 * Every event is filed under the draw's span. With no sink, the drawing is byte for byte the one drawn observed, and
 * painting is timed alone: a draw yields before its paint span, never inside it.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Fit from "effect-diagram/Fit"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Observe from "effect-diagram/Observe"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { C4Diagram } from "effect-diagram/types/c4"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Packet } from "effect-diagram/types/packet"
import { Pie } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import type * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Scheduler from "effect/Scheduler"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isFitRung = /*#__PURE__*/ eventIs("FitRung")
const isPassSnapshot = /*#__PURE__*/ eventIs("PassSnapshot")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

/** `effect` run with a recorder in effect as the sink, taking `mask`: its value and every entry the recorder kept. */
const recorded = <A, E, R>(effect: Effect.Effect<A, E, R>, mask: number = Observe.ALL) =>
  Effect.gen(function*() {
    const sink = yield* Observe.make({ mask, capacity: 100_000 })
    const value = yield* Observe.withSink(effect, sink)
    return { value, entries: sink.snapshot() }
  })

/** A scene as JSON text: what a byte for byte comparison compares. */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
/** An event as a bundle writes it: a number it holds must be finite. */
const encodeEvent = Schema.encodeEffect(Observe.Event)

type EventOf<T extends Observe.Tag> = Extract<Observe.Event, { readonly _tag: T }>

/** The events of one case the entries hold, in order. */
const eventsOf = <T extends Observe.Tag>(entries: ReadonlyArray<Observe.Entry>, tag: T): ReadonlyArray<EventOf<T>> =>
  Array.filter(Array.map(entries, (e) => e.event), (e): e is EventOf<T> => Predicate.isTagged(e, tag))

/** The draws' wide events (unit "draw") the entries hold: the scene's checks say wide events of their own. */
const drawsOf = (entries: ReadonlyArray<Observe.Entry>) =>
  Array.filter(eventsOf(entries, "WideEvent"), (w) => w.unit === "draw")

/** A type's draw of the model its guide gives, with the options asked for: a draw that fails is a defect here. */
const drawOf = <M, E>(type: Diagram.Diagram<M, E>) => ({
  name: type.name,
  draw: (options?: Diagram.DrawOptions): Effect.Effect<Diagram.Drawn, never, Text.TextMetrics> =>
    Effect.orDie(Diagram.draw(type, type.guide.example, options))
})

/** A graph (flowchart), a chart of its own (packet) and a nested one (c4). */
const types = [drawOf(Flowchart), drawOf(Packet), drawOf(C4Diagram)]

/** Each type, one after another. */
const eachType = <A, E, R>(f: (t: (typeof types)[number]) => Effect.Effect<A, E, R>) =>
  Effect.forEach(types, f, { concurrency: 1, discard: true })

/** The spans a tracer made, by name, kept as they began, and the names of those open now. */
const spanTracer = () => {
  const made: Array<Tracer.Span> = []
  const open = new Set<Tracer.Span>()
  class Watched extends Tracer.NativeSpan {
    override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
      open.delete(this)
      super.end(endTime, exit)
    }
  }
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Watched(options)
      made.push(span)
      open.add(span)
      return span
    }
  })
  const named = (name: string) => Array.filter(made, (s) => s.name === name)
  const openNames = () => Array.map(Array.fromIterable(open), (s) => s.name)
  return { tracer, named, openNames }
}

layer(Testing.TestTextMetrics.layer())("Diagram.draw observed", (it) => {
  it.effect("says one wide event a draw, its fields the drawing's", () =>
    eachType(({ draw, name }) =>
      Effect.gen(function*() {
        const { entries, value: drawn } = yield* recorded(draw())
        const wides = drawsOf(entries)
        expect(wides).toHaveLength(1)
        const [wide] = wides
        expect(wide?.ok).toBe(true)
        expect(wide?.ms).toBeGreaterThanOrEqual(0)
        expect(wide?.fields).toMatchObject({
          type: name,
          marks: drawn.scene.marks.length,
          form: drawn.form,
          problems: drawn.problems.length,
          problemCodes: Array.join(Array.dedupe(Array.map(drawn.problems, (p) => p.code)), ","),
          placedByEffectEngines: 0,
          placedBySolver: 0
        })
        expect(wide?.fields["width"]).toBe(drawn.scene.fit.given)
        expect(wide?.fields["passes"]).toBe(1)
        expect(wide?.fields["units"]).toBeGreaterThanOrEqual(0)
      })
    ))

  it.effect("names the engines a graph's drawing ran, and counts the units its fitting took", () =>
    Effect.gen(function*() {
      const { entries } = yield* recorded(Diagram.draw(Flowchart, Flowchart.guide.example))
      const [wide] = drawsOf(entries)
      const engines = wide?.fields["engines"]
      expect(Predicate.isString(engines) ? String.split(engines, ",") : []).toContain("layered")
      expect(wide?.fields["units"]).toBeGreaterThan(0)
    }))

  it.effect("says each fitting rung, ending in the one chosen: the form drawn", () =>
    eachType(({ draw }) =>
      Effect.gen(function*() {
        for (const width of [undefined, 320]) {
          const { entries, value: drawn } = yield* recorded(draw({ width }))
          const rungs = eventsOf(entries, "FitRung")
          const chosen = Array.filter(rungs, (r) => r.outcome === "chosen")
          expect(chosen).toHaveLength(1)
          expect(rungs.at(-1)?.outcome).toBe("chosen")
          expect(chosen[0]?.form).toBe(drawn.form)
          expect(chosen[0]?.width).toBe(drawn.scene.fit.given)
          expect(chosen[0]?.scale ?? 1).toBe(drawn.scene.fit.scale)
          // Each rung tried is in `fit.tried`, in order: one outcome each (a rung reused says so first).
          const outcomes = Array.filter(rungs, (r) => r.outcome !== "chosen" && r.outcome !== "reused")
          const tried = drawn.scene.fit.tried.length
          expect(tried).toBeGreaterThan(0)
          expect(Array.map(outcomes, (r) => r.rung)).toEqual(tried === 0 ? [] : Array.makeBy(tried, (i) => i))
        }
      })
    ))

  it.effect("passes a narrow flowchart through its forms: each over the room until one fits or scales", () =>
    Effect.gen(function*() {
      const { entries, value: drawn } = yield* recorded(
        Diagram.draw(Flowchart, Flowchart.guide.example, { width: 200 })
      )
      const rungs = eventsOf(entries, "FitRung")
      expect(rungs.length).toBeGreaterThan(2)
      const before = Array.filter(rungs.slice(0, -2), (r) => r.outcome !== "reused")
      expect(Array.every(before, (r) => r.outcome === "over" || r.outcome === "failed")).toBe(true)
      expect(Array.every(rungs, (r) => r.width === 200)).toBe(true)
      // The restatement a rung made is its patch: the chosen rung's is what the drawing records it changed.
      const chosen = rungs.at(-1)
      expect(chosen?.patch ?? []).toEqual(
        Array.map(
          drawn.scene.fit.changes,
          (op) => op.op === "remove" ? { op: op.op, path: op.path } : { op: op.op, path: op.path, value: op.value }
        )
      )
    }))

  it.effect("snapshots each pass's boxes and the painted scene's: one box a mark, by its id and part", () =>
    eachType(({ draw }) =>
      Effect.gen(function*() {
        const { entries, value: drawn } = yield* recorded(draw())
        const snaps = eventsOf(entries, "PassSnapshot")
        const passes = Array.filter(snaps, (s) => s.stage === "draw/pass")
        expect(Array.map(passes, (s) => s.pass)).toEqual([1])
        const painted = Array.filter(snaps, (s) => s.stage === "draw/paint")
        expect(painted).toHaveLength(1)
        const boxes = painted[0]?.boxes ?? []
        expect(boxes).toHaveLength(drawn.scene.marks.length)
        expect(Array.map(boxes, (b) => b.id)).toEqual(Array.map(drawn.scene.marks, (m) => m.id))
        expect(Array.map(boxes, (b) => b.part)).toEqual(Array.map(drawn.scene.marks, (m) => m.part))
        expect(Array.every(boxes, (b) => Array.every([b.x, b.y, b.w, b.h], (n) => Number.isFinite(n)))).toBe(true)
        // The boxes lie within the scene they were painted in.
        const inside = Array.filter(boxes, (b) => b.w > 0 && b.h > 0)
        expect(inside.length).toBeGreaterThan(0)
        expect(Array.every(inside, (b) => b.x + b.w <= drawn.scene.width + 1)).toBe(true)
      })
    ))

  it.effect("says whether each rung laid out starts from the last drawing: a hit for the one that drew it", () =>
    Effect.gen(function*() {
      const model = Flowchart.guide.example
      const first = yield* Diagram.draw(Flowchart, model, { width: 320 })
      const fresh = yield* recorded(Diagram.draw(Flowchart, model, { width: 320 }))
      expect(Array.filter(eventsOf(fresh.entries, "CacheOp"), (c) => c.cache === "fit/previous")).toEqual([])
      const again = yield* recorded(Diagram.draw(Flowchart, model, { width: 320, previous: first.prepared }))
      const ops = Array.filter(eventsOf(again.entries, "CacheOp"), (c) => c.cache === "fit/previous")
      expect(ops.length).toBeGreaterThan(0)
      const hits = Array.filter(ops, (c) => c.op === "hit")
      expect(hits).toHaveLength(1)
      expect(hits[0]?.key).toBe(first.scene.fit.tried.at(-1)?.form)
      expect(again.value.form).toBe(first.form)
    }))

  it.effect("files a draw's own events under its span, and its fitting's under its layout span, when a tracer is in effect", () =>
    Effect.gen(function*() {
      const { named, tracer } = spanTracer()
      const { entries } = yield* recorded(
        Diagram.draw(Flowchart, Flowchart.guide.example, { width: 320 }).pipe(Effect.withTracer(tracer))
      )
      const [draw] = named("effect-diagram/draw")
      expect(draw).toBeDefined()
      expect(entries.length).toBeGreaterThan(0)
      expect(Array.every(entries, (e) => e.trace === draw?.traceId)).toBe(true)
      const own = Array.filter(entries, (e) =>
        isWideEvent(e.event) ||
        (isPassSnapshot(e.event) && String.startsWith(e.event.stage, "draw/")))
      expect(own.length).toBeGreaterThan(2)
      const [layout] = named("effect-diagram/layout")
      const rungs = Array.filter(entries, (e) => isFitRung(e.event))
      expect(rungs.length).toBeGreaterThan(0)
      expect(Array.every(rungs, (e) => e.span === layout?.spanId)).toBe(true)
      expect(Array.every(own, (e) => e.span === draw?.spanId)).toBe(true)
    }))

  it.effect("says nothing a sink does not take, and draws the same with any mask or none", () =>
    eachType(({ draw }) =>
      Effect.gen(function*() {
        const plain = yield* draw({ width: 320 })
        const all = yield* recorded(draw({ width: 320 }))
        const wide = yield* recorded(draw({ width: 320 }), Observe.WIDE)
        const pass = yield* recorded(draw({ width: 320 }), Observe.PASS)
        // oxlint-disable-next-line effect-diagram/no-raw-tag-check -- the library's own table is what this checks
        expect(Array.every(wide.entries, (e) => Observe.CATEGORY_OF[e.event._tag] === Observe.WIDE)).toBe(true)
        expect(drawsOf(wide.entries)).toHaveLength(1)
        expect(Array.some(pass.entries, (e) => isWideEvent(e.event))).toBe(false)
        expect(Array.some(pass.entries, (e) => isFitRung(e.event))).toBe(true)
        // Byte for byte: observing a draw changes nothing it draws.
        const json = yield* encodeJson(plain.scene)
        for (const observed of [all, wide, pass]) {
          expect(yield* encodeJson(observed.value.scene)).toBe(json)
          expect(observed.value.problems).toEqual(plain.problems)
          expect(observed.value.form).toBe(plain.form)
        }
      })
    ))

  it.effect("counts the graphs an engine that waits placed, in its one pass, and draws as it does unobserved", () => {
    const waits = Layout.engine({
      name: "waits",
      honors: [],
      run: (graph, spacing) => Effect.andThen(Effect.yieldNow, Layout.layered.run(graph, spacing))
    })
    const draw = Diagram.draw(Flowchart, Flowchart.guide.example, { layout: { engine: "waits" } })
    return Effect.gen(function*() {
      const plain = yield* draw
      const { entries, value: drawn } = yield* recorded(draw)
      const [wide] = drawsOf(entries)
      expect(wide?.fields).toMatchObject({
        passes: 1,
        placedBySolver: 0,
        marks: drawn.scene.marks.length
      })
      expect(wide?.fields["placedByEffectEngines"]).toBeGreaterThan(0)
      const engines = wide?.fields["engines"]
      expect(Predicate.isString(engines) ? String.split(engines, ",") : []).toContain("waits")
      const passes = Array.filter(eventsOf(entries, "PassSnapshot"), (s) => s.stage === "draw/pass")
      expect(Array.map(passes, (s) => s.pass)).toEqual([1])
      expect(Array.filter(eventsOf(entries, "FitRung"), (r) => r.outcome === "chosen")).toHaveLength(1)
      expect(yield* encodeJson(drawn.scene)).toBe(yield* encodeJson(plain.scene))
    }).pipe(Effect.provide(Layout.register([waits])))
  })

  it.effect("tells the sink each rung responsive's bisection fits, and draws each range as it does unobserved", () =>
    Effect.gen(function*() {
      const ranges = Diagram.responsive(Flowchart, Flowchart.guide.example, { min: 160, max: 900 })
      const plain = yield* ranges
      const { entries, value: drawn } = yield* recorded(ranges)
      expect(Array.map(drawn, (r) => r.from)).toEqual(Array.map(plain, (r) => r.from))
      expect(Array.map(drawn, (r) => r.drawn.form)).toEqual(Array.map(plain, (r) => r.drawn.form))
      expect(yield* encodeJson(Array.map(drawn, (r) => r.drawn.scene))).toBe(
        yield* encodeJson(Array.map(plain, (r) => r.drawn.scene))
      )
      expect(Array.some(eventsOf(entries, "FitRung"), (r) => r.outcome === "chosen")).toBe(true)
    }))

  it.effect("says a draw past its units failed, with why, whether it fails or draws a scene that says so", () =>
    Effect.gen(function*() {
      const tight = { ...Kernel.limits(), maxUnits: 1 }
      const failing = Effect.provideService(Diagram.draw(Flowchart, Flowchart.guide.example), Kernel.Budget, tight)
      const failed = yield* recorded(Effect.flip(failing))
      expect(failed.value).toMatchObject({ _tag: "DrawError", reason: "BudgetExceeded" })
      const total = yield* recorded(
        Effect.provideService(Diagram.drawTotal(Flowchart, Flowchart.guide.example), Kernel.Budget, tight)
      )
      expect(total.value.problems[0]?.code).toBe("too-large")
      for (const { entries } of [failed, total]) {
        expect(drawsOf(entries)).toMatchObject([
          { unit: "draw", ok: false, fields: { type: "flowchart", reason: "BudgetExceeded", passes: 0 } }
        ])
      }
      // Failed, it drew nothing; made a scene, it says what the scene holds: no marks and why.
      expect(drawsOf(failed.entries)[0]?.fields["marks"]).toBeUndefined()
      expect(drawsOf(total.entries)[0]?.fields).toMatchObject({ marks: 0, problems: 1, problemCodes: "too-large" })
    }))
})

layer(Testing.TestTextMetrics.layer())("Diagram.draw observed: what it hands on, and however it ends", (it) => {
  it.effect("runs an engine under the sink in effect, hands it the engines offered, and names each it ran", () => {
    // An engine that keeps what it ran with: the engines the drawing offers it, and the sink in effect.
    const runs: Array<{ readonly offered: boolean; readonly mask: number | undefined }> = []
    const mine: Layout.Engine = {
      name: "mine",
      honors: Layout.layered.honors,
      run: (graph, spacing, options) =>
        Effect.flatMap(Observe.Current, (sink) => {
          const offered = Array.some(options?.engines ?? [], (e) => e.name === "mine")
          runs.push({ offered, mask: sink?.mask })
          return Layout.layered.run(graph, spacing, options)
        })
    }
    const draw = Diagram.draw(Flowchart, Flowchart.guide.example, { width: 320, layout: { engine: "mine" } })
    return Effect.gen(function*() {
      for (const mask of [Observe.WIDE, Observe.FLIGHT, Observe.WIDE | Observe.PASS, Observe.ALL]) {
        runs.length = 0
        const { entries } = yield* recorded(draw, mask)
        expect(runs.length).toBeGreaterThan(0)
        expect(Array.every(runs, (r) => r.offered && r.mask === mask)).toBe(true)
        expect(drawsOf(entries)[0]?.fields["engines"]).toBe("mine")
      }
    }).pipe(Effect.provide(Layout.register([mine])))
  })

  it.effect("says one draw a range of responsive, finished from its bisection's fitting as a draw again would say it", () =>
    Effect.gen(function*() {
      const model = Flowchart.guide.example
      const range = { min: 160, max: 900 }
      // Each range finished from the fitting the bisection did at its first width.
      const fitted = yield* recorded(Diagram.responsive(Flowchart, model, range))
      // Each range drawn again, as `drawTotal` draws it at that width.
      const drawn = yield* recorded(
        Effect.forEach(
          fitted.value,
          ({ from }) => Effect.map(Diagram.drawTotal(Flowchart, model, { width: from }), (drawn) => ({ from, drawn })),
          { concurrency: 1 }
        )
      )
      for (const { entries, value } of [fitted, drawn]) {
        const wides = drawsOf(entries)
        expect(wides).toHaveLength(value.length)
        expect(Array.map(wides, (w) => [w.ok, w.fields["width"], w.fields["form"], w.fields["marks"]])).toEqual(
          Array.map(value, (r) => [true, r.from, r.drawn.form, r.drawn.scene.marks.length])
        )
        const painted = Array.filter(eventsOf(entries, "PassSnapshot"), (s) => s.stage === "draw/paint")
        expect(painted).toHaveLength(value.length)
        expect(unitOf(entries, "scene/legible")).toHaveLength(value.length)
      }
      // Finished or drawn again, a range's draw says the same: its passes, units, engines, marks, form and problems.
      expect(drawsOf(fitted.entries)).toEqual(drawsOf(drawn.entries))
    }))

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

  it.effect("says a draw interrupted in flight: not ok, interrupted, with what it had done", () =>
    Effect.gen(function*() {
      // An engine that waits, and once asked, never answers: the draw is in flight until it is interrupted.
      const asked = yield* Deferred.make<void>()
      const stuck = Layout.engine({
        name: "stuck",
        honors: [],
        run: () => Effect.andThen(Deferred.succeed(asked, undefined), Effect.never)
      })
      const sink = yield* Observe.make({ mask: Observe.ALL, capacity: 100_000 })
      const fiber = yield* Diagram.draw(Flowchart, Flowchart.guide.example, { layout: { engine: "stuck" } }).pipe(
        Observe.withSink(sink),
        Effect.provide(Layout.register([stuck])),
        Effect.forkChild
      )
      yield* Deferred.await(asked)
      yield* Fiber.interrupt(fiber)
      // Its fitting was under way: the graph the engine was placing is counted, the pass is not done.
      const wides = drawsOf(sink.snapshot())
      expect(wides).toMatchObject([
        { unit: "draw", ok: false, fields: { type: "flowchart", reason: "interrupted", passes: 0, placedBySolver: 0 } }
      ])
      expect(wides[0]?.fields["placedByEffectEngines"]).toBeGreaterThan(0)
      expect(wides[0]?.fields["marks"]).toBeUndefined()
    }))
})

/**
 * Two rules the drawings of the visual types (flowchart, sequence, pie) pick marks by: one every part's marks, one
 * the chrome's title. Each sets one field, so each mark it picks has one say from it.
 */
const ruled = Look.merge(Look.standard, {
  rules: [{ when: {}, set: { opacity: 1 } }, { when: { role: "title" }, set: { color: "accent" } }]
})

/** The types whose drawing gives a visual, each with a room it does not fit in its first form. */
const visuals = [
  { ...drawOf(Flowchart), narrow: 200 },
  { ...drawOf(Sequence), narrow: 160 },
  { ...drawOf(Pie), narrow: 160 }
]

/** The wide events of one unit. */
const unitOf = (entries: ReadonlyArray<Observe.Entry>, unit: string) =>
  Array.filter(eventsOf(entries, "WideEvent"), (w) => w.unit === unit)

layer(Testing.TestTextMetrics.layer())("Diagram.draw of a visual type, observed", (it) => {
  it.effect("says the finished drawing's paint and checks once a draw, however many rungs it laid out", () =>
    Effect.forEach(visuals, ({ draw, name, narrow }) =>
      Effect.gen(function*() {
        for (const width of [undefined, narrow]) {
          const { entries, value: drawn } = yield* recorded(draw({ look: ruled, width }))
          // The rungs laid out (one when it fits at once, more when it is narrow): each attempt drew a visual.
          const laid = Array.filter(
            eventsOf(entries, "FitRung"),
            (r) => r.outcome !== "chosen" && r.outcome !== "reused"
          )
          expect(laid.length, `${name} at ${width}`).toBeGreaterThanOrEqual(width === undefined ? 1 : 2)
          expect(drawsOf(entries)).toHaveLength(1)
          expect(unitOf(entries, "scene/legible"), `${name} at ${width}`).toHaveLength(1)
          expect(unitOf(entries, "scene/overlaps")).toHaveLength(1)
          // Each rule's tally once, and each mark's say from each rule on each field once, all of the drawn marks.
          const stats = eventsOf(entries, "MatchStat")
          const rules = Array.map(stats, (s) => s.rule)
          expect(rules).toEqual(Array.dedupe(rules))
          expect(rules).toEqual(expect.arrayContaining(["/rules/0", "/rules/1"]))
          const evals = eventsOf(entries, "RuleEval")
          const says = Array.map(evals, (e) => `${e.rule} ${e.target} ${e.property}`)
          expect(says).toEqual(Array.dedupe(says))
          const ids = new Set(Array.map(drawn.scene.marks, (m) => m.id))
          expect(Array.every(evals, (e) => ids.has(e.target))).toBe(true)
          for (const stat of stats) {
            expect(Array.filter(evals, (e) => e.rule === stat.rule).length).toBe(stat.matched)
            expect(stat.matched + stat.missed).toBe(drawn.scene.marks.length)
          }
          const every = Array.findFirst(stats, (s) => s.rule === "/rules/0")
          expect(Option.match(every, { onNone: () => 0, onSome: (s) => s.matched })).toBeGreaterThan(0)
        }
      }), { concurrency: 1, discard: true }))
})

describe("Diagram.draw: the paint span", () => {
  /**
   * A scheduler that keeps, for each task a fiber hands it (a yield), the spans open then, and never yields a fiber
   * of its own accord: every yield it sees is one the draw asked for.
   */
  const yieldsSeen = (openNames: () => ReadonlyArray<string>) => {
    const seen: Array<ReadonlyArray<string>> = []
    const inner = new Scheduler.MixedScheduler()
    const scheduler: Scheduler.Scheduler = {
      executionMode: inner.executionMode,
      shouldYield: () => false,
      makeDispatcher: () => {
        const dispatcher = inner.makeDispatcher()
        return {
          scheduleTask: (task, priority) => {
            seen.push(openNames())
            dispatcher.scheduleTask(task, priority)
          },
          flush: () => dispatcher.flush()
        }
      }
    }
    return { scheduler, seen }
  }

  /** A clock that moves `step` ns each time it is read: every layout runs past half a slice, and painting yields. */
  const ticking = (step: bigint): Clock.Clock => {
    const at = { ns: 0n }
    const tick = () => (at.ns += step)
    return {
      currentTimeMillisUnsafe: () => Number(tick() / 1_000_000n),
      currentTimeMillis: Effect.sync(() => Number(tick() / 1_000_000n)),
      currentTimeNanosUnsafe: tick,
      currentTimeNanos: Effect.sync(tick),
      monotonicTimeNanosUnsafe: tick,
      monotonicTimeNanos: Effect.sync(tick),
      sleep: () => Effect.void
    }
  }

  it.effect("yields before painting after a long layout, outside the paint span, which times painting alone", () =>
    Effect.gen(function*() {
      const { named, openNames, tracer } = spanTracer()
      const { scheduler, seen } = yieldsSeen(openNames)
      const drawn = yield* Diagram.draw(Flowchart, Flowchart.guide.example).pipe(
        Effect.withTracer(tracer),
        Effect.provideService(Clock.Clock, ticking(5_000_000n)),
        Effect.provideService(Scheduler.Scheduler, scheduler)
      )
      expect(drawn.scene.marks.length).toBeGreaterThan(0)
      expect(named("effect-diagram/paint")).toHaveLength(1)
      // The draw yielded once its layout was done and before it painted: in the draw's span, in no stage's.
      const between = Array.filter(
        seen,
        (open) =>
          open.includes("effect-diagram/draw") && !open.includes("effect-diagram/layout") &&
          !open.includes("effect-diagram/measure")
      )
      expect(between.length).toBeGreaterThan(0)
      expect(Array.some(seen, (open) => open.includes("effect-diagram/paint"))).toBe(false)
    }).pipe(Effect.provide(Testing.fixedText())))
})
