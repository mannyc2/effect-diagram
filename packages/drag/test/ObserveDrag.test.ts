/**
 * A drag observed. It hands `Observe`'s typed events to the sink in effect as it starts, read once, and where a tracer
 * other than Effect's native one is in effect it makes spans of its own too (the session, each pointer batch, each
 * render), each event filed under the span of the turn it was made in. So a flight recorder alone, with no tracer, keeps
 * the drag's events; a capture keeps its spans, their links and its events; and with neither the drag draws the same
 * previews and drops on the same choice. Here a tracer that keeps every span stands beside a recorder for a host's, and
 * no event is put on a span (`ed.obs.<Tag>`). Every number is worked by hand from the slider's stops
 * (`drag/slider.ts`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as Tracer from "effect/Tracer"
import {
  KNOB,
  knobAt,
  pressAt,
  restAt,
  sample,
  sceneAt,
  type Slider,
  slider,
  stampOf,
  stops,
  type Tagged,
  tagged,
  taggedAt
} from "./slider.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isEngineRound = /*#__PURE__*/ eventIs("EngineRound")

/** The drag's events and spans as a host takes them: a recorder that takes every category, a tracer that keeps spans. */
interface Recording {
  readonly spans: ReadonlyArray<Tracer.NativeSpan>
  readonly tracer: Tracer.Tracer
  readonly sink: Observe.FlightRecorder
}

const recording: Effect.Effect<Recording> = Effect.gen(function*() {
  const spans: Array<Tracer.NativeSpan> = []
  const tracer = Tracer.make({
    span(options) {
      const span = new Tracer.NativeSpan(options)
      spans.push(span)
      return span
    }
  })
  return { spans, tracer, sink: yield* Observe.make({ mask: Observe.ALL }) }
})

/** `self` observed by `rec`: its recorder the sink, its tracer the tracer. */
const into = (rec: Recording) => <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  self.pipe(Effect.withTracer(rec.tracer), Observe.withSink(rec.sink))

/** The spans named `name`, in the order they began. */
const named = (rec: Recording, name: string) => Array.filter(rec.spans, (s) => s.name === name)

type EventOf<T extends Observe.Tag> = Extract<Observe.Event, { readonly _tag: T }>

/** The events of one case the entries hold, in order. */
const eventsOf = <T extends Observe.Tag>(entries: ReadonlyArray<Observe.Entry>, tag: T): ReadonlyArray<EventOf<T>> =>
  Array.filter(Array.map(entries, (e) => e.event), (e): e is EventOf<T> => Predicate.isTagged(e, tag))

/** The entries a recording filed under any of `spans`. */
const under = (rec: Recording, spans: ReadonlyArray<Tracer.Span | undefined>): ReadonlyArray<Observe.Entry> => {
  const ids = new Set(Array.map(spans, (s) => s?.spanId))
  return Array.filter(rec.sink.snapshot(), (e) => e.span !== undefined && ids.has(e.span))
}

/** The drag's rounds in a recording, in order. */
const rounds = (rec: Recording) => eventsOf(rec.sink.snapshot(), "EngineRound")

/** The session's wide event, filed under its span: the one there is. */
const wideOf = (rec: Recording): EventOf<"WideEvent"> | undefined => {
  const wide = eventsOf(under(rec, named(rec, "effect-diagram/drag/session")), "WideEvent")
  expect(wide.length).toBe(1)
  return wide[0]
}

/** The cases the drag tells. */
const isDragSaid = /*#__PURE__*/ Predicate.or(Predicate.or(eventIs("DragFrame"), isEngineRound), eventIs("WideEvent"))

/** Every render costs 20 ms of the clock, so the renders' moving average is 20 once one lands. */
const costly = slider({
  spec: () => stops(),
  render: (state: Slider) => Effect.as(Effect.sleep(20), sceneAt(state.value))
})

/** Pressed at 50, the press's renders landed, moved onto the stop at 150 and settled there, then dropped. */
const dragged = Effect.gen(function*() {
  const s = yield* Drag.start(costly, pressAt(50))
  yield* TestClock.adjust(200)
  yield* s.move(sample(140, 1))
  yield* TestClock.adjust(200)
  yield* s.awaitSettled
  const latest = yield* s.latest
  const dropped = yield* s.drop
  return { latest: { ...stampOf(latest), scene: latest.scene }, dropped }
})

