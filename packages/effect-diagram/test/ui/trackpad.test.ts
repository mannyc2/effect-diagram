// @vitest-environment happy-dom
/**
 * A trackpad's pinch over the board, as Chrome sends it to a page: Control with the wheel, 16 events of a few px each
 * at one point (`../stage/trackpad.ts`, m2's `ui-events.md`, row 14), fired by `TestBoard`'s hands at the view's own
 * gesture mount. Chrome encodes a pinch's scale `s` as deltas summing to `-100 ln s`, so the board zooms by
 * `exp(-deltaY / 100)` for each, and by 1.5 (to 1e-7) in all, the deltas summing to -40.5465 px: the fingers' own
 * spread. A mouse's notch with Control held, 100 px up, zooms by the cap: a plain notch's `2 ^ (100 / 500)`, not e.
 * Command with the wheel zooms at a plain wheel's rate, `2 ^ (-deltaY / 500)`, whatever its deltas: a Mac's two-finger
 * scroll with Command held sends a few px a wheel, and with its momentum would zoom to the most at a pinch's. The view
 * gives Command to the board apart from Control (`meta`, not `ctrl`). The board is given no `wheelBehavior`, so
 * Control or Command with the wheel is its own (spec 04 §3).
 *
 * Worked by hand as in `./wheel.test.ts`. happy-dom lays nothing out, so a point of the page is the view's own: both
 * are made at (336, 98), the drawing point Chrome's pinch was made at. The board's camera centres the scene on screen,
 * `w × h`: its `(x, y)` is the scene point at the middle `m = (w / 2, h / 2)`, home is `m` at zoom 1, which shows each
 * scene point at its own px, and a zoom to `z'` about the view point `a` keeps the scene point `s` under `a`:
 * `(x', y') = s - (a - m) / z'`. From home, `s` is `a`.
 *
 * Each check is also run on a planted mutant, which it must reject, made by rewriting what the view gives the board:
 * the pinch's wheels without Control, which zoom at a plain wheel's 500 px per doubling, 1.058 in all; the notch as a
 * pinch of e at its point, an uncapped exp's zoom; and Command's wheels given to the board as Control's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { TRACKPAD_PINCH } from "../stage/trackpad.ts"

/** Whether an input is a wheel's. */
const isWheel = /*#__PURE__*/ Data.taggedEnum<Board.Input>().$is("Wheel")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** What the view gives the board, as a planted mutant rewrites it on the way. */
type Rewrite = (input: Board.Input) => ReadonlyArray<Board.Input>

/** The kanban board 640 px wide in its view, for `TestBoard`'s hands: what the view gives it rewritten by `rewrite`. */
const mounted = (rewrite: Rewrite = (input) => [input]) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
    const adapter = recorded.board.viewAdapter
    const rewriting: Board.ViewAdapter<KanbanModel> = {
      ...adapter,
      dispatch: (input) => Effect.forEach(rewrite(input), adapter.dispatch, { concurrency: 1, discard: true })
    }
    return yield* TestBoard.mount(recorded, BoardView.make(rewriting))
  })

/** The point the pinch and the notch are made at. */
const a = { x: 336, y: 98 }

const near = (values: ReadonlyArray<number>) => Array.map(values, (v) => Number.round(v, 9))

/** The board's camera now, and the middle of its scene on screen, `m`. */
const cameraOf = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    const { scene } = yield* SubscriptionRef.get(t.board.state)
    const camera = yield* SubscriptionRef.get(t.board.camera)
    return { camera, m: { x: scene.width / 2, y: scene.height / 2 } }
  })

/** The pinch's 16 wheels at a: the zoom 1.5 to 0.5%, the scene point a still under a, `(x, y) + (a - m) / z = a`. */
const pinches = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    for (const deltaY of TRACKPAD_PINCH) yield* t.wheel(a, deltaY)
    const { camera: c, m } = yield* cameraOf(t)
    expect(Math.abs(c.zoom / 1.5 - 1)).toBeLessThan(0.005)
    expect(near([c.x + (a.x - m.x) / c.zoom, c.y + (a.y - m.y) / c.zoom])).toEqual([a.x, a.y])
  })

/** A notch 100 px up at a with Control held: the zoom `2 ^ 0.2`, the camera at `a - (a - m) / 2 ^ 0.2`. */
const notches = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    yield* t.wheel(a, -100)
    const { camera: c, m } = yield* cameraOf(t)
    const z = 2 ** 0.2
    expect(near([c.x, c.y, c.zoom])).toEqual(near([a.x - (a.x - m.x) / z, a.y - (a.y - m.y) / z, z]))
  })

/**
 * Command with the wheel, 60 wheels of 5 px up at a: each at a plain wheel's rate, `2 ^ (5 / 500)`, so all by
 * `2 ^ (300 / 500)` = 1.516 about a, the camera at `a - (a - m) / 2 ^ 0.6`. At a pinch's rate each would zoom by
 * `exp(5 / 100)`, all by e³ = 20.1, held at the most zoom, 4.
 */
const scrolls = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    for (let i = 0; i < 60; i++) yield* t.wheel(a, -5, "Command")
    const { camera: c, m } = yield* cameraOf(t)
    const z = 2 ** 0.6
    expect(near([c.x, c.y, c.zoom])).toEqual(near([a.x - (a.x - m.x) / z, a.y - (a.y - m.y) / z, z]))
  })

/** A check that must fail: on a planted mutant, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

describe("A trackpad's pinch over the board: Control with the wheel as Chrome sends it, by TestBoard's hands", () => {
  it.effect("a pinch of 1.5, 16 wheels of a few px, zooms the board by 1.5 about the fingers' point", () =>
    run(Effect.gen(function*() {
      yield* pinches(yield* mounted())
      // Mutant: the wheels without Control, which zoom at a plain wheel's 500 px per doubling.
      yield* rejects(pinches(yield* mounted((i) => isWheel(i) ? [{ ...i, ctrl: false }] : [i])))
    })))

  it.effect("a mouse's notch with Control held zooms the board as a plain notch does, not by e", () =>
    run(Effect.gen(function*() {
      yield* notches(yield* mounted())
      // Mutant: the notch as a pinch of e at its point, as an uncapped exp would zoom it.
      yield* rejects(
        notches(yield* mounted((i) => isWheel(i) ? [{ _tag: "Pinch", at: i.at, scale: Math.E }] : [i]))
      )
    })))

  it.effect("Command with the wheel zooms the board at a plain wheel's rate: 60 wheels of 5 px by 2 ^ 0.6, not e³", () =>
    run(Effect.gen(function*() {
      yield* scrolls(yield* mounted())
      // Mutant: Command's wheels given to the board as Control's, at a pinch's rate.
      const asControl: Rewrite = (i) =>
        isWheel(i) ? [{ _tag: "Wheel", at: i.at, deltaX: i.deltaX, deltaY: i.deltaY, ctrl: true }] : [i]
      yield* rejects(scrolls(yield* mounted(asControl)))
    })))
})
