// @vitest-environment happy-dom
/**
 * The board's view and the board's wheel (`Options.camera.wheelBehavior`, spec 04 §3.3): which wheels over the board
 * are the board's, the same on every host. Given "zoom" or "pan", a plain wheel over the board is the board's: the view
 * prevents its default (the page does not scroll) and gives it to the board with `ctrl` false, so it zooms about the
 * pointer or pans by its deltas as the stage's camera does; Control or Command with the wheel zooms. Given "none", no
 * wheel is the board's: every wheel, with Control or not, is the page's. Given none at all, a plain wheel is the
 * page's, so an embedded board never takes the page's scroll, and Control or Command with the wheel zooms the board.
 *
 * The view is hydrated over the server's markup in happy-dom (`ssr`), so its gesture mount listens on a real box, and
 * each wheel is a DOM event fired over the drawing. happy-dom lays nothing out, so a point of the page is the view's
 * own (the drawing's box reads as 0 wide): the pointer at (100, 50) is the view point (100, 50). The cameras are worked
 * by hand as in `../board/camera.test.ts`: the board's camera centres the scene on screen, `w × h`; its `(x, y)` is the
 * scene point at the middle `m = (w / 2, h / 2)` and home is `m` at zoom 1, which shows each scene point at its own
 * px. A zoom to `z'` about the view point `a` keeps the scene point `s` under `a`: `(x', y') = s - (a - m) / z'`; a pan
 * by the view deltas `d` moves the camera by `d / z`; a wheel's zoom is `2 ^ (-deltaY / 500)`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ssr, TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

const kanban = Kanban.guide.example as KanbanModel
type Behavior = NonNullable<Board.Options<KanbanModel>["camera"]>["wheelBehavior"]
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics

const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })

/** A wheel over the drawing at a point of the page, with Control or Command held, or neither. */
interface Wheel {
  readonly at: Scene.Point
  readonly deltaX: number
  readonly deltaY: number
  readonly held?: "Control" | "Command"
}

/**
 * What a wheel did: whether its default was prevented (the board took it, so the page does not scroll), the inputs the
 * view gave the board for it, and the board's camera after it (its point and zoom, each to 1e-9).
 */
interface Wheeled {
  readonly prevented: boolean
  readonly given: ReadonlyArray<Board.Input>
  readonly camera: ReadonlyArray<number>
}

const near = (values: ReadonlyArray<number>) => Array.map(values, (v) => Number.round(v, 9))

/**
 * A wheel as a browser fires it. happy-dom's `WheelEvent` is a `UIEvent`, keeping the deltas but not the keys or the
 * point, so those are set on the event as a browser's (a `MouseEvent`'s) carry them.
 */
const wheelEvent = ({ at, deltaX, deltaY, held }: Wheel) => {
  const event = new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    clientX: { value: at.x },
    clientY: { value: at.y },
    ctrlKey: { value: held === "Control" },
    metaKey: { value: held === "Command" }
  })
  return event
}

/** A step of the view in happy-dom: it waits until the view and the board are idle. */
type Step<A> = Effect.Effect<A, Effect.Error<typeof TestHost.settle>, TestHost.TestHost>

/** The board's view in happy-dom, and what it gives its board. */
interface Viewing {
  /** The scene on screen's size, which the camera centres. */
  readonly w: number
  readonly h: number
  /** A wheel fired over the drawing, and what it did once the view and the board are idle. */
  readonly wheel: (wheel: Wheel) => Step<Wheeled>
  /** A press and release at a point of the drawing: the tags of the inputs the view gave the board. */
  readonly press: (at: Scene.Point) => Step<ReadonlyArray<string>>
}

/**
 * The kanban board 640 px wide, its camera's `wheelBehavior` given or not, viewed over its adapter (with `over`, a
 * planted mutant's change to it), the view server-rendered and hydrated. The adapter records each input the view gives
 * the board.
 */
const viewing = (
  behavior: Behavior | "absent",
  over: (adapter: Board.ViewAdapter<KanbanModel>) => Board.ViewAdapter<KanbanModel> = (a) => a
) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(
      kanban,
      behavior === "absent" ? { width: 640 } : { width: 640, camera: { wheelBehavior: behavior } }
    )
    const adapter = recorded.board.viewAdapter
    const given: Array<Board.Input> = []
    const recording = over({
      ...adapter,
      dispatch: (input) => Effect.andThen(Effect.sync(() => given.push(input)), adapter.dispatch(input))
    })
    const { container } = yield* ssr(page(BoardView.make(recording)), {})
    const settle = TestHost.settle.pipe(Effect.andThen(recorded.settle), Effect.andThen(TestHost.settle))
    yield* settle
    const drawing = container.querySelector("[role=application] svg")
    if (drawing === null) return yield* Effect.die(new Error("the view drew no board"))
    const { scene } = yield* SubscriptionRef.get(recorded.board.state)
    const fire = (event: Event) =>
      Effect.andThen(Effect.sync(() => drawing.dispatchEvent(event)), settle).pipe(
        Effect.andThen(Effect.sync(() => given.splice(0)))
      )
    const pointer = (type: string, at: Scene.Point) =>
      new PointerEvent(type, { clientX: at.x, clientY: at.y, pointerId: 1, button: 0, bubbles: true, cancelable: true })
    return {
      w: scene.width,
      h: scene.height,
      wheel: (wheel) =>
        Effect.gen(function*() {
          const event = wheelEvent(wheel)
          const inputs = yield* fire(event)
          const c = yield* SubscriptionRef.get(recorded.board.camera)
          return { prevented: event.defaultPrevented, given: inputs, camera: near([c.x, c.y, c.zoom]) }
        }),
      press: (at) =>
        Effect.zipWith(
          fire(pointer("pointerdown", at)),
          fire(pointer("pointerup", at)),
          (down, up) => Array.map(Array.appendAll(down, up), (input) => input._tag)
        )
    } satisfies Viewing
  })

