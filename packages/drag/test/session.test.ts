/**
 * A drag session as its host sees it (spec 04 §3.1, drag-semantics.md 1 to 5 and 9), on the slider (`slider.ts`): each
 * preview stamped with the sample it answers, the epoch (up by one at each switch and each state a chain reaches, a
 * chain going back popping to the start it had there) and the shown state's key (a vary's its own, whatever its
 * numbers); the newest move wins over moves the actor has not taken, and a slow reader of the previews sees the newest;
 * a drop or a cancel is taken before any move, a drop landing on the latest move's choice as the target's `apply` checks
 * it and a cancel on the start exactly; and nothing the session forked runs on once it ends or its scope closes. Every
 * expected answer is worked by hand from the stops' places (the default feel: 8 px of stickiness, 2 px of jitter).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { continuous, knobAt, pressAt, restAt, sample, sceneAt, type Slider, slider, stampOf, stops } from "./slider.ts"

/** The fibers a supervised region left alive, past the one asking. */
const leftAlive = (diagnostics: FiberDiagnostics.FiberDiagnostics) =>
  Effect.gen(function*() {
    yield* FiberDiagnostics.settle(diagnostics)
    const self = yield* Effect.fiberId
    return Array.filter(FiberDiagnostics.snapshotUnsafe(diagnostics), (entry) => entry.fiber.id !== self)
  })

