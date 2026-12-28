/**
 * `Session.rebase` (spec 04 §3.2, drag-semantics.md 3 and 9): an edit from elsewhere under a drag. On the slider
 * (`slider.ts`) dragged to the stop at 150 and edited to 60: the decision's `Held` is what the drag held when the
 * rebase was taken (before a move sent ahead of it); `Regenerate` (the default) drags the target's spec for the new
 * state, matched at the pointer, in a new epoch; `Rebase { keep }` keeps the choices it names and lets the rest go;
 * `Abort`, or a new scene that no longer draws the held part, ends the drag. That every render after a rebase draws
 * from the new scene is `races.test.ts`'s (the first engine drew from the press's). What a rebase shows (spec 04
 * §3.2, law 14), on the slider with a tag beside the knob that an edit moves: the scene on screen stays till the new
 * epoch's render of what is shown lands, the held part under the pointer; then the marks the edit moved ease there
 * over 150 ms of the drag's time, by the `Clock` where no sample comes (a tick a frame) and by the samples' time
 * where the clock stands still (as m2-feel's laws drive a drag), the held part drawn as the edit has it
 * from the first of them. The reflow holds nothing unsettled: the drag settles once no render runs.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import {
  keyOf,
  KNOB,
  knobAt,
  pressAt,
  restAt,
  sample,
  sceneAt,
  type Slider,
  slider,
  stampOf,
  STOPS,
  stops,
  TAG,
  type Tagged,
  tagged,
  taggedAt
} from "./slider.ts"
import { isRect } from "./tags.ts"

/** The slider between stops about its value: 50, 150 and 250 pressed at 50; 60 and 160 once an edit moves it to 60. */
const target = slider({ spec: (state) => stops(state.value === 60 ? [60, 160] : STOPS) })

/** A drag pressed at 50 and moved onto the stop at 150, every render landed. */
const at150 = Effect.gen(function*() {
  const s = yield* Drag.start(target, pressAt(50))
  yield* s.move(sample(150, 1))
  yield* s.awaitSettled
  return s
})

/** What the drag at 150 holds: 150 shown, and every stop its spec lists, the start's first. */
const HELD: Drag.Held<Slider> = {
  shown: Option.some({ value: 150 }),
  choices: [{ value: 50 }, { value: 150 }, { value: 250 }]
}