/** The board took the wheel: its default prevented, the wheel given as it came, and the camera at `camera`. */
const taken = (wheel: Wheel, ctrl: boolean, camera: ReadonlyArray<number>): Wheeled => ({
  prevented: true,
  given: [{ _tag: "Wheel", at: wheel.at, deltaX: wheel.deltaX, deltaY: wheel.deltaY, ctrl }],
  camera: near(camera)
})

/** The page kept the wheel: its default not prevented, nothing given to the board, and the camera still at `camera`. */
const left = (camera: ReadonlyArray<number>): Wheeled => ({ prevented: false, given: [], camera: near(camera) })

describe("BoardView: the board's wheel", () => {
  /**
   * "pan": Control with the wheel 500 px up at the middle m doubles the zoom about m, which keeps the camera's point:
   * (w / 2, h / 2) at zoom 2. A plain wheel of (30, 40) then pans by those deltas over the zoom, (15, 20): the camera
   * goes to (w / 2 + 15, h / 2 + 20). The board takes both: each default prevented, the plain one given with `ctrl`
   * false.
   */
  const pans = (v: Viewing) =>
    Effect.gen(function*() {
      const m = { x: v.w / 2, y: v.h / 2 }
      const zoom: Wheel = { at: m, deltaX: 0, deltaY: -500, held: "Control" }
      expect(yield* v.wheel(zoom)).toEqual(taken(zoom, true, [m.x, m.y, 2]))
      const pan: Wheel = { at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 }
      expect(yield* v.wheel(pan)).toEqual(taken(pan, false, [m.x + 15, m.y + 20, 2]))
    })

  it.effect("given \"pan\", a plain wheel pans the board by its deltas over the zoom, and the page does not scroll", () =>
    run(Effect.gen(function*() {
      yield* pans(yield* viewing("pan"))
    })))

  /**
   * "zoom": a plain wheel 200 px up at a = (100, 50) zooms by 2 ^ (200 / 500) = 2 ^ 0.4 about a. Home shows each scene
   * point at its own px, so the scene point under a is a, and the camera goes to a - (a - m) / 2 ^ 0.4.
   */
  const zooms = (v: Viewing) =>
    Effect.gen(function*() {
      const [a, z] = [{ x: 100, y: 50 }, 2 ** 0.4]
      const wheel: Wheel = { at: a, deltaX: 0, deltaY: -200 }
      expect(yield* v.wheel(wheel)).toEqual(
        taken(wheel, false, [a.x - (a.x - v.w / 2) / z, a.y - (a.y - v.h / 2) / z, z])
      )
    })

  it.effect("given \"zoom\", a plain wheel zooms the board about the pointer, and the page does not scroll", () =>
    run(Effect.gen(function*() {
      yield* zooms(yield* viewing("zoom"))
    })))

  /**
   * No `wheelBehavior`: a plain wheel of (30, 40) is the page's, neither given to the board nor prevented, so the page
   * scrolls, and the camera stays home (m, zoom 1). Command with the wheel 500 px up at m is the board's: it doubles the
   * zoom about m, which keeps the camera's point.
   */
  const embeds = (v: Viewing) =>
    Effect.gen(function*() {
      const m = { x: v.w / 2, y: v.h / 2 }
      expect(yield* v.wheel({ at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 })).toEqual(left([m.x, m.y, 1]))
      const zoom: Wheel = { at: m, deltaX: 0, deltaY: -500, held: "Command" }
      expect(yield* v.wheel(zoom)).toEqual(taken(zoom, true, [m.x, m.y, 2]))
    })

  it.effect("given no wheelBehavior, a plain wheel is the page's and Control or Command with the wheel zooms", () =>
    run(Effect.gen(function*() {
      yield* embeds(yield* viewing("absent"))
    })))

  /**
   * "none": no wheel is the board's. Control with the wheel 500 px up at m, and a plain wheel of (30, 40), each stay the
   * page's, neither given nor prevented, and the camera stays home. The view listens all the same: a press and release
   * on the drawing go to the board.
   */
  const declines = (v: Viewing) =>
    Effect.gen(function*() {
      const m = { x: v.w / 2, y: v.h / 2 }
      expect(yield* v.press({ x: 100, y: 50 })).toEqual(["Down", "Up"])
      expect(yield* v.wheel({ at: m, deltaX: 0, deltaY: -500, held: "Control" })).toEqual(left([m.x, m.y, 1]))
      expect(yield* v.wheel({ at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 })).toEqual(left([m.x, m.y, 1]))
    })

  it.effect("given \"none\", every wheel is the page's, Control or not", () =>
    run(Effect.gen(function*() {
      yield* declines(yield* viewing("none"))
    })))
})
