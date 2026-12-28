/**
 * Motion observed (`Observe`): a paced frame clock's ticks, a player's frames and plays, and a live line's replans, on
 * the `TestClock` with a flight recorder in effect, each number worked by hand from the clock's schedule; and with no
 * sink in effect, the same frames.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { dot, page, rest } from "./script-actor.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isMotionFrame = /*#__PURE__*/ eventIs("MotionFrame")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

/** A fact that poses an actor. */
const isPosed = /*#__PURE__*/ Data.taggedEnum<Script.Fact>().$is("Posed")

const recorder = Observe.make({ mask: Observe.ALL, capacity: 100_000 })
const decode = Schema.decodeUnknownEffect(Observe.Event)

type MotionFrame = Extract<Observe.Event, { readonly _tag: "MotionFrame" }>
type WideEvent = Extract<Observe.Event, { readonly _tag: "WideEvent" }>

/** The motion frames a recorder kept from `source`, each decoded back through the Schema as a host reads it. */
const framesOf = (r: Observe.FlightRecorder, source: string) =>
  Effect.map(
    Effect.forEach(r.snapshot(), (e) => decode(e.event), { concurrency: 1 }),
    Array.flatMap((event): ReadonlyArray<MotionFrame> => isMotionFrame(event) && event.source === source ? [event] : [])
  )

/** The wide events of `unit` a recorder kept. */
const widesOf = (r: Observe.FlightRecorder, unit: string): ReadonlyArray<WideEvent> =>
  Array.flatMap(r.snapshot(), (e) => (isWideEvent(e.event) && e.event.unit === unit ? [e.event] : []))

/** What a test reads off a motion frame: its numbers, the drift to the µs. */
const readOf = (f: MotionFrame) => ({
  frame: f.frame,
  dt: f.dtMs,
  dropped: f.dropped,
  drift: Number.round(f.driftMs, 3),
  ...(f.interrupted === undefined ? {} : { interrupted: f.interrupted })
})

const box: Scene.Mark = { _tag: "Rect", id: "b", role: "node", x: 0, y: 0, width: 10, height: 10 }
const shown = Motion.show(Scene.overlay(Scene.empty(200, 40), [box]))