describe("Drag session: rebase", () => {
  it.effect("regenerates by default: the new state's spec, matched at the pointer, in a new epoch", () =>
    Effect.gen(function*() {
      const s = yield* at150
      expect(yield* s.rebase({ value: 60 }, sceneAt(60))).toEqual({
        held: HELD,
        decision: { _tag: "Regenerate" },
        epoch: 1
      })
      yield* s.awaitSettled
      // From 60 the stops are 60 and 160: at 150, 160 is 10 px off and the new start's 90.
      const p = yield* s.latest
      expect([stampOf(p), p.scene]).toEqual([
        { pointerSeq: 1, epoch: 1, matchId: "value=160", choice: 160, shown: 160 },
        sceneAt(160)
      ])
      expect(yield* s.drop).toEqual(Option.some({ value: 160 }))
    }))

  it.effect("keeps the choices Rebase names, as decide saw them, and lets the rest go", () =>
    Effect.gen(function*() {
      const s = yield* at150
      const saw: Array<Drag.Held<Slider>> = []
      const rebased = yield* s.rebase({ value: 60 }, sceneAt(60), {
        decide: (held) => {
          saw.push(held)
          return { _tag: "Rebase", keep: [1] }
        }
      })
      expect([saw, rebased]).toEqual([[HELD], { held: HELD, decision: { _tag: "Rebase", keep: [1] }, epoch: 1 }])
      yield* s.awaitSettled
      // 150 is kept (choices[1]) and drawn again from 60.
      const p = yield* s.latest
      expect([stampOf(p), p.scene]).toEqual([
        { pointerSeq: 1, epoch: 1, matchId: "value=150", choice: 150, shown: 150 },
        sceneAt(150)
      ])
      // The stop at 250 was let go: on it, 150 still shows.
      yield* s.move(sample(250, 2))
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 2,
        epoch: 1,
        matchId: "value=150",
        choice: 150,
        shown: 150
      })
      expect(yield* s.drop).toEqual(Option.some({ value: 150 }))
    }))

  it.effect("reads what the drag holds before a move sent ahead of it, then takes the move on the new state", () =>
    Effect.gen(function*() {
      const s = yield* at150
      // Not waited on: the move is still the actor's to take when the rebase arrives, and the rebase goes first.
      yield* s.move(sample(250, 2))
      const rebased = yield* s.rebase({ value: 60 }, sceneAt(60))
      expect(rebased.held).toEqual(HELD)
      yield* s.awaitSettled
      // Then the move, from 60: at 250, 160 is 90 px off and 60's start 190.
      expect(stampOf(yield* s.latest)).toEqual({
        pointerSeq: 2,
        epoch: 1,
        matchId: "value=160",
        choice: 160,
        shown: 160
      })
    }))

  it.effect("ends the drag on Abort: the new scene shown, nothing chosen, nothing to drop", () =>
    Effect.gen(function*() {
      const s = yield* at150
      const rebased = yield* s.rebase({ value: 60 }, sceneAt(60), { decide: () => ({ _tag: "Abort" }) })
      expect([rebased.decision, rebased.epoch]).toEqual([{ _tag: "Abort" }, 0])
      const last = yield* s.latest
      expect([stampOf(last), last.scene]).toEqual([{ pointerSeq: 1, epoch: 0, matchId: "" }, sceneAt(60)])
      expect(Array.map(yield* Stream.runCollect(s.previews), (p) => p === last)).toEqual([true])
      expect(yield* s.drop).toEqual(Option.none())
    }))

  it.effect("aborts where the new scene no longer draws the held part, whatever decide says", () =>
    Effect.gen(function*() {
      const s = yield* at150
      const rebased = yield* s.rebase({ value: 60 }, Scene.empty(300, 100), { decide: () => ({ _tag: "Regenerate" }) })
      expect([rebased.decision, rebased.epoch]).toEqual([{ _tag: "Abort" }, 0])
      expect(yield* s.drop).toEqual(Option.none())
    }))
})

