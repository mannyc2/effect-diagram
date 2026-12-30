/**
 * How a change shows: from the scene on screen, for 200 ms of the clock, a frame each 16 ms, ending on the new scene; a
 * drag's own frames while a part is in hand; and at once where the page plays nothing. The frames are checked against
 * `Transition.between`, the morph package's own, sampled at the times worked out here.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import { isDragging, isEdited, kanban, move, rename, retitle, run } from "./changes.ts"
import { middle } from "./hand.ts"
import { initial } from "./two-boards.ts"

const times = (n: number) => Array.makeBy(n, (i) => i * 16)
const cardIn = (scene: Scene.Scene, card = "docs") => Scene.bounds(Scene.ofPart(scene, `cards/${card}`))
/** The next column's middle from a card's: 204 px on. */
const NEXT = 204

describe("a change that plays", () => {
  it.effect("goes from the scene on screen to the new one in 200 ms, a frame each 16 ms, and stops", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true })
      const from = (yield* s.state).scene
      yield* s.board.edit(move("done"))
      const to = (yield* s.state).scene
      const plan = Transition.between(from, to, { duration: 200 })
      yield* s.settle
      expect(yield* s.frames).toEqual([plan.sample(0)])
      yield* s.after(500)
      // 0, 16, … 192, then the new scene itself at 208.
      expect(yield* s.frames).toEqual([...Array.map(times(13), plan.sample), to])
    })))

  it.effect("overtaken by another goes on from the frame on screen", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true })
      yield* s.board.edit(move("done"))
      yield* s.after(96)
      const half = s.board.viewAdapter.onScreen()
      const seen = (yield* s.frames).length
      yield* s.board.undo
      const home = (yield* s.state).scene
      yield* s.after(500)
      const back = Transition.between(half, home, { duration: 200 })
      expect(Array.drop(yield* s.frames, seen)).toEqual([...Array.map(times(13), back.sample), home])
    })))

  it.effect("for a reader who asks for less motion is its reduced form", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true }).pipe(Effect.provide(Preferences.layerStatic(true)))
      const from = (yield* s.state).scene
      yield* s.board.edit(move("done"))
      const to = (yield* s.state).scene
      const plan = Transition.reduced(Transition.between(from, to, { duration: 200 }))
      yield* s.after(500)
      expect(yield* s.frames).toEqual([...Array.map(times(13), plan.sample), to])
    })))

  it.effect("is shown at once where the page plays nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      yield* s.board.edit(move("done"))
      yield* s.board.edit(retitle("a"))
      const [first, second, ...more] = yield* s.frames
      expect([first && cardIn(first).x, second, more]).toEqual([236, (yield* s.state).scene, []])
    })))
})

describe("a drag that plays", () => {
  it.effect("keeps the card at the hand as its place switches, drops it from there, and takes it home on a cancel", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true })
      const from = yield* s.at("cards/docs")
      const hand = { x: from.x + NEXT, y: from.y + 9 }
      yield* s.carry(from, { x: from.x + 6, y: from.y }, 1)
      const first = (yield* s.frames).length
      yield* s.move(hand)
      const { interaction } = yield* s.state
      const shown = isDragging(interaction) ? interaction.preview.scene : undefined
      expect(shown && middle(cardIn(shown))).toEqual(hand)
      yield* s.after(500)
      // 120 ms: frames at 0, 16, … 112, then the place's own scene.
      const frames = Array.drop(yield* s.frames, first)
      expect([frames.length, frames.at(-1)]).toEqual([9, shown])
      for (const frame of frames) expect(middle(cardIn(frame))).toEqual(hand)
      expect(frames[0]).not.toEqual(shown)

      yield* s.up(hand)
      const landed = (yield* s.state).scene
      yield* s.after(500)
      const drop = Array.map(Array.drop(yield* s.frames, first + 9), (f) => cardIn(f))
      expect([drop.length, drop[0], drop.at(-1)]).toEqual([14, shown && cardIn(shown), cardIn(landed)])
      const ys = Array.map(drop, (b) => b.y)
      expect(ys).toEqual(Array.sort(ys, Order.flip(Order.Number)))

      const at = yield* s.at("cards/docs")
      yield* s.carry(at, { x: at.x, y: at.y + 30 }, 1)
      const seen = (yield* s.frames).length
      yield* s.cancel
      yield* s.after(500)
      const back = Array.map(Array.drop(yield* s.frames, seen), (f) => cardIn(f).y - cardIn(landed).y)
      // Held 30 px down, and home at the end, never past it.
      expect([back[0], back.at(-1)]).toEqual([30, 0])
      expect(Array.every(back, Number.between({ minimum: 0, maximum: 30 }))).toBe(true)
      expect(Array.filter(yield* s.events, isEdited).length).toBe(1)
    })))

  it.effect("the page refuses its drop: the card goes home, and what the page said is told", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true, accept: () => Effect.succeed(Board.rejected("no")) })
      const from = yield* s.at("cards/docs")
      const home = (yield* s.state).scene
      yield* s.carry(from, { x: from.x + NEXT, y: from.y }, 1)
      yield* s.up({ x: from.x + NEXT, y: from.y })
      yield* s.after(500)
      const after = yield* s.state
      expect([after.version, after.interaction._tag, (yield* s.frames).at(-1)]).toEqual([0, "Idle", home])
      expect(Array.map(yield* s.events, (e) => e._tag)).toEqual(["Refused"])
    })))
})