describe("FrameClock observed", () => {
  it.effect("tells each tick of a 60 fps clock: its time since the last, and its drift from the frame's own time", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      // Frames at 60 fps are 16.667 ms apart, each due on the whole ms nearest its own time: 0, 17, 33 and 50. Each
      // wakes when due, so it is off its own time by the rounding: +1/3 ms, −1/3 ms, then on it at 50.
      const ticks = yield* Effect.forkChild(
        Stream.runCollect(Stream.take(FrameClock.paced(60).ticks, 4)).pipe(Observe.withSink(r))
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(100)
      expect(yield* Fiber.join(ticks)).toEqual([0, 17, 33, 50])
      const frames = yield* framesOf(r, "frameclock")
      expect(Array.map(frames, readOf)).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 17, dropped: 0, drift: 0.333 },
        { frame: 2, dt: 16, dropped: 0, drift: -0.333 },
        { frame: 3, dt: 17, dropped: 0, drift: 0 }
      ])
      expect(Array.map(frames, (f) => f.budgetMs)).toEqual([1000 / 60, 1000 / 60, 1000 / 60, 1000 / 60])
    }))

  it.effect("counts the frames a slow reader let go by as dropped", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      // 10 fps: frames at 0 and 100; the reader then takes 250 ms, so at 350 the frames of 200 and 300 are past: the
      // next is 400's, two dropped, 300 ms after the last; then 500's.
      const slow = FrameClock.paced(10).ticks.pipe(
        Stream.mapEffect((t) => (t === 100 ? Effect.as(Effect.sleep(250), t) : Effect.succeed(t))),
        Stream.take(4)
      )
      const ticks = yield* Effect.forkChild(Stream.runCollect(slow).pipe(Observe.withSink(r)))
      yield* Effect.yieldNow
      yield* TestClock.adjust(600)
      expect(yield* Fiber.join(ticks)).toEqual([0, 100, 400, 500])
      expect(Array.map(yield* framesOf(r, "frameclock"), readOf)).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 100, dropped: 0, drift: 0 },
        { frame: 4, dt: 300, dropped: 2, drift: 0 },
        { frame: 5, dt: 100, dropped: 0, drift: 0 }
      ])
    }))

  it.effect("tells its ticks on one clock, its start too: a clock whose ms trail its ns adds nothing to the drift", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const test = yield* Clock.Clock
      // As the live clock is: its ms the time cut to the whole ms (`Date.now`), its ns finer, here 0.4 ms on. The
      // ticks are as the first test's, at 0, 17, 33 and 50 by the ms; told by the ns, each 0.4 ms later, and so is the
      // start: each tick's time since the last and its drift are as on a clock with no fraction.
      const ns = () => test.currentTimeNanosUnsafe() + 400_000n
      const fine: Clock.Clock = {
        currentTimeMillisUnsafe: () => test.currentTimeMillisUnsafe(),
        currentTimeMillis: test.currentTimeMillis,
        currentTimeNanosUnsafe: ns,
        currentTimeNanos: Effect.sync(ns),
        monotonicTimeNanosUnsafe: () => test.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: test.monotonicTimeNanos,
        sleep: (duration) => test.sleep(duration)
      }
      const ticks = yield* Effect.forkChild(
        Stream.runCollect(Stream.take(FrameClock.paced(60).ticks, 4)).pipe(
          Observe.withSink(r),
          Effect.provideService(Clock.Clock, fine)
        )
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(100)
      expect(yield* Fiber.join(ticks)).toEqual([0, 17, 33, 50])
      const frames = yield* framesOf(r, "frameclock")
      expect(Array.map(frames, (f) => ({ ...readOf(f), dt: Number.round(f.dtMs, 3) }))).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 17, dropped: 0, drift: 0.333 },
        { frame: 2, dt: 16, dropped: 0, drift: -0.333 },
        { frame: 3, dt: 17, dropped: 0, drift: 0 }
      ])
    }))

  it.effect("tells nothing to a sink that takes no interactive work, and the same ticks with no sink", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.WIDE })
      // Each run's ticks from its own start: the second starts where the first's clock stood.
      const run = (sink: Observe.Sink | undefined) =>
        Effect.gen(function*() {
          const start = yield* Clock.currentTimeMillis
          const fiber = yield* Effect.forkChild(
            Stream.runCollect(Stream.take(FrameClock.paced(30).ticks, 5)).pipe(Observe.withSink(sink))
          )
          yield* Effect.yieldNow
          yield* TestClock.adjust(200)
          return Array.map(yield* Fiber.join(fiber), (t) => t - start)
        })
      const quiet = yield* run(r)
      expect(r.size).toBe(0)
      expect(yield* run(undefined)).toEqual(quiet)
    }))
})