describe("Drag session: what a rebase shows", () => {
  /** The left edges of the knob's box and the tag's on a preview (to a millionth of a px), and whether it settled. */
  const boxes = <A>(p: Drag.Preview<A>) => {
    const left = (part: string) =>
      Option.getOrUndefined(Option.map(
        Array.findFirst(p.scene.marks, (mark) => mark.part === part),
        (mark) => (isRect(mark) ? Number.round(mark.x, 6) : undefined)
      ))
    return { knob: left(KNOB), tag: left(TAG), settled: p.settled }
  }

  /** The tagged slider whose state at 150 drawn from the edit (the tag at 275) waits on `gate`; every other at once. */
  const heldBack = (gate: Deferred.Deferred<void>) =>
    tagged({
      render: (state) =>
        state.value === 150 && state.tag === 275
          ? Effect.as(Deferred.await(gate), taggedAt(state))
          : Effect.succeed(taggedAt(state))
    })

  /** Pressed on the knob at 50, the tag at 200. */
  const pressed: Drag.StartOptions<Tagged> = {
    state: { value: 50, tag: 200 },
    scene: taggedAt({ value: 50, tag: 200 }),
    part: KNOB,
    pointer: Drag.sample(knobAt(50), 0, 0)
  }

  /** The edit: the tag moved to 275. */
  const edited: Tagged = { value: 50, tag: 275 }

  /** Whether `self` ends within `n` turns of the scheduler, the clock never moving. */
  const within = (self: Effect.Effect<void>, n = 200) =>
    Effect.raceFirst(
      Effect.as(self, true),
      Effect.as(Effect.forEach(Array.range(1, n), () => Effect.yieldNow, { concurrency: 1, discard: true }), false)
    )

  it.effect("keeps the scene on screen till the edited state's render lands, then eases the tag over 150 ms", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const s = yield* Drag.start(heldBack(gate), pressed)
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      // The pointer rests on 150 till its render has faded in (fade.test.ts): seq 2 to 9, 144 ms.
      yield* restAt(s, 150, 2)
      // An edit moves the tag from 200 to 275. From it, 150 still shows under the pointer, its render held back: till
      // that lands, the scene on screen stays, the knob's box at 145 and the tag's at 195.
      yield* s.rebase(edited, taggedAt(edited))
      const kept = yield* s.latest
      expect(boxes(kept)).toEqual({ knob: 145, tag: 195, settled: false })
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      // It lands at 0 ms (the TestClock's), no sample since, and the tag eases from 195 to 270 over 150 ms of the
      // clock: 75 px, 8 px a 16 ms tick. The knob stays under the pointer throughout; no render runs, so it is settled.
      const eased = [boxes(yield* s.latest)]
      for (let tick = 1; tick <= 10; tick++) {
        yield* TestClock.adjust(16)
        eased.push(boxes(yield* s.latest))
      }
      expect(eased).toEqual([
        ...Array.map(Array.range(0, 9), (tick) => ({ knob: 145, tag: 195 + 8 * tick, settled: true })),
        { knob: 145, tag: 270, settled: true }
      ])
      expect((yield* s.latest).scene).toEqual(taggedAt({ value: 150, tag: 275 }))
    }))

  it.effect("eases the tag by the samples' time where the clock stands still, settled once no render runs", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const s = yield* Drag.start(heldBack(gate), pressed)
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      // The pointer rests on 150 till its render has faded in (fade.test.ts): seq 2 to 9, 144 ms.
      yield* restAt(s, 150, 2)
      yield* s.rebase(edited, taggedAt(edited))
      yield* Deferred.succeed(gate, undefined)
      // 150's render lands and nothing else runs: the drag settles (drag-semantics 6), the tag still at 195.
      expect(yield* within(s.awaitSettled)).toBe(true)
      const eased = [boxes(yield* s.latest)]
      // The pointer rests on 150, a sample every 16 ms of its own time, the TestClock never moving: the render landed at
      // the rebase's 144 ms, so the tag eases from 195 to 270 by the samples' time, 8 px a sample.
      for (let seq = 10; seq <= 19; seq++) {
        yield* s.move(sample(150, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        eased.push(boxes(yield* s.latest))
      }
      expect(eased).toEqual([
        ...Array.map(Array.range(0, 9), (k) => ({ knob: 145, tag: 195 + 8 * k, settled: true })),
        { knob: 145, tag: 270, settled: true }
      ])
    }))

  it.effect("draws the held part once, as the edit has it, where the edit dashes its edge while the tag eases", () =>
    Effect.gen(function*() {
      // The knob's edge is solid while the tag is at 200, and dashed once the edit moves the tag to 275: marks no blend
      // turns into one another, so it draws both, the lighter as a copy (`knob~1`).
      const edgedAt = (state: Tagged): Scene.Scene => {
        const scene = taggedAt(state)
        const paint = { stroke: "#111111", ...(state.tag === 275 && { dash: [2, 2] }) }
        return { ...scene, marks: Array.map(scene.marks, (mark) => (mark.part === KNOB ? { ...mark, paint } : mark)) }
      }
      const target = tagged({ render: (state) => Effect.succeed(edgedAt(state)) })
      const s = yield* Drag.start(target, { ...pressed, scene: edgedAt(pressed.state) })
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      yield* restAt(s, 150, 2)
      yield* s.rebase(edited, edgedAt(edited))
      yield* s.awaitSettled
      // While the tag eases from 195 to 270, 8 px a tick, the knob is the edit's alone, dashed from the first frame: no
      // copy of the solid one fades out over it.
      const read = (p: Drag.Preview<Tagged>) => ({
        dashes: Array.map(p.scene.marks, (mark) => [mark.id, mark.paint?.dash]),
        tag: boxes(p).tag
      })
      const eased = [read(yield* s.latest)]
      for (let tick = 1; tick <= 9; tick++) {
        yield* TestClock.adjust(16)
        eased.push(read(yield* s.latest))
      }
      expect(eased).toEqual(Array.map(Array.range(0, 9), (tick) => ({
        dashes: [[KNOB, [2, 2]], [TAG, undefined]],
        tag: 195 + 8 * tick
      })))
    }))

  it.effect("fades out a mark the edit takes away, though it is named as a blend names a copy of the held part", () =>
    Effect.gen(function*() {
      // A mark of no part, `knob~1`, is drawn beside the knob till the edit moves the tag to 275.
      const namesake = `${KNOB}~1`
      const besideAt = (state: Tagged): Scene.Scene => {
        const scene = taggedAt(state)
        const mark: Scene.Mark = { _tag: "Rect", id: namesake, role: "node", x: 20, y: 80, width: 10, height: 10 }
        return state.tag === 275 ? scene : { ...scene, marks: [...scene.marks, mark] }
      }
      const target = tagged({ render: (state) => Effect.succeed(besideAt(state)) })
      const s = yield* Drag.start(target, { ...pressed, scene: besideAt(pressed.state) })
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      yield* restAt(s, 150, 2)
      yield* s.rebase(edited, besideAt(edited))
      yield* s.awaitSettled
      // It fades from 1 to 0 over the 150 ms the tag eases, as any mark an edit takes away: 16 / 150 less a tick.
      const drawn = (p: Drag.Preview<Tagged>) =>
        Array.flatMap(
          p.scene.marks,
          (mark) => (mark.id === namesake ? [Number.round(mark.paint?.opacity ?? 1, 6)] : [])
        )
      const faded = [drawn(yield* s.latest)]
      for (let tick = 1; tick <= 10; tick++) {
        yield* TestClock.adjust(16)
        faded.push(drawn(yield* s.latest))
      }
      expect(faded).toEqual([...Array.map(Array.range(0, 9), (tick) => [Number.round(1 - (16 * tick) / 150, 6)]), []])
    }))

  it.effect("keeps a between's blend on screen till its members' fresh renders carry it, never the edit's scene", () =>
    Effect.gen(function*() {
      // The slider between its stops; a render drawn from the edit's scene (the knob at 250) waits on the gate.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => Drag.between(Array.map(STOPS, (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
        render: (state, from) =>
          Effect.as(Equal.equals(from, sceneAt(250)) ? Deferred.await(gate) : Effect.void, sceneAt(state.value))
      })
      const s = yield* Drag.start(target, pressAt(150))
      // Out to 110, resting there till the blend has faded in: 0.4 of 50's knob and 0.6 of 150's, the box's left at 105,
      // its centre on the pointer.
      yield* s.move(sample(110, 1))
      yield* restAt(s, 110, 2)
      const knobs = [boxes(yield* s.latest).knob]
      // An edit moves the knob to 250. The new epoch's members render from it, held back for two samples, then land and
      // fade in by the samples' time, 2/15 a sample. The blend on screen stays till they carry it whole, which draws the
      // knob at 105 again: the edit's scene (the knob at 245) never stands in under them.
      yield* s.rebase({ value: 250 }, sceneAt(250))
      knobs.push(boxes(yield* s.latest).knob)
      for (let seq = 10; seq <= 24; seq++) {
        if (seq === 12) yield* Deferred.succeed(gate, undefined)
        yield* s.move(sample(110, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        knobs.push(boxes(yield* s.latest).knob)
      }
      expect(knobs).toEqual(Array.replicate(105, 17))
      // The blend is the fresh members' now, not a scene kept: 20 px on, at 130, 0.2 of 50's knob and 0.8 of 150's.
      yield* s.move(sample(130, 25))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 25))
      expect(boxes(yield* s.latest).knob).toBe(125)
    }))

  it.effect("lets the scene on screen go once every member's render lands, one with no knob unplaced for good", () =>
    Effect.gen(function*() {
      // A between of 50 and 150, neither guessed, the tag at 200; 150 is drawn with no knob, so its target is never
      // known. Pressed at 50 and held there, the blend is all of 50. The edit moves the tag to 275: once 50's fresh
      // render has landed and faded in, the blend is drawn as it stands, and the tag eases there (its box's left from
      // 195 to 270 over 150 ms). Waited on till 150 had a target, the scene on screen stayed for good, the tag at 195.
      const knobless = (state: Tagged): Scene.Scene => {
        const scene = taggedAt(state)
        return { ...scene, marks: Array.filter(scene.marks, (mark) => mark.part !== KNOB) }
      }
      const target = Drag.target<Tagged>({
        render: (state) => Effect.succeed(state.value === 150 ? knobless(state) : taggedAt(state)),
        specAt: (state) =>
          Drag.between([
            Drag.state<Tagged>({ value: 50, tag: state.tag }),
            Drag.state<Tagged>({ value: 150, tag: state.tag })
          ]),
        keyOf
      })
      const s = yield* Drag.start(target, pressed)
      yield* restAt(s, 50, 1)
      yield* s.rebase(edited, taggedAt(edited))
      yield* restAt(s, 50, 9, 30)
      expect(boxes(yield* s.latest)).toEqual({ knob: 45, tag: 270, settled: true })
    }))
})

