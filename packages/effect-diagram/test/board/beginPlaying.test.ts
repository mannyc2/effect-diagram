/**
 * A change that still plays as a drag begins (`internal/board/input.ts`'s `begin` and `show`): the drag in hand owns
 * the screen, so the change ends there, as a press ends a stage's film, and the drag's previews show from the move
 * that starts it. The board's drag runs on the drawing the change plays to (its press is hit there and its spec built
 * there), not on the scene on screen as a stage's does, so the screen goes from where the change left it to the
 * drag's first preview by the drag's own change, the held part at the pointer throughout: nothing jumps.
 *
 * Worked by hand on the board's flowchart (`flow.ts`), its changes played: c renamed "A much longer name", which the
 * test's text sets at 7 px a letter in a box 28 px wider, so c's box grows from 35 px wide to 154 where it stands (it
 * is its rank's only node) and nothing else moves; the change plays for 200 ms. 32 ms in, b pressed at its middle,
 * 33.5, 100, and carried a step a frame along the hand path on the new drawing, toward 176, 20 (c's middle, 4 px under
 * its top), in 41 steps of 3.99 px: the first passes the 3 px slop and starts the drag, 48 ms in.
 *
 * - At each frame from the move that starts the drag on, the screen draws b's middle at the pointer, within half a
 *   px (while a change of the drag's own plays, as one does now, a move shows at the next frame).
 * - c's box never grows in a frame by more than a quarter of its change and half a px, 30.25 px, and is 154 px wide
 *   once the frames end.
 *
 * Shown failing on the board as it was, which showed no preview until the change ended: b stood at its middle, under
 * the pointer, for the 160 ms from the move that starts the drag to the change's last frame; and on the change cut
 * short as the drag begins (the board's `cut`, run just before the move that starts it): c's box grows by 104.86 px in
 * one frame.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"
import { drawnScene } from "../../../board/src/internal/board/live.ts"
import { cut } from "../../../board/src/internal/board/play.ts"
import { boxOf, handPath, type Made, made, middleOf } from "./flow.ts"

/** c renamed: its box grows, nothing else moves. */
const RENAMED: Patch.Patch = [{ op: "replace", path: "/nodes/c/label", value: "A much longer name" }]

/** c's width before the change and after it, by hand. */
const FROM = 35
const TO = 154
/** The most c's box may grow in a frame: a quarter of its change and half a px. */
const STEP = (TO - FROM) / 4 + 0.5

/** The clock run a frame's 16 ms on, the board settled. */
const tick = (m: Made) => Effect.andThen(TestClock.adjust(16), m.settle)

/** How far a scene draws b's middle from a point. */
const off = (scene: Scene.Scene, at: Scene.Point) => {
  const b = middleOf(boxOf(scene, "nodes/b"))
  return Math.hypot(b.x - at.x, b.y - at.y)
}

/**
 * c renamed, the clock run 32 ms, b pressed and carried 12 steps a frame apart, `starting` run just before the move
 * that starts the drag, and the clock run on until every change ends: the interaction, how far from the pointer the
 * screen drew b at each frame from the move that starts the drag, and c's width on screen at each frame from the
 * change on.
 */
const reading = (starting: (m: Made) => Effect.Effect<void>) =>
  Effect.gen(function*() {
    const m = yield* made({ animate: true })
    const frames = m.live.log?.frames ?? []
    const seen = frames.length
    const before = boxOf(m.board.viewAdapter.onScreen(), "nodes/c").width
    yield* Effect.forkChild(m.board.edit(RENAMED), { startImmediately: true })
    yield* m.settle
    const [press, ...path] = Array.take(handPath((yield* m.state).scene), 13)
    yield* tick(m)
    yield* tick(m)
    if (press !== undefined) yield* m.send("Down", press)
    yield* tick(m)
    const offs: Array<number> = []
    for (const [i, at] of path.entries()) {
      if (i === 0) yield* starting(m)
      yield* m.send("Move", at)
      yield* tick(m)
      offs.push(off(m.board.viewAdapter.onScreen(), at))
    }
    for (let t = 0; t < 400; t += 16) yield* tick(m)
    const widths = [before, ...Array.map(Array.drop(frames, seen), (f) => boxOf(f, "nodes/c").width)]
    return {
      interaction: (yield* m.state).interaction._tag,
      atPointer: Array.every(offs, (d) => d <= 0.5),
      steps: Array.every(Array.drop(widths, 1), (w, i) => Math.abs(w - (widths[i] ?? w)) <= STEP),
      grown: widths[widths.length - 1]
    }
  }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** The answers, by hand. */
const OWNED = { interaction: "Dragging", atPointer: true, steps: true, grown: TO }

/** Broken: the change cut short as the drag begins, its drawing shown at once. */
const cutShort = (m: Made) => Effect.flatMap(drawnScene(m.live), (scene) => cut(m.live, scene))

describe("a change that plays as a drag begins ends there", () => {
  it.effect("c renamed, then b carried 32 ms in: b at the pointer from the move that starts the drag, c grows on", () =>
    Effect.gen(function*() {
      expect(yield* reading(() => Effect.void)).toEqual(OWNED)
      expect(yield* reading(cutShort)).toEqual({ ...OWNED, steps: false })
    }))
})