describe("Drag traced", () => {
  it.effect("tells each pointer batch as a DragFrame on its span, under the session's", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      const { dropped } = yield* Effect.scoped(dragged).pipe(into(rec))
      expect(dropped).toEqual(Option.some({ value: 150 }))
      const [session, ...more] = named(rec, "effect-diagram/drag/session")
      expect(more).toEqual([])
      expect(session?.status._tag).toBe("Ended")
      expect(session?.attributes.get("drag.part")).toBe(KNOB)
      // The press and the one move: a span each, under the session's.
      const pointers = named(rec, "effect-diagram/drag/pointer")
      expect(Array.map(pointers, (p) => p.attributes.get("drag.seq"))).toEqual([0, 1])
      expect(Array.every(pointers, (p) => Option.getOrUndefined(p.parent) === session)).toBe(true)
      // The press at the knob's centre, (50, 50), nothing matched and no render landed yet. The move to 140: 150's
      // stop 10 px off and the start's 90, past the 8 px of stickiness, a switch; the press's renders landed, 20 ms
      // each. The drop on 150, which `apply` takes; it is the session's, no pointer batch's.
      const id = session?.spanId ?? ""
      expect(eventsOf(under(rec, pointers), "DragFrame")).toEqual([
        { _tag: "DragFrame", session: id, phase: "press", x: 50, y: 50, budgetMs: 100, state: "start" },
        { _tag: "DragFrame", session: id, phase: "move", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "switch" }
      ])
      expect(eventsOf(under(rec, [session]), "DragFrame")).toEqual([
        { _tag: "DragFrame", session: id, phase: "drop", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "applied" }
      ])
      // The switch holds the match by the default feel's stickiness, 8 px, from frame 1.
      const feel = Array.filter(rounds(rec), (r) => r.engine === "drag/feel")
      expect(feel).toEqual([{ _tag: "EngineRound", engine: "drag/feel", phase: "switch", round: 1, value: 8 }])
      // Told to the sink, each under a span of the drag's, and none put on a span as one of its events.
      const own = new Set(Array.map(rec.spans, (s) => s.spanId))
      const entries = Array.filter(rec.sink.snapshot(), (e) => isDragSaid(e.event))
      expect(entries.length).toBeGreaterThan(0)
      expect(Array.every(entries, (e) => e.span !== undefined && own.has(e.span))).toBe(true)
      expect(Array.flatMap(rec.spans, (s) => s.events)).toEqual([])
    }))

  it.effect("makes each render a span under the session, linked to the pointer batch it answers", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      yield* Effect.scoped(dragged).pipe(into(rec))
      const [session] = named(rec, "effect-diagram/drag/session")
      const pointers = named(rec, "effect-diagram/drag/pointer")
      const renders = named(rec, "effect-diagram/drag/render")
      expect(renders.length).toBeGreaterThan(0)
      for (const render of renders) {
        expect(Option.getOrUndefined(render.parent)).toBe(session)
        expect(render.links.length).toBe(1)
        expect(pointers).toContain(render.links[0]?.span)
        expect(render.links[0]?.attributes).toEqual({ "ed.link": "drag.pointer" })
      }
      // Each render began after the batch it answers did, and before the next batch began: the newest when it started.
      for (const render of renders) {
        const cause = render.links[0]?.span
        const i = Array.findFirstIndex(pointers, (p) => p === cause).pipe(Option.getOrElse(() => -1))
        const next = pointers[i + 1]
        expect(render.startTime >= (pointers[i]?.startTime ?? 0n)).toBe(true)
        if (next !== undefined) expect(render.startTime <= next.startTime).toBe(true)
      }
      // The press's renders are its: they ran before the move.
      expect(Array.some(renders, (r) => r.links[0]?.span === pointers[0])).toBe(true)
      // Each landed render's cost moved the mean: 20 ms each, so it stays 20.
      const landed = Array.filter(rounds(rec), (r) => r.engine === "drag/ewma" && r.phase === "landed")
      expect(landed.length).toBeGreaterThan(0)
      expect(Array.every(landed, (r) => r.value === 20)).toBe(true)
    }))

  it.effect("ends the session in one WideEvent of what it counted", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      yield* Effect.scoped(dragged).pipe(into(rec))
      const event = wideOf(rec)
      if (event === undefined) return expect.unreachable()
      const renders = named(rec, "effect-diagram/drag/render")
      const landed = Array.filter(rounds(rec), (r) => r.engine === "drag/ewma" && r.phase === "landed")
      expect(event).toMatchObject<Partial<EventOf<"WideEvent">>>({ unit: "drag/session", ok: true, ms: 400 })
      expect(event.fields).toMatchObject({
        outcome: "dropped",
        frames: 2,
        samples: 2,
        renders: renders.length,
        landed: landed.length,
        rebases: 0,
        reflows: 0,
        drops: 1,
        cancels: 0,
        epoch: 0,
        ewmaMs: 20,
        budgetMs: 100
      })
      // Every render launched is told once: landed, given way, abandoned, discarded or refused.
      const f = event.fields
      const told = Array.reduce(["landed", "preempted", "abandoned", "discarded", "refused"], 0, (n, k) => {
        const v = f[k]
        return n + (typeof v === "number" ? v : 0)
      })
      expect(told).toBe(renders.length)
    }))

  it.effect("tells a rebase and the reflow it eases, and a cancel back to the start", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      // Pressed on the knob at 50, the tag at 200; moved onto 150 and rested till its render faded in; an edit moves
      // the tag to 275, regenerating the drag in epoch 1: the edited render lands at once, and the tag eases there
      // over the reflow's 150 ms, a tick a frame. Then a cancel.
      yield* Effect.scoped(Effect.gen(function*() {
        const pressed: Drag.StartOptions<Tagged> = {
          state: { value: 50, tag: 200 },
          scene: taggedAt({ value: 50, tag: 200 }),
          part: KNOB,
          pointer: Drag.sample(knobAt(50), 0, 0)
        }
        const s = yield* Drag.start(tagged({}), pressed)
        yield* s.move(sample(150, 1))
        yield* s.awaitSettled
        yield* restAt(s, 150, 2)
        const edited: Tagged = { value: 50, tag: 275 }
        yield* s.rebase(edited, taggedAt(edited))
        yield* s.awaitSettled
        yield* TestClock.adjust(200)
        yield* s.cancel
      })).pipe(into(rec))
      const drag = Array.filter(rounds(rec), (r) => r.engine === "drag/rebase" || r.engine === "drag/reflow")
      // Regenerated into epoch 1, the drag holding the three stops; the reflow begun and ended in epoch 1.
      expect(drag).toEqual([
        { _tag: "EngineRound", engine: "drag/rebase", phase: "regenerate", round: 1, value: 3 },
        { _tag: "EngineRound", engine: "drag/reflow", phase: "begin", round: 1, value: 0 },
        { _tag: "EngineRound", engine: "drag/reflow", phase: "end", round: 1, value: 1 }
      ])
      const [session] = named(rec, "effect-diagram/drag/session")
      const cancel = Array.filter(eventsOf(under(rec, [session]), "DragFrame"), (f) => f.phase === "cancel")
      expect(Array.map(cancel, (f) => [f.x, f.y, f.state])).toEqual([[150, 50, "start"]])
      expect(wideOf(rec)?.fields).toMatchObject({
        outcome: "cancelled",
        rebases: 1,
        reflows: 1,
        cancels: 1,
        drops: 0,
        epoch: 1,
        frames: 10
      })
    }))

  it.effect("draws the same previews and drops on the same choice unobserved, and with tracing off", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      const traced = yield* Effect.scoped(dragged).pipe(into(rec))
      expect(rec.spans.length).toBeGreaterThan(0)
      const native = yield* Effect.scoped(dragged)
      expect(native).toEqual(traced)
      // Tracing off, a tracer that keeps spans makes none for the drag; the sink is told all the same, under no span.
      const off = yield* recording
      const quiet = yield* Effect.scoped(dragged).pipe(Effect.withTracerEnabled(false), into(off))
      expect(quiet).toEqual(traced)
      expect(Array.filter(off.spans, (s) => String.startsWith(s.name, "effect-diagram/drag/"))).toEqual([])
      expect(eventsOf(off.sink.snapshot(), "DragFrame").length).toBe(3)
      expect(Array.filter(off.sink.snapshot(), (e) => e.span !== undefined)).toEqual([])
      // Unobserved (`Observe.without`), it says nothing.
      const none = yield* recording
      expect(yield* Effect.scoped(dragged).pipe(Observe.without, into(none))).toEqual(traced)
      expect(none.sink.written).toBe(0)
    }))

  it.effect("makes its spans with a tracer alone, and tells nothing on them", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      yield* Effect.scoped(dragged).pipe(Effect.withTracer(rec.tracer))
      expect(named(rec, "effect-diagram/drag/session").length).toBe(1)
      expect(named(rec, "effect-diagram/drag/pointer").length).toBe(2)
      expect(Array.flatMap(rec.spans, (s) => s.events)).toEqual([])
      expect(rec.sink.written).toBe(0)
    }))
})

