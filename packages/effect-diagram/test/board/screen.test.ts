/**
 * What the screen shows when an edit lands under a drag that goes on: the drag in hand owns the screen, so the edit
 * shows through the drag's rebase, never as a change the board plays over it. Spec 04 law 14, read as the feel law
 * `rebase` reads it (`feel/laws/carry.ts`): the held part stays within half a px of the pointer, and a mark the edit
 * moves takes no frame's step over a quarter of its move and half a px, and has not arrived (within 1% of its move)
 * 100 ms after the edit.
 *
 * Worked by hand on the board's flowchart (`flow.ts`), its changes played: b carried along the hand path from its
 * middle, 33.5, 100, toward 116.5, 20 in 29 steps, for 14 of them, to 73.57, 61.38 (33.5 + 83 · 14/29, 100 - 80 ·
 * 14/29), the last of which switches the drag to another of its states, whose change the board plays for 120 ms; then
 * a renamed "A much longer name" from another fiber, which touches nothing b's drag lists, so the drag goes on. The test's text sets a word at 7 px a letter in a box 28 px
 * wider, so a's box grows from 35 px wide to 154, and the layered layout puts c, in the next rank, 48 px past the
 * wider of a and b: its box moves from x 99 to 218, a move of 119 px, so no frame's step may pass 30.25 px, and c is
 * not within 1.19 px of 218 in the first 100 ms.
 *
 * - The edit lands with nothing playing (the clock run on 400 ms first), or at once, as the switch plays.
 * - Every frame from the edit on draws b's middle at the pointer, 73.57, 61.38.
 * - c's left edge goes from 99 to 218 by 400 ms, never in a step over 30.25 px, and is not there in the first 100 ms.
 *
 * Shown failing on a board that plays the edit from the screen over the drag, as the board did (b slides home, to 93,
 * 100), and on one that shows the edit's drawing at once (b home in one frame). As the switch played, the board
 * showed none of the reflow until the switch's change ended, and then jumped to it: c stood at 99 for 112 ms and
 * stepped 88.85 px in one frame.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import { statusOf } from "../../../board/src/internal/board/actor.ts"
import type * as Boards from "../../../board/src/internal/board/board.ts"
import * as Commits from "../../../board/src/internal/board/commit.ts"
import { type Commit, drawnScene, type Outcome } from "../../../board/src/internal/board/live.ts"
import { cut, play } from "../../../board/src/internal/board/play.ts"
import { boxOf, carry, handPath, type Made, made, middleOf } from "./flow.ts"

/** A commit's outcome over any model, so its guard narrows one over the model at hand. */
interface OutcomeOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Outcome<this["A"]>
}

/** Whether a commit landed. */
const isLanded = /*#__PURE__*/ Data.taggedEnum<OutcomeOf>().$is("Landed")

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** a renamed: nothing b's drag lists, and a's box grows. */
const RENAMED: Patch.Patch = [{ op: "replace", path: "/nodes/a/label", value: "A much longer name" }]

/** Where the pointer rests, by hand: 14 of the hand path's 29 steps from b's middle. */
const POINTER = { x: 33.5 + (83 * 14) / 29, y: 100 - (80 * 14) / 29 }

/** c's left edge before the edit and after it, by hand. */
const FROM = 99
const TO = 218
/** Law 14's bounds on c's move: a frame's step at most a quarter of it and half a px; arrived within 1% of it. */
const STEP = (TO - FROM) / 4 + 0.5
const NEAR = (TO - FROM) / 100

/** A frame shown from the edit on: when (the clock's ms since the edit, a frame's 16 ms at a time), b's middle, c's x. */
interface Frame {
  readonly t: number
  readonly b: Scene.Point
  readonly c: number
}

/** The clock run `ms` on, a frame at a time, the board settled after each. */
const run = (m: Made, ms: number) =>
  Effect.gen(function*() {
    for (let t = 0; t < ms; t += 16) {
      yield* TestClock.adjust(16)
      yield* m.settle
    }
  })