describe("Player observed", () => {
  it.effect("tells each frame it plays and, once settled, the play: its frames, drops, interrupts and time", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const scope = yield* Scope.make()
      // A 300 ms hold at 10 fps from 0: ticks at 0, 100, 200 and 300, the last its end.
      yield* Motion.player(Motion.seq([shown, Motion.hold(300)])).pipe(
        Scope.provide(scope),
        Effect.provide(FrameClock.layerFixed(10)),
        Observe.withSink(r)
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(500)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(yield* framesOf(r, "player"), readOf)).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 100, dropped: 0, drift: 0 },
        { frame: 2, dt: 100, dropped: 0, drift: 0 },
        { frame: 3, dt: 100, dropped: 0, drift: 0 }
      ])
      expect(Array.every(yield* framesOf(r, "player"), (f) => f.budgetMs === 100)).toBe(true)
      // Settled at 300: one play, closing the scope after adds none.
      expect(widesOf(r, "motion/player")).toEqual([{
        _tag: "WideEvent",
        unit: "motion/player",
        ms: 300,
        ok: true,
        fields: {
          outcome: "settled",
          frames: 4,
          dropped: 0,
          interrupts: 0,
          carried: 0,
          budgetMs: 100,
          driftMs: 0,
          timeMs: 300,
          durationMs: 300,
          rate: 1
        }
      }])
    }))

  it.effect("tells an interrupt's frame as interrupted, its velocity carried, and the play as it closes", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const scope = yield* Scope.make()
      // A linear reveal from x −100 over 1000 ms at 10 fps (as M5's carry test): cut into at 500 ms, mid-move, so the
      // mark's velocity is carried into the hold; the scope closes at 600 ms, the play still under way.
      const enter = Motion.reveal("b", {
        duration: 1000,
        preset: { _tag: "Pose", from: { x: -100 }, easing: "linear" }
      })
      const player = yield* Motion.player(Motion.seq([shown, enter])).pipe(
        Scope.provide(scope),
        Effect.provide(FrameClock.layerFixed(10)),
        Observe.withSink(r)
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(500)
      yield* player.interrupt(Motion.hold(1000))
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      // Ticks at 0 to 500 are frames 0 to 5, the cut's frame 6 (0 ms after the tick of 500, off the schedule), the
      // tick of 600 frame 7, 100 ms after the tick before the cut.
      const frames = Array.map(yield* framesOf(r, "player"), readOf)
      expect(frames.length).toBe(8)
      expect(frames[6]).toEqual({ frame: 6, dt: 0, dropped: 0, drift: 0, interrupted: true })
      expect(frames[7]).toEqual({ frame: 7, dt: 100, dropped: 0, drift: 0 })
      const [play] = widesOf(r, "motion/player")
      expect(play?.ms).toBe(600)
      expect(play?.fields).toMatchObject({ outcome: "closed", frames: 8, interrupts: 1, carried: 1, dropped: 0 })
    }))

  it.effect("counts frames a clock skipped as dropped, and drift as what is left over of whole frames", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const scope = yield* Scope.make()
      // A clock at 10 fps whose ticks come at 0, 100, 330 and 400: 230 ms is two frames and 30 ms over (one dropped,
      // drift +30), 70 ms one frame and 30 under (drift back to 0).
      const at = (t: number) => Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.as(Effect.sleep(t - now), t))
      const uneven: FrameClock.FrameClockService = {
        ticks: Stream.mapEffect(Stream.fromIterable([0, 100, 330, 400]), at),
        fps: 10
      }
      yield* Motion.player(Motion.seq([shown, Motion.hold(1000)])).pipe(
        Scope.provide(scope),
        Effect.provideService(FrameClock.FrameClock, uneven),
        Observe.withSink(r)
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(450)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(yield* framesOf(r, "player"), readOf)).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 100, dropped: 0, drift: 0 },
        { frame: 2, dt: 230, dropped: 1, drift: 30 },
        { frame: 3, dt: 70, dropped: 0, drift: 0 }
      ])
      expect(widesOf(r, "motion/player")[0]?.fields).toMatchObject({ outcome: "closed", frames: 4, dropped: 1 })
    }))

  it.effect("times each frame as it is drawn, not as it was due: a tick that wakes late shows in its time and drift", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const scope = yield* Scope.make()
      // A clock at 10 fps whose frames are due at 0, 100, 200 and 300, but whose frame of 200 wakes 30 ms late, at 230,
      // still saying 200 (as a display's frame tells when it was due). Drawn 130 ms after the last: one frame and 30 ms
      // over (drift +30, none dropped); then 70 ms to the next, one frame and 30 under (drift back to 0). The timeline
      // plays to each frame's own time: 200 at the late one.
      const late = ({ due, wake }: { readonly due: number; readonly wake: number }) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.as(Effect.sleep(wake - now), due))
      const frames = [{ due: 0, wake: 0 }, { due: 100, wake: 100 }, { due: 200, wake: 230 }, { due: 300, wake: 300 }]
      const waking: FrameClock.FrameClockService = {
        ticks: Stream.mapEffect(Stream.fromIterable(frames), late),
        fps: 10
      }
      const player = yield* Motion.player(Motion.seq([shown, Motion.hold(1000)])).pipe(
        Scope.provide(scope),
        Effect.provideService(FrameClock.FrameClock, waking),
        Observe.withSink(r)
      )
      yield* Effect.yieldNow
      yield* TestClock.adjust(230)
      const played = yield* SubscriptionRef.get(player.state)
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(yield* framesOf(r, "player"), readOf)).toEqual([
        { frame: 0, dt: 0, dropped: 0, drift: 0 },
        { frame: 1, dt: 100, dropped: 0, drift: 0 },
        { frame: 2, dt: 130, dropped: 0, drift: 30 },
        { frame: 3, dt: 70, dropped: 0, drift: 0 }
      ])
      expect(played.timeMs).toBe(200)
    }))

  it.effect("ends a play as it pauses and begins another as it plays on", () =>
    Effect.gen(function*() {
      const r = yield* recorder
      const scope = yield* Scope.make()
      const player = yield* Motion.player(Motion.seq([shown, Motion.hold(1000)])).pipe(
        Scope.provide(scope),
        Effect.provide(FrameClock.layerFixed(10)),
        Observe.withSink(r)
      )
      yield* Effect.yieldNow
      // Ticks at 0 and 100, paused at 140: a play of 140 ms, two frames. Played on at 200 (the tick of 200 comes
      // first, the player paused), the tick of 300 is the new play's first.
      yield* TestClock.adjust(140)
      yield* player.pause
      yield* TestClock.adjust(60)
      yield* player.play
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(widesOf(r, "motion/player"), (w) => [w.ms, w.fields["outcome"], w.fields["frames"]])).toEqual([
        [140, "paused", 2],
        [100, "closed", 1]
      ])
    }))

  it.effect("draws the same frames with no sink in effect", () =>
    Effect.gen(function*() {
      const run = (sink: Observe.Sink | undefined) =>
        Effect.gen(function*() {
          const scope = yield* Scope.make()
          const enter = Motion.reveal("b", {
            duration: 400,
            preset: { _tag: "Pose", from: { x: -100 }, easing: "linear" }
          })
          const player = yield* Motion.player(Motion.seq([shown, enter])).pipe(
            Scope.provide(scope),
            Effect.provide(FrameClock.layerFixed(20)),
            Observe.withSink(sink)
          )
          const frames: Array<Scene.Scene> = []
          yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
          yield* Effect.yieldNow
          yield* TestClock.adjust(200)
          yield* player.interrupt(Motion.hold(300))
          yield* TestClock.adjust(400)
          yield* Scope.close(scope, Exit.void)
          return frames
        })
      const r = yield* recorder
      const seen = yield* run(r)
      expect(r.size).toBeGreaterThan(0)
      expect(yield* run(undefined)).toEqual(seen)
    }))
})