describe("Drag session: a rebase waits on every member a between weighs", () => {
  /** The knob's box's left edge on the latest preview, to a millionth of a px. */
  const knobNow = <S, A>(s: Drag.Session<S, A>) =>
    Effect.map(s.latest, (p) =>
      Option.getOrUndefined(Option.map(
        Array.findFirst(p.scene.marks, (mark) => mark.part === KNOB),
        (mark) => (isRect(mark) ? Number.round(mark.x, 6) : undefined)
      )))

  /**
   * The slider pressed on the knob at 50, held there till the press's renders land and fade in, then edited to 150:
   * the knob's box then and at each of the next `n` samples at 50, every render but 150's drawn from the edit's scene
   * held back till the `open`-th of them.
   */
  const rebasedAt50 = (spec: Drag.Spec<Slider>, n: number, open: number) =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => spec,
        render: (state, from) =>
          Effect.as(
            Equal.equals(from, sceneAt(150)) && state.value !== 150 ? Deferred.await(gate) : Effect.void,
            sceneAt(state.value)
          )
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* restAt(s, 50, 1)
      yield* s.rebase({ value: 150 }, sceneAt(150))
      const knobs = [yield* knobNow(s)]
      for (let seq = 9; seq < 9 + n; seq++) {
        if (seq === 9 + open) yield* Deferred.succeed(gate, undefined)
        yield* s.move(sample(50, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        knobs.push(yield* knobNow(s))
      }
      return knobs
    })

  // Spec 04 law 14 keeps the grab under the pointer every frame after a rebase, so the scene on screen stays till the
  // blend can be drawn as it stands, every member it weighs placed (REBASED_BLEND, df3dd098). Pressed at 50, on 50's
  // knob, the blend is all of 50's state, the knob's box at 45 under the pointer. After the edit, 150 is guessed and
  // placed at once; 50 is not till its render lands, held back here for twelve samples, past `admitMs`. Weighed
  // without it, the blend is all of 150, the edit's state: the knob at 145, 100 px from the pointer.

  it.effect("waits on a member of a between nested in another, as on its own members", () =>
    Effect.gen(function*() {
      const nested = Drag.between([
        Drag.between([Drag.state<Slider>({ value: 50 }), Drag.state<Slider>({ value: 150 }, { guess: knobAt(150) })])
      ])
      expect(yield* rebasedAt50(nested, 24, 12)).toEqual(Array.replicate(45, 25))
    }))
})