describe("Drag session: stamps", () => {
  it.effect("stamps each preview with the sample it answers, the epoch and the shown state's key", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      // The press: nothing matched yet.
      expect(stampOf(yield* s.latest)).toEqual({ pointerSeq: 0, epoch: 0, matchId: "" })
      // At 140 the stop at 150 is 10 px off and the start's 90: 80 px nearer, past the 8 px of stickiness.
      yield* s.move(sample(140, 1))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 1,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
      // At 56 the start's stop is 6 px off and 150's 94: the start shows again, which a drop leaves as it is.
      yield* s.move(sample(56, 2))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({ pointerSeq: 2, epoch: 0, matchId: "" })
    }))

  it.effect("stamps the pointer's velocity, the press its first sample", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      // Pressed at 50 at 0 ms, moved to 150 at 16 ms: the line through the two, 100 px in 16 ms.
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      expect((yield* s.latest).velocity).toEqual({ x: 6.25, y: 0 })
    }))

  it.effect("knows where the start's own state is at the press, guessed or not: its scene is the press's", () =>
    Effect.gen(function*() {
      // The stops at 50 and 250 guessed, the start's own at 150 not; no render ever lands.
      const spec = Drag.closest([
        Drag.state<Slider>({ value: 50 }, { guess: knobAt(50) }),
        Drag.state<Slider>({ value: 150 }),
        Drag.state<Slider>({ value: 250 }, { guess: knobAt(250) })
      ])
      const s = yield* Drag.start(slider({ spec: () => spec, render: () => Effect.never }), pressAt(150))
      // Half a px along the knob: the start's own state is 0.5 px off, 250 99.5 and 50 100.5. The start shows.
      yield* s.move(sample(150.5, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      expect(stampOf(yield* s.latest)).toEqual({ pointerSeq: 1, epoch: 0, matchId: "" })
    }))

  it.effect("holds the start for the stickiness at the first match, guessed or not, as it holds a match it shows", () =>
    Effect.gen(function*() {
      // The start at 50 and a stop at 60, pressed at 50. At 55.5, past the 2 px of tremor, the first match: 60 is
      // 4.5 px off and the start 5.5, 1 px farther, under the 8 px of stickiness: the start holds. At 59 the start is
      // 9 px off and 60 1, 8 px nearer: 60 takes it. Back at 51, 60 is 9 px off and the start 1: the start takes it
      // back, 8 px on.
      const unguessed = Drag.closest([
        Drag.state<Slider>({ value: 50 }),
        Drag.state<Slider>({ value: 60 }, { guess: knobAt(60) })
      ])
      for (const spec of [stops([50, 60]), unguessed]) {
        const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
        const seen: Array<string> = []
        for (const [i, x] of [55.5, 59, 51].entries()) {
          yield* s.move(sample(x, i + 1))
          yield* s.awaitSettled
          seen.push((yield* s.latest).matchId)
        }
        expect(seen).toEqual(["", "value=60", ""])
      }
    }))

  it.effect("goes on to a third state within the stickiness past a change, holding only against going back", () =>
    Effect.gen(function*() {
      // The start at 50, stops at 80 and 100, pressed at 50. At 89.5 the start is 39.5 px off, 80 9.5 and 100 10.5: 80
      // takes it. 4.5 px on, at 94, 80 is 14 px off and 100 6, 8 px nearer: 100 takes it, though the match changed
      // only 4.5 px back, since it does not go back to the start (law 3 holds only a change back).
      const s = yield* Drag.start(slider({ spec: () => stops([50, 80, 100]) }), pressAt(50))
      const seen: Array<string> = []
      for (const [i, x] of [89.5, 94].entries()) {
        yield* s.move(sample(x, i + 1))
        yield* s.awaitSettled
        seen.push((yield* s.latest).matchId)
      }
      expect(seen).toEqual(["value=80", "value=100"])
    }))

  it.effect("holds whenFar's own change back within the stickiness past it, its gaps nearer each other than that", () =>
    Effect.gen(function*() {
      // The stop at 90 near, the start at 50 the background past 46 px from it, back inside 44 (gapOut less gapIn,
      // 2 px, under the 8 px of stickiness). Pressed at 50: at 55, 35 px from 90, the first match is 90. At 43.9,
      // 46.1 px off, whenFar goes far: the start. At 46.5, 43.5 px off, whenFar alone would come back near, to the match
      // it changed from 2.6 px back: law 3 holds the start. At 52, 8.1 px past the change, 90 takes it back.
      const target = slider({
        spec: () =>
          Drag.closest([Drag.state<Slider>({ value: 90 }, { guess: knobAt(90) })]).pipe(
            Drag.whenFar(Drag.state<Slider>({ value: 50 }, { guess: knobAt(50) }), { gapIn: 44, gapOut: 46 })
          )
      })
      const s = yield* Drag.start(target, pressAt(50))
      const seen: Array<string> = []
      for (const [i, x] of [55, 43.9, 46.5, 52].entries()) {
        yield* s.move(sample(x, i + 1))
        yield* s.awaitSettled
        seen.push((yield* s.latest).matchId)
      }
      expect(seen).toEqual(["value=90", "", "", "value=90"])
    }))

  it.effect("holds the start at a closest's first match only while the start shows, not on entering one mid-drag", () =>
    Effect.gen(function*() {
      // The stop at 90 near, and past 48 px from it a closest of the start at 50 and a stop at 36. Pressed at 50: at
      // 55, 35 px from 90, the first match is 90. At 41, 49 px off it, whenFar goes far, to a closest that has picked
      // nothing yet: 36 is 5 px off and the start 9, 4 px farther, under the 8 px of stickiness. The start does not
      // show (90 does), so nothing holds it there: 36 takes it, as the nearer.
      const target = slider({
        spec: () =>
          Drag.closest([Drag.state<Slider>({ value: 90 }, { guess: knobAt(90) })]).pipe(
            Drag.whenFar(stops([50, 36]), { gapIn: 40, gapOut: 48 })
          )
      })
      const s = yield* Drag.start(target, pressAt(50))
      const seen: Array<string> = []
      for (const [i, x] of [55, 41].entries()) {
        yield* s.move(sample(x, i + 1))
        yield* s.awaitSettled
        seen.push((yield* s.latest).matchId)
      }
      expect(seen).toEqual(["value=90", "value=36"])
    }))

  it.effect("ignores a sample older than one it answered", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      yield* s.move(sample(140, 5))
      yield* s.awaitSettled
      // Sample 3 comes late, from where 250 would show: it changes nothing.
      yield* s.move(sample(250, 3))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 5,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
    }))

  it.effect("goes on from a switch's state in a new epoch, the switch's key leading the match's", () =>
    Effect.gen(function*() {
      const spec = Drag.closest<Slider, Slider>([
        Drag.state({ value: 50 }, { guess: knobAt(50) }),
        Drag.switchToStateAndFollow({ value: 150 }, () => stops())
      ])
      const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
      yield* s.awaitSettled
      // On the switch's own knob: shown and drawn, the drag goes on from 150 in a new epoch, still showing it.
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 1,
        epoch: 1,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
      // From there 250 is 0 px off and 150's start 100: it shows, after the switch's key.
      yield* s.move(sample(250, 2))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 2,
        epoch: 1,
        matchId: "value=150>value=250",
        choice: 250,
        shown: 250
      })
    }))

  it.effect("chains on from each state it reaches in a new epoch, and pops back to a start it went through", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => Drag.withChaining(stops()) }), pressAt(50))
      const at = (x: number, seq: number) =>
        Effect.gen(function*() {
          yield* s.move(sample(x, seq))
          yield* s.awaitSettled
          const p = yield* s.latest
          return [p.epoch, p.matchId] as const
        })
      // Each stop reached is the start from then on, each 100 px from the last: 150, then 250 after it; 150 again is
      // the start the drag had there, and 50 the first, from which nothing is chosen.
      expect([yield* at(150, 1), yield* at(250, 2), yield* at(150, 3), yield* at(50, 4)]).toEqual([
        [1, "value=150"],
        [2, "value=150>value=250"],
        [3, "value=150"],
        [4, ""]
      ])
      expect(yield* s.drop).toEqual(Option.none())
    }))

  it.effect("keeps a vary's key while its numbers change", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: (state) => continuous(state) }), pressAt(50))
      const at = (x: number, seq: number) =>
        Effect.gen(function*() {
          yield* s.move(sample(x, seq))
          yield* s.awaitSettled
          const p = yield* s.latest
          return { matchId: p.matchId, continuous: p.continuous, shown: Math.round(Option.getOrThrow(p.shown).value) }
        })
      // The knob is guessed where it is drawn and pressed on its centre, so the value follows the pointer's x: 100,
      // then 120. The key is the vary's own both times, never its numbers.
      const first = yield* at(100, 1)
      const second = yield* at(120, 2)
      expect([first.continuous, first.shown, second.continuous, second.shown]).toEqual([true, 100, true, 120])
      expect(first.matchId).not.toBe("")
      expect(second.matchId).toBe(first.matchId)
    }))

  it.effect("publishes previews whose pointerSeq and epoch never go back, ending on the drop's", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      const seen = yield* Effect.forkChild(Stream.runCollect(s.previews))
      for (const [x, seq] of [[140, 1], [240, 2], [160, 3], [60, 4]] as const) {
        yield* s.move(sample(x, seq))
        yield* s.awaitSettled
      }
      const dropped = yield* s.drop
      const all = yield* Fiber.join(seen)
      const pairs = Array.zip(all, Array.drop(all, 1))
      expect(Array.filter(pairs, ([a, b]) => b.pointerSeq < a.pointerSeq || b.epoch < a.epoch)).toEqual([])
      // At 60 the start's stop shows (10 px off, 150's 90): the drop changes nothing, and the stream ends on that.
      expect(Option.map(Array.last(all), stampOf)).toEqual(Option.some({ pointerSeq: 4, epoch: 0, matchId: "" }))
      expect(dropped).toEqual(Option.none())
    }))
})

