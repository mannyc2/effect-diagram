/**
 * A drag traced: the drag may not import `Observe` (LAY-02), so it tells what it does as span events named
 * `ed.obs.<Tag>` whose attributes are the event's fields, on spans of its own (the session, each pointer batch, each
 * render), which a host's tracer tap reads back. Here a tracer that keeps every span stands in for the host's: each
 * event decodes as `Observe.Event` reads it, each render's span is linked to the pointer batch it answers, and with
 * Effect's native tracer (or tracing off) the drag draws the same previews and drops on the same choice. Every number
 * is worked by hand from the slider's stops (`drag/slider.ts`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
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
} from "./drag/slider.ts"

/** A tracer that keeps every span it makes, as a host's tap does before it exports them. */
const recording = () => {
  const spans: Array<Tracer.NativeSpan> = []
  const tracer = Tracer.make({
    span(options) {
      const span = new Tracer.NativeSpan(options)
      spans.push(span)
      return span
    }
  })
  return { spans, tracer }
}

/** The spans named `name`, in the order they began. */
const named = (spans: ReadonlyArray<Tracer.NativeSpan>, name: string) => Array.filter(spans, (s) => s.name === name)

/**
 * The `ed.obs.<tag>` events of a span, each turned back into the event it carries as the host's tap does
 * (`Observe.fromSpanEvent`). One that does not decode is kept as `undefined`, which no assertion here expects.
 */
const eventsOf = (span: Tracer.NativeSpan, tag: Observe.Tag): ReadonlyArray<Observe.Event | undefined> =>
  Array.flatMap(
    span.events,
    ([name, , attributes]) =>
      name === `${Observe.SPAN_EVENT_PREFIX}${tag}` ? [Observe.fromSpanEvent(name, attributes)] : []
  )

/** Every `ed.obs.<tag>` event of the spans, in the order the spans began. */
const allOf = (spans: ReadonlyArray<Tracer.NativeSpan>, tag: Observe.Tag) =>
  Array.flatMap(spans, (span) => eventsOf(span, tag))

type DragFrame = Extract<Observe.Event, { readonly _tag: "DragFrame" }>
type EngineRound = Extract<Observe.Event, { readonly _tag: "EngineRound" }>
type WideEvent = Extract<Observe.Event, { readonly _tag: "WideEvent" }>

/** Every event a tag's span events decode to: each must decode, so one that does not fails the test. */
const decoded = <E>(
  events: ReadonlyArray<Observe.Event | undefined>,
  pick: (e: Observe.Event) => E | undefined
): ReadonlyArray<E> =>
  Array.flatMap(events, (e) => {
    const picked = e === undefined ? undefined : pick(e)
    expect(picked).toBeDefined()
    return picked === undefined ? [] : [picked]
  })

const frames = (spans: ReadonlyArray<Tracer.NativeSpan>) =>
  decoded(allOf(spans, "DragFrame"), (e): DragFrame | undefined => (e._tag === "DragFrame" ? e : undefined))