describe("Drag recorded by a flight recorder alone, with Effect's native tracer", () => {
  /** The session's frames as they come of `dragged`, whatever the session is called. */
  const FRAMES = [
    { phase: "press", x: 50, y: 50, budgetMs: 100, state: "start" },
    { phase: "move", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "switch" },
    { phase: "drop", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "applied" }
  ]
  const framesOf = (entries: ReadonlyArray<Observe.Entry>) =>
    Array.map(eventsOf(entries, "DragFrame"), ({ _tag, session: _, ...rest }) => rest)

  it.effect("keeps the frames and the session's wide event at its default categories (`FLIGHT`)", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make()
      expect(recorder.mask).toBe(Observe.FLIGHT)
      yield* Effect.scoped(dragged).pipe(Observe.withSink(recorder))
      const entries = recorder.snapshot()
      expect(framesOf(entries)).toEqual(FRAMES)
      // One session, named for its actor's fiber, as the fiber events name one.
      const sessions = Array.dedupe(Array.map(eventsOf(entries, "DragFrame"), (f) => f.session))
      expect(sessions.length).toBe(1)
      expect(sessions[0]).toMatch(/^#\d+$/)
      const wide = Array.filter(eventsOf(entries, "WideEvent"), (w) => w.unit === "drag/session")
      expect(wide.length).toBe(1)
      expect(wide[0]).toMatchObject({
        ok: true,
        ms: 400,
        fields: { outcome: "dropped", frames: 2, samples: 2, drops: 1, ewmaMs: 20 }
      })
      // `FLIGHT` leaves out the engines' rounds (`SOLVER`).
      expect(eventsOf(entries, "EngineRound")).toEqual([])
    }))

  it.effect("keeps the rounds too when it takes SOLVER, the same as a traced drag tells, and only what it takes", () =>
    Effect.gen(function*() {
      const all = yield* Observe.make({ mask: Observe.ALL })
      yield* Effect.scoped(dragged).pipe(Observe.withSink(all))
      const rec = yield* recording
      yield* Effect.scoped(dragged).pipe(into(rec))
      const alone = eventsOf(all.snapshot(), "EngineRound")
      expect(alone).toContainEqual({
        _tag: "EngineRound",
        engine: "drag/feel",
        phase: "switch",
        round: 1,
        value: 8
      })
      expect(alone).toEqual(rounds(rec))
      expect(framesOf(all.snapshot())).toEqual(framesOf(rec.sink.snapshot()))
      for (const [mask, tag] of [[Observe.INTERACTIVE, "DragFrame"], [Observe.SOLVER, "EngineRound"]] as const) {
        const one = yield* Observe.make({ mask })
        yield* Effect.scoped(dragged).pipe(Observe.withSink(one))
        expect(Array.dedupe(Array.map(one.snapshot(), (e) => e.event._tag))).toEqual([tag])
      }
    }))

  it.effect("files its events under the span the drag was started in", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make()
      const id = yield* Effect.useSpan("page", (span) =>
        Effect.scoped(dragged).pipe(
          Observe.withSink(recorder),
          Effect.withParentSpan(span),
          Effect.as(span.spanId)
        ))
      const entries = Array.filter(recorder.snapshot(), (e) => isDragSaid(e.event))
      expect(entries.length).toBeGreaterThan(0)
      expect(Array.dedupe(Array.map(entries, (e) => e.span))).toEqual([id])
    }))
})

