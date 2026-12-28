/**
 * A new look from the host's live theme that only paints (`Look.affects` says `paint`: the defs change, nothing
 * moves) while a drag goes on (`internal/board/land.ts`'s `retheme`, which the board runs on each look its theme
 * takes): the drag in hand owns the screen, as it does for an edit that lands under it (`commit.ts`'s `after`,
 * `screen.test.ts`), so the look lands and plays no change over the drag. A look that moves parts ends the drag first.
 *
 * Worked by hand on the board's flowchart (`flow.ts`), its changes played: b carried along the hand path from its
 * middle, 33.5, 100, for 14 of its 29 steps, to 73.57, 61.38 (33.5 + 83 · 14/29, 100 - 80 · 14/29), and the clock
 * run 400 ms, so nothing plays; then the board's look with a glow among its effects, which changes the defs alone.
 * For the 400 ms after it, a frame at a time, the screen draws b's middle at the pointer, within half a px, and so
 * does every frame shown; the board is still dragging, in the new look.
 *
 * Shown failing on a retheme that plays from the screen whatever is in hand, as the board's did: b slides home, to
 * 33.5, 100, in 208 ms, under the hand that holds it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"
import { retheme } from "../../../board/src/internal/board/land.ts"
import { drawnScene, type Live } from "../../../board/src/internal/board/live.ts"
import { play } from "../../../board/src/internal/board/play.ts"
import { boxOf, carry, handPath, type Made, made, middleOf, type Model } from "./flow.ts"

/** Where the pointer rests, by hand: 14 of the hand path's 29 steps from b's middle. */
const POINTER = { x: 33.5 + (83 * 14) / 29, y: 100 - (80 * 14) / 29 }

/** A glow among the look's effects: the defs alone change. */
const GLOW = { _tag: "Glow", blur: 2, color: "danger" } as const

/** How a look lands on the board, as its theme's fiber lands each. */
type Land = (live: Live<Model, unknown>, look: Look.Look) => Effect.Effect<void>

/** The clock run a frame's 16 ms on, the board settled. */
const tick = (m: Made) => Effect.andThen(TestClock.adjust(16), m.settle)

/** Whether a scene draws b's middle within half a px of the pointer. */
const atPointer = (scene: Scene.Scene) => {
  const b = middleOf(boxOf(scene, "nodes/b"))
  return Math.hypot(b.x - POINTER.x, b.y - POINTER.y) <= 0.5
}

/**
 * b carried 14 steps, the clock run 400 ms, the glow landed by `land`, and the 400 ms after it, a frame at a time:
 * what the change does, whether the screen at each frame and every frame shown keep b at the pointer, and the board's
 * interaction and look after.
 */
const reading = (land: Land) =>
  Effect.gen(function*() {
    const m = yield* made({ animate: true })
    yield* carry(m, Array.take(handPath((yield* m.state).scene), 15))
    for (let t = 0; t < 400; t += 16) yield* tick(m)
    const was = m.live.committed.value.doc.look
    const look = Look.merge(was, { defs: { effects: { glow: GLOW } } })
    const frames = m.live.log?.frames ?? []
    const seen = frames.length
    yield* land(m.live, look)
    yield* m.settle
    const screens = [m.board.viewAdapter.onScreen()]
    for (let t = 0; t < 400; t += 16) {
      yield* tick(m)
      screens.push(m.board.viewAdapter.onScreen())
    }
    const state = yield* m.state
    return {
      affects: Look.affects(was, look),
      screen: Array.every(screens, atPointer),
      frames: Array.every(Array.drop(frames, seen), atPointer),
      interaction: state.interaction._tag,
      look: state.look === look
    }
  }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** The answers, by hand. */
const OWNED = { affects: "paint", screen: true, frames: true, interaction: "Dragging", look: true }

/** Broken: a look that lands plays from the screen whatever is in hand, as the board's did. */
const filmOver: Land = (live, look) => Effect.andThen(retheme(live, look), play(live, drawnScene(live)))

describe("a look that only paints lands under a drag that goes on", () => {
  it.effect("a glow while b is carried: b stays at the pointer, the board dragging in the new look", () =>
    Effect.gen(function*() {
      expect(yield* reading(retheme)).toEqual(OWNED)
      expect(yield* reading(filmOver)).toEqual({ ...OWNED, screen: false, frames: false })
    }))
})