const rounds = (spans: ReadonlyArray<Tracer.NativeSpan>) =>
  decoded(allOf(spans, "EngineRound"), (e): EngineRound | undefined => (e._tag === "EngineRound" ? e : undefined))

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
      const { spans, tracer } = recording()
      const { dropped } = yield* Effect.scoped(dragged).pipe(Effect.withTracer(tracer))
      expect(dropped).toEqual(Option.some({ value: 150 }))
      const [session, ...more] = named(spans, "effect-diagram/drag/session")
      expect(more).toEqual([])
      expect(session?.status._tag).toBe("Ended")
      expect(session?.attributes.get("drag.part")).toBe(KNOB)
      // The press and the one move: a span each, under the session's.
      const pointers = named(spans, "effect-diagram/drag/pointer")
      expect(Array.map(pointers, (p) => p.attributes.get("drag.seq"))).toEqual([0, 1])
      expect(Array.every(pointers, (p) => Option.getOrUndefined(p.parent) === session)).toBe(true)
      // The press at the knob's centre, (50, 50), nothing matched and no render landed yet. The move to 140: 150's
      // stop 10 px off and the start's 90, past the 8 px of stickiness, a switch; the press's renders landed, 20 ms
      // each. The drop on 150, which `apply` takes; it is the session's, no pointer batch's.
      const id = session?.spanId ?? ""
      expect(frames(pointers)).toEqual([
        { _tag: "DragFrame", session: id, phase: "press", x: 50, y: 50, budgetMs: 100, state: "start" },
        { _tag: "DragFrame", session: id, phase: "move", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "switch" }
      ])
      expect(frames(session === undefined ? [] : [session])).toEqual([
        { _tag: "DragFrame", session: id, phase: "drop", x: 140, y: 50, ewmaMs: 20, budgetMs: 100, state: "applied" }
      ])
      // The switch holds the match by the default feel's stickiness, 8 px, from frame 1.
      const feel = Array.filter(rounds(spans), (r) => r.engine === "drag/feel")
      expect(feel).toEqual([{ _tag: "EngineRound", engine: "drag/feel", phase: "switch", round: 1, value: 8 }])
    }))

  it.effect("makes each render a span under the session, linked to the pointer batch it answers", () =>
    Effect.gen(function*() {
      const { spans, tracer } = recording()
      yield* Effect.scoped(dragged).pipe(Effect.withTracer(tracer))
      const [session] = named(spans, "effect-diagram/drag/session")
      const pointers = named(spans, "effect-diagram/drag/pointer")
      const renders = named(spans, "effect-diagram/drag/render")
      expect(renders.length).toBeGreaterThan(0)
      for (const render of renders) {
        expect(Option.getOrUndefined(render.parent)).toBe(session)
        expect(render.links.length).toBe(1)
        expect(pointers).toContain(render.links[0]?.span)
        expect(render.links[0]?.attributes).toEqual({ "drag.link": "pointer" })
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
      const landed = Array.filter(rounds(spans), (r) => r.engine === "drag/ewma" && r.phase === "landed")
      expect(landed.length).toBeGreaterThan(0)
      expect(Array.every(landed, (r) => r.value === 20)).toBe(true)
    }))

  it.effect("ends the session in one WideEvent of what it counted", () =>
    Effect.gen(function*() {
      const { spans, tracer } = recording()
      yield* Effect.scoped(dragged).pipe(Effect.withTracer(tracer))
      const [session] = named(spans, "effect-diagram/drag/session")
      const wide = session === undefined ? [] : eventsOf(session, "WideEvent")
      expect(wide.length).toBe(1)
      const event = wide[0]
      if (event?._tag !== "WideEvent") return expect.unreachable()
      const renders = named(spans, "effect-diagram/drag/render")
      const landed = Array.filter(rounds(spans), (r) => r.engine === "drag/ewma" && r.phase === "landed")
      expect(event).toMatchObject<Partial<WideEvent>>({ unit: "drag/session", ok: true, ms: 400 })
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
      const { spans, tracer } = recording()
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
      })).pipe(Effect.withTracer(tracer))
      const drag = Array.filter(rounds(spans), (r) => r.engine === "drag/rebase" || r.engine === "drag/reflow")
      // Regenerated into epoch 1, the drag holding the three stops; the reflow begun and ended in epoch 1.
      expect(drag).toEqual([
        { _tag: "EngineRound", engine: "drag/rebase", phase: "regenerate", round: 1, value: 3 },
        { _tag: "EngineRound", engine: "drag/reflow", phase: "begin", round: 1, value: 0 },
        { _tag: "EngineRound", engine: "drag/reflow", phase: "end", round: 1, value: 1 }
      ])
      const [session] = named(spans, "effect-diagram/drag/session")
      const cancel = Array.filter(frames(session === undefined ? [] : [session]), (f) => f.phase === "cancel")
      expect(Array.map(cancel, (f) => [f.x, f.y, f.state])).toEqual([[150, 50, "start"]])
      const [wide] = session === undefined ? [] : eventsOf(session, "WideEvent")
      expect(wide?._tag === "WideEvent" ? wide.fields : undefined).toMatchObject({
        outcome: "cancelled",
        rebases: 1,
        reflows: 1,
        cancels: 1,
        drops: 0,
        epoch: 1,
        frames: 10
      })
    }))

  it.effect("draws the same previews and drops on the same choice with the native tracer, and with tracing off", () =>
    Effect.gen(function*() {
      const { spans, tracer } = recording()
      const traced = yield* Effect.scoped(dragged).pipe(Effect.withTracer(tracer))
      expect(spans.length).toBeGreaterThan(0)
      const native = yield* Effect.scoped(dragged)
      expect(native).toEqual(traced)
      // Tracing off, a tracer that keeps spans makes none for the drag: its trace is never made.
      const off = recording()
      const quiet = yield* Effect.scoped(dragged).pipe(Effect.withTracer(off.tracer), Effect.withTracerEnabled(false))
      expect(quiet).toEqual(traced)
      expect(Array.filter(off.spans, (s) => String.startsWith(s.name, "effect-diagram/drag/"))).toEqual([])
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
        const { spans, tracer } = recording()
        yield* Effect.scoped(Effect.flatMap(Drag.start(costly, pressAt(50)), end)).pipe(Effect.withTracer(tracer))
        const [session] = named(spans, "effect-diagram/drag/session")
        const [wide] = session === undefined ? [] : eventsOf(session, "WideEvent")
        const renders = named(spans, "effect-diagram/drag/render")
        expect(renders.length).toBe(1)
        expect(wide?._tag === "WideEvent" ? [wide.ok, wide.fields] : undefined).toMatchObject([true, {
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
      const { spans, tracer } = recording()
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
      })).pipe(Effect.withTracer(tracer))
      expect(dropped._tag).toBe("Failure")
      const [session] = named(spans, "effect-diagram/drag/session")
      const [wide] = session === undefined ? [] : eventsOf(session, "WideEvent")
      expect(wide?._tag === "WideEvent" ? [wide.ok, wide.fields["outcome"], wide.fields["drops"]] : undefined)
        .toEqual([false, "died", 1])
    }))

  it.effect("tells a rebase before the renders it launches", () =>
    Effect.gen(function*() {
      // Every span begun and every event told, in the order they happened.
      const happened: Array<Tracer.NativeSpan | string> = []
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options)
          happened.push(span)
          const told = span.event.bind(span)
          span.event = (name, startTime, attributes) => {
            const engine = attributes?.["engine"]
            happened.push(`${name} ${typeof engine === "string" ? engine : ""}`)
            told(name, startTime, attributes)
          }
          return span
        }
      })
      // Pressed at 50, its renders landed; then an edit regenerates the drag into epoch 1, which draws what it shows
      // again: that render is launched in the rebase's own turn.
      yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(costly, pressAt(50))
        yield* TestClock.adjust(200)
        yield* s.rebase({ value: 50 }, sceneAt(50))
        yield* TestClock.adjust(200)
        yield* s.cancel
      })).pipe(Effect.withTracer(tracer))
      const rebase = happened.indexOf("ed.obs.EngineRound drag/rebase")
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