describe("another's change under a drag that plays", () => {
  /** d's column takes a card more on top, so d is drawn lower down. */
  const above: Patch.Patch = [{ op: "replace", path: "/cards/c/column", value: "done" }, {
    op: "replace",
    path: "/cards/c/order",
    value: "A"
  }]
  /** The cards as a drag of b starts; the hand rests 12 px off, with nothing shown; or over Doing, a switch just begun. */
  const rests: ReadonlyArray<readonly [string, number, number]> = [["nothing plays", 12, 400], [
    "a switch of the drag's plays",
    NEXT,
    0
  ]]
  for (const [says, dx, wait] of rests) {
    it.effect(`while ${says}: the card stays at the hand, and what the change moves eases there`, () =>
      run(Effect.gen(function*() {
        const s = yield* kanban({ animate: true }, initial)
        const from = yield* s.at("cards/b")
        const hand = { x: from.x + dx, y: from.y }
        yield* s.carry(from, hand, 2)
        for (let t = 0; t < wait; t += 16) yield* s.after(16)
        const { interaction } = yield* s.state
        const shown = isDragging(interaction) ? interaction.preview.scene : undefined
        // A switch that plays has not come to the place's own scene yet.
        if (wait === 0) expect(s.board.viewAdapter.onScreen()).not.toEqual(shown)
        else expect(s.board.viewAdapter.onScreen()).toEqual(shown)
        const was = cardIn(s.board.viewAdapter.onScreen(), "d").y
        let seen = (yield* s.frames).length
        yield* s.board.edit(above)
        yield* s.settle
        const all: Array<{ readonly t: number; readonly y: number; readonly held: Scene.Point }> = []
        for (let t = 0; t <= 400; t += 16) {
          const frames = yield* s.frames
          for (const f of Array.drop(frames, seen)) all.push({ t, y: cardIn(f, "d").y, held: middle(cardIn(f, "b")) })
          seen = frames.length
          yield* s.after(16)
        }
        expect((yield* s.state).interaction._tag).toBe("Dragging")
        // c is 36 px high and 8 px above d.
        const move = 44
        expect(all.at(-1)?.y).toBeCloseTo(was + move, 6)
        expect(Array.filter(all, ({ held }) => Math.hypot(held.x - hand.x, held.y - hand.y) > 1e-6)).toEqual([])
        // Never more than a quarter of the way in one frame, and not there in the first 100 ms.
        const ys = [was, ...Array.map(all, (f) => f.y)]
        const steps = Array.zipWith(Array.drop(ys, 1), ys, (now, before) => now - before)
        expect(Array.filter(steps, (step) => !Number.between(step, { minimum: -1e-6, maximum: move / 4 + 0.5 })))
          .toEqual([])
        expect(Array.filter(all, (f) => f.t <= 100 && f.y > was + move * 0.99)).toEqual([])
      })))
  }

  it.effect("is told as drawn, and shows once the drag is over", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true })
      const from = yield* s.at("cards/docs")
      yield* s.carry(from, { x: from.x + 12, y: from.y }, 1)
      yield* s.board.edit(rename("Backlog"))
      yield* s.key("Escape")
      yield* s.after(500)
      expect((yield* s.frames).at(-1)).toEqual((yield* s.state).scene)
      expect(Array.map(yield* s.events, (e) => e._tag)).toEqual(["Edited", "Drawn"])
    })))
})