describe("Drag session: latest wins", () => {
  it.effect("matches the newest move only: moves the actor has not taken yet are replaced", () =>
    Effect.gen(function*() {
      const matchedAt: Array<number> = []
      const spec = Drag.custom<Slider, Slider>({
        name: "nearer",
        specs: [Drag.state({ value: 50 }, { guess: knobAt(50) }), Drag.state({ value: 150 }, { guess: knobAt(150) })],
        choose: (view) => {
          matchedAt.push(view.pointer.x)
          const [start = Infinity, other = Infinity] = view.distancesPx
          return Option.some(start <= other ? 0 : 1)
        }
      })
      const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
      // Three moves in one go, before the actor's next turn: the first two are replaced unseen.
      yield* s.move(sample(60, 1))
      yield* s.move(sample(70, 2))
      yield* s.move(sample(140, 3))
      yield* s.awaitSettled
      expect(Array.map([60, 70, 140], (x) => Array.contains(matchedAt, x))).toEqual([false, false, true])
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 3,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
    }))

  it.effect("hands a slow reader of the previews the newest, never a backlog", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      const pull = yield* Stream.toPull(s.previews)
      yield* pull
      for (const [x, seq] of [[140, 1], [240, 2], [160, 3]] as const) {
        yield* s.move(sample(x, seq))
        yield* s.awaitSettled
      }
      // Three moves answered while the reader read nothing: its next read is the last preview, alone.
      const next = yield* pull
      expect(Array.map(next, stampOf)).toEqual([{
        pointerSeq: 3,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150
      }])
    }))
})