describe("Drag captured", () => {
  it.effect("keeps the session's, pointers' and renders' spans, their links, and each event once, under its span", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.makeCapture({ service: "drag", run: "run" })
      const inner = yield* Effect.service(Tracer.Tracer)
      yield* Effect.scoped(dragged).pipe(
        Effect.withTracer(capture.tracer(inner)),
        Observe.withSink(capture.recorder)
      )
      const { entries, spans } = capture.bundle()
      const of = (name: string) => Array.filter(spans, (s) => s.name === `effect-diagram/drag/${name}`)
      const [session] = of("session")
      const pointers = of("pointer")
      const renders = of("render")
      expect(of("session").length).toBe(1)
      expect(pointers.length).toBe(2)
      expect(renders.length).toBeGreaterThan(0)
      for (const child of [...pointers, ...renders]) expect(child.parent).toBe(session?.id)
      // Each render linked to the pointer batch it answers.
      const batches = Array.map(pointers, (p) => p.id)
      for (const render of renders) {
        expect(render.links?.length).toBe(1)
        expect(batches).toContain(render.links?.[0]?.span)
      }
      // Each event once, as the recorder's and under its span: the batches' frames on the batches, the drop's and the
      // wide event on the session.
      const at = (tag: Observe.Tag) =>
        Array.map(Array.filter(entries, (e) => Predicate.isTagged(e.event, tag)), (e) => e.span)
      expect(at("DragFrame")).toEqual([...batches, session?.id])
      expect(at("WideEvent")).toEqual([session?.id])
      expect(Array.map(eventsOf(entries, "DragFrame"), (f) => f.session)).toEqual(Array.replicate(session?.id, 3))
      expect(Array.map(eventsOf(entries, "DragFrame"), (f) => f.phase)).toEqual(["press", "move", "drop"])
      expect(eventsOf(entries, "EngineRound").length).toBeGreaterThan(0)
      expect(Array.flatMap([...of("session"), ...pointers, ...renders], (s) => s.events ?? [])).toEqual([])
    }))
})