/**
 * b carried 14 steps, the clock run `wait` ms on, a renamed from another fiber, and every frame shown in the 400 ms
 * after it; whether a change played and c's left edge on screen as the edit landed.
 */
const screen = (wait: number, seams: Boards.Seams) =>
  scoped(Effect.gen(function*() {
    const m = yield* made({ animate: true }, undefined, seams)
    yield* carry(m, Array.take(handPath((yield* m.state).scene), 15))
    yield* run(m, wait)
    const frames = m.live.log?.frames ?? []
    const playing = (yield* statusOf(m.live)).play !== undefined
    const before = boxOf(m.board.viewAdapter.onScreen(), "nodes/c").x
    const out: Array<Frame> = []
    let seen = frames.length
    yield* Effect.forkChild(m.board.edit(RENAMED), { startImmediately: true })
    yield* m.settle
    for (let t = 0; t <= 400; t += 16) {
      for (const scene of Array.drop(frames, seen)) {
        out.push({ t, b: middleOf(boxOf(scene, "nodes/b")), c: boxOf(scene, "nodes/c").x })
      }
      seen = frames.length
      yield* run(m, 16)
    }
    return { playing, before, frames: out, interaction: (yield* m.state).interaction._tag }
  }))

/** What law 14 asks of the screen from the edit on. */
const reading = (wait: number, seams: Boards.Seams = {}) =>
  Effect.map(screen(wait, seams), ({ before, frames, interaction, playing }) => {
    const cs = [before, ...Array.map(frames, (f) => f.c)]
    return {
      interaction,
      playing,
      from: before,
      atPointer: frames.length > 0 &&
        Array.every(frames, (f) => Math.hypot(f.b.x - POINTER.x, f.b.y - POINTER.y) <= 0.5),
      steps: Array.every(Array.drop(cs, 1), (c, i) => Math.abs(c - (cs[i] ?? c)) <= STEP),
      early: Array.every(Array.filter(frames, (f) => f.t <= 100), (f) => Math.abs(f.c - TO) > NEAR),
      there: Math.abs((frames[frames.length - 1]?.c ?? 0) - TO) <= 0.5
    }
  })

/** The answers, by hand, for an edit that lands with nothing playing (`playing` false) or as the switch plays. */
const owned = (playing: boolean) => ({
  interaction: "Dragging",
  playing,
  from: FROM,
  atPointer: true,
  steps: true,
  early: true,
  there: true
})

/** Broken: a change that lands plays from the screen whatever is in hand, as the board did. */
const filmOver: Commit = (live, p) =>
  Effect.tap(
    Commits.commit(live, p),
    (o) => (isLanded(o) ? play(live, drawnScene(live)) : Effect.void)
  )
/** Broken: a change that lands shows its drawing at once whatever is in hand. */
const cutOver: Commit = (live, p) =>
  Effect.tap(
    Commits.commit(live, p),
    (o) => (isLanded(o) ? Effect.flatMap(drawnScene(live), (s) => cut(live, s)) : Effect.void)
  )

describe("an edit that lands under a drag shows through the drag's rebase", () => {
  it.effect("a renamed while b is carried: b stays at the pointer, and c reflows over 100 ms or more", () =>
    Effect.gen(function*() {
      expect(yield* reading(400)).toEqual(owned(false))
      for (const commit of [filmOver, cutOver]) expect(yield* reading(400, { commit })).not.toEqual(owned(false))
    }))

  it.effect("a renamed as b's drag switches: the reflow shows through the switch's change, never all at once", () =>
    Effect.gen(function*() {
      expect(yield* reading(0)).toEqual(owned(true))
      for (const commit of [filmOver, cutOver]) expect(yield* reading(0, { commit })).not.toEqual(owned(true))
    }))
})