describe("Drag session: drop and cancel", () => {
  it.effect("drops on the choice of the move sent before it, taking that move first", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      // Not waited on: the move is still the actor's to take when the drop arrives.
      yield* s.move(sample(150, 1))
      expect(yield* s.drop).toEqual(Option.some({ value: 150 }))
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 1,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
    }))

  it.effect("drops on what a drop's map gives, as the target's apply checks it from the start", () =>
    Effect.gen(function*() {
      // The track ends at 300: apply refuses any value past it.
      const apply = (_: Slider, next: Slider) => (next.value > 300 ? Option.none() : Option.some(next))
      const run = (offset: number) =>
        Effect.gen(function*() {
          const spec = stops().pipe(Drag.onDrop((action: Slider) => ({ value: action.value + offset })))
          const s = yield* Drag.start(slider({ spec: () => spec, apply }), pressAt(50))
          yield* s.move(sample(250, 1))
          yield* s.awaitSettled
          return { preview: stampOf(yield* s.latest), dropped: yield* s.drop }
        })
      // 250 shows; a drop lands 40 further on, at 290, which apply takes.
      expect(yield* run(40)).toEqual({
        preview: { pointerSeq: 1, epoch: 0, matchId: "value=250", choice: 290, shown: 250 },
        dropped: Option.some({ value: 290 })
      })
      // 60 further on is 310, past the end: the preview chooses it, the drop refuses it.
      expect(yield* run(60)).toEqual({
        preview: { pointerSeq: 1, epoch: 0, matchId: "value=250", choice: 310, shown: 250 },
        dropped: Option.none()
      })
    }))

  it.effect("cancels to the start exactly, its scene the one pressed on, and ends the drag", () =>
    Effect.gen(function*() {
      const options = pressAt(50)
      const s = yield* Drag.start(slider({ spec: () => stops() }), options)
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      // The pointer rests on 150 till its render has faded in (fade.test.ts).
      yield* restAt(s, 150, 2)
      expect((yield* s.latest).scene).toEqual(sceneAt(150))
      yield* s.cancel
      const last = yield* s.latest
      expect(last.scene).toBe(options.scene)
      expect(stampOf(last)).toEqual({ pointerSeq: 9, epoch: 0, matchId: "" })
      // Over: the previews end on that one, and a drop lands nowhere.
      expect(Array.map(yield* Stream.runCollect(s.previews), (p) => p.scene === options.scene)).toEqual([true])
      expect(yield* s.drop).toEqual(Option.none())
    }))
})

describe("Drag session: its fibers", () => {
  /** The slider whose render of 150 starts, says so, and never ends. */
  const stuck = (started: Deferred.Deferred<void>) =>
    slider({
      spec: () => stops(),
      render: (state) =>
        state.value === 150
          ? Effect.andThen(Deferred.succeed(started, undefined), Effect.never)
          : Effect.succeed(sceneAt(state.value))
    })

  it.effect("leaves no fiber running once its scope closes under a render that never ends", () =>
    Effect.gen(function*() {
      const diagnostics = FiberDiagnostics.makeUnsafe()
      const started = yield* Deferred.make<void>()
      yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(stuck(started), pressAt(50))
        yield* s.move(sample(150, 1))
        yield* Deferred.await(started)
      })).pipe(Effect.withSupervisor(diagnostics))
      expect(yield* leftAlive(diagnostics)).toEqual([])
    }))

  it.effect("leaves no fiber running once it is cancelled, its scope still open", () =>
    Effect.gen(function*() {
      const diagnostics = FiberDiagnostics.makeUnsafe()
      const started = yield* Deferred.make<void>()
      const alive = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(stuck(started), pressAt(50))
        yield* s.move(sample(150, 1))
        yield* Deferred.await(started)
        yield* s.cancel
        return yield* leftAlive(diagnostics)
      })).pipe(Effect.withSupervisor(diagnostics))
      expect(alive).toEqual([])
    }))

  it.effect("the check sees a fiber a region leaves running", () =>
    Effect.gen(function*() {
      const diagnostics = FiberDiagnostics.makeUnsafe()
      const leaked = yield* Effect.forkDetach(Effect.never).pipe(Effect.withSupervisor(diagnostics))
      expect(Array.map(yield* leftAlive(diagnostics), (entry) => entry.fiber.id)).toEqual([leaked.id])
      yield* Fiber.interrupt(leaked)
    }))
})