describe("Drag traced, as it ends", () => {
  it.effect("counts a render still running as the drag ends abandoned: dropped, or aborted by a rebase", () =>
    Effect.gen(function*() {
      // Pressed at 50: the press's render takes 20 ms, so it still runs when the drag ends at once, its epoch over with
      // the drag. Every render launched is still told once.
      const ending = [
        ["dropped", (s: Drag.Session<Slider, Slider>) => Effect.asVoid(s.drop)],
        [
          "aborted",
          (s: Drag.Session<Slider, Slider>) => Effect.asVoid(s.rebase({ value: 50 }, { ...sceneAt(50), marks: [] }))
        ]
      ] as const
      for (const [outcome, end] of ending) {
        const rec = yield* recording
        yield* Effect.scoped(Effect.flatMap(Drag.start(costly, pressAt(50)), end)).pipe(into(rec))
        const wide = wideOf(rec)
        const renders = named(rec, "effect-diagram/drag/render")
        expect(renders.length).toBe(1)
        expect([wide?.ok, wide?.fields]).toMatchObject([true, {
          outcome,
          renders: 1,
          landed: 0,
          preempted: 0,
          abandoned: 1,
          discarded: 0,
          refused: 0
        }])
      }
    }))

  it.effect("ends a drag whose drop's apply throws in a session that died", () =>
    Effect.gen(function*() {
      const rec = yield* recording
      // An `apply` that takes every state till the drop, and throws there.
      const dropping = { now: false }
      const throwing = slider({
        spec: () => stops(),
        render: (state: Slider) => Effect.as(Effect.sleep(20), sceneAt(state.value)),
        apply: (_, action) => {
          if (dropping.now) throw new Error("apply threw")
          return Option.some(action)
        }
      })
      // Moved onto the stop at 150 and settled there (`dragged`), so the drop lands on a choice, which `apply` throws on.
      const dropped = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(throwing, pressAt(50))
        yield* TestClock.adjust(200)
        yield* s.move(sample(140, 1))
        yield* TestClock.adjust(200)
        yield* s.awaitSettled
        dropping.now = true
        return yield* Effect.exit(s.drop)
      })).pipe(into(rec))
      expect(dropped._tag).toBe("Failure")
      const wide = wideOf(rec)
      expect([wide?.ok, wide?.fields["outcome"], wide?.fields["drops"]]).toEqual([false, "died", 1])
    }))

  it.effect("tells a rebase before the renders it launches", () =>
    Effect.gen(function*() {
      // Every span begun and every event told, in the order they happened.
      const happened: Array<Tracer.NativeSpan | string> = []
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options)
          happened.push(span)
          return span
        }
      })
      const sink: Observe.Sink = {
        mask: Observe.SOLVER,
        emit: (event) => {
          if (isEngineRound(event)) happened.push(`EngineRound ${event.engine}`)
        }
      }
      // Pressed at 50, its renders landed; then an edit regenerates the drag into epoch 1, which draws what it shows
      // again: that render is launched in the rebase's own turn.
      yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(costly, pressAt(50))
        yield* TestClock.adjust(200)
        yield* s.rebase({ value: 50 }, sceneAt(50))
        yield* TestClock.adjust(200)
        yield* s.cancel
      })).pipe(Effect.withTracer(tracer), Observe.withSink(sink))
      const rebase = happened.indexOf("EngineRound drag/rebase")
      const renders = Array.flatMap(happened, (h, i) =>
        typeof h !== "string" && h.name === "effect-diagram/drag/render"
          ? [[h.attributes.get("drag.epoch"), i] as const]
          : [])
      expect(rebase).toBeGreaterThan(0)
      expect(
        Array.filter(renders, ([epoch]) => epoch === 1).length
      ).toBeGreaterThan(0)
      // Each render of epoch 1 begun after the rebase that made the epoch, each of epoch 0 before it.
      expect(Array.every(renders, ([epoch, i]) => (epoch === 1 ? i > rebase : i < rebase))).toBe(true)
    }))
})