layer(Page.layerOf(page))("Script.live observed", (it) => {
  it.effect("tells each replan: a fact told in time appended, one taken back mid-move planned again", () =>
    Effect.scoped(Effect.gen(function*() {
      const r = yield* recorder
      const live = yield* Script.live(dot, rest).pipe(Observe.withSink(r))
      // Told at 0: appended to the empty plan as a film plans it, one move, from frame 0.
      const going = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
      yield* TestClock.adjust(100)
      // Taken back at 100 ms, mid-move: what is still to come (nothing now) planned again from the next frame, 7.
      yield* Fiber.interrupt(going)
      yield* TestClock.adjust(100)
      const fields = Array.map(widesOf(r, "motion/replan"), (w) => w.fields)
      expect(fields).toEqual([
        { mode: "append", reason: "told", told: 1, withdrawn: 0, moves: 1, frame: 0, problems: 0 },
        { mode: "again", reason: "withdrawn", told: 0, withdrawn: 1, moves: 0, frame: 7, problems: 0 }
      ])
    })))

  it.effect("tells why it plans again: a new reading of the page before a fact taken back, and that before one told late", () =>
    Effect.scoped(Effect.gen(function*() {
      const r = yield* recorder
      const seen = yield* SubscriptionRef.make(page)
      const changing = Page.Page.of({ now: SubscriptionRef.get(seen), changes: SubscriptionRef.changes(seen) })
      const live = yield* Script.live(dot, rest).pipe(Observe.withSink(r), Effect.provideService(Page.Page, changing))
      const go = (on: string) => Effect.forkChild(live.tell(Script.Arrived.make({ on })))
      // A hop lands 480 ms after it leaves and is over at 660.
      yield* go("headline")
      yield* TestClock.adjust(1000)
      // At rest since 660, told at 1000: too late to leave as a film's would, so planned again from its frame, 60.
      const copy = yield* go("copy")
      yield* TestClock.adjust(200)
      // Frame 72 is drawn at 1200, mid-hop: the fact taken back there with another told, both planned from 73.
      yield* Fiber.interrupt(copy)
      const play = yield* go("play")
      yield* TestClock.adjust(200)
      // Frame 84 is drawn at 1400, mid-hop again: the same once more, and the page has a part more.
      yield* SubscriptionRef.update(seen, (s) => ({
        ...s,
        parts: HashMap.set(s.parts, "new", { box: { x: 0, y: 0, width: 10, height: 10 } })
      }))
      yield* Fiber.interrupt(play)
      yield* go("command")
      yield* TestClock.adjust(1000)
      expect(Array.map(widesOf(r, "motion/replan"), (w) => w.fields)).toEqual([
        { mode: "append", reason: "told", told: 1, withdrawn: 0, moves: 1, frame: 0, problems: 0 },
        { mode: "again", reason: "late", told: 1, withdrawn: 0, moves: 1, frame: 60, problems: 0 },
        { mode: "again", reason: "withdrawn", told: 1, withdrawn: 1, moves: 1, frame: 73, problems: 0 },
        { mode: "again", reason: "reread", told: 1, withdrawn: 1, moves: 1, frame: 85, problems: 0 }
      ])
    })))

  it.effect("tells a replan that dies as one that is not ok: the messages its batch held, and that it died", () =>
    Effect.scoped(Effect.gen(function*() {
      const r = yield* recorder
      // The dot, but its update throws on a pose named `boom`: planning a fact of it dies.
      const brittle: typeof dot = {
        ...dot,
        name: "brittle dot",
        update: (state, fact) =>
          isPosed(fact) && fact.name === "boom" ? Effect.die(new Error("boom")) : dot.update(state, fact)
      }
      const live = yield* Script.live(brittle, rest).pipe(Observe.withSink(r))
      yield* Effect.forkChild(live.tell(Script.Posed.make({ name: "boom" })))
      yield* TestClock.adjust(100)
      // One batch, one fact told and none taken back; no plan was made of it, so none is told as made.
      expect(Array.map(widesOf(r, "motion/replan"), (w) => [w.ok, w.fields])).toEqual([
        [false, { told: 1, withdrawn: 0, outcome: "died" }]
      ])
    })))

  it.effect("draws the same frames with no sink in effect", () =>
    Effect.gen(function*() {
      const run = (sink: Observe.Sink | undefined) =>
        Effect.scoped(Effect.gen(function*() {
          const live = yield* Script.live(dot, rest).pipe(Observe.withSink(sink))
          const seen = yield* Effect.forkChild(Stream.runCollect(Stream.take(live.frames, 40)))
          yield* Effect.yieldNow
          const going = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
          yield* TestClock.adjust(150)
          yield* Fiber.interrupt(going)
          yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "headline" })))
          yield* TestClock.adjust(1000)
          return yield* Fiber.join(seen)
        }))
      const r = yield* recorder
      const seen = yield* run(r)
      expect(widesOf(r, "motion/replan").length).toBeGreaterThan(0)
      expect(yield* run(undefined)).toEqual(seen)
    }))
})
