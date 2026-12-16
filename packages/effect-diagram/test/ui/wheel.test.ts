// @vitest-environment happy-dom
/**
 * The board's view and the board's wheel (`Options.camera.wheelBehavior`, spec 04 §3.3): which wheels over the board
 * are the board's, the same on every host. Given "zoom" or "pan", a plain wheel over the board is the board's: the view
 * prevents its default (the page does not scroll) and gives it to the board with `ctrl` false, so it zooms about the
 * pointer or pans by its deltas as the stage's camera does; Control or Command with the wheel zooms, Control given as
 * `ctrl` and Command apart from it, as `meta`. Given "none", no wheel is the board's: every wheel, with Control or
 * not, is the page's. Given none at all, a plain wheel is the page's, so an embedded board never takes the page's
 * scroll, and Control or Command with the wheel zooms the board. A view whose board changes follows the new board's
 * option.
 *
 * The view is hydrated over the server's markup in happy-dom (`ssr`), so its gesture mount listens on a real box, and
 * each wheel is a DOM event fired over the drawing. happy-dom lays nothing out, so a point of the page is the view's
 * own (the drawing's box reads as 0 wide): the pointer at (100, 50) is the view point (100, 50). The cameras are worked
 * by hand as in `../board/camera.test.ts`: the board's camera centres the scene on screen, `w × h`; its `(x, y)` is the
 * scene point at the middle `m = (w / 2, h / 2)` and home is `m` at zoom 1, which shows each scene point at its own
 * px. A zoom to `z'` about the view point `a` keeps the scene point `s` under `a`: `(x', y') = s - (a - m) / z'`; a pan
 * by the view deltas `d` moves the camera by `d / z`; a wheel's zoom is `2 ^ (-deltaY / 500)`, with Command too, and
 * with Control for a wheel of 100 px or more, as each here is (a trackpad's pinch, a few px a wheel:
 * `./trackpad.test.ts`).
 *
 * Each check is also run on a planted mutant, which it must reject: the view as it was before it read the board's
 * `wheelBehavior` (`ViewAdapter.wheelBehavior`), every plain wheel the page's; and, for a board given none, a view that
 * reads it as the stage's default, "zoom".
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
import * as Exit from "effect/Exit"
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
type Adapter = Board.ViewAdapter<KanbanModel>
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

/** A board to view: the kanban board, its adapter recording each input a view gives it, and its scene on screen's size. */
interface Recording {
  readonly recorded: Board.Recorded<KanbanModel>
  readonly adapter: Adapter
  readonly given: Array<Board.Input>
  readonly w: number
  readonly h: number
}

/** The kanban board 640 px wide, its camera's `wheelBehavior` given or not, recording what a view gives it. */
const recording = (behavior: Behavior | "absent") =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(
      kanban,
      behavior === "absent" ? { width: 640 } : { width: 640, camera: { wheelBehavior: behavior } }
    )
    const adapter = recorded.board.viewAdapter
    const given: Array<Board.Input> = []
    const { scene } = yield* SubscriptionRef.get(recorded.board.state)
    return {
      recorded,
      adapter: {
        ...adapter,
        dispatch: (input) => Effect.andThen(Effect.sync(() => given.push(input)), adapter.dispatch(input))
      },
      given,
      w: scene.width,
      h: scene.height
    } satisfies Recording
  })

/** Waits until the view and `board` are idle. */
const settle = (board: Recording): Step<void> =>
  TestHost.settle.pipe(Effect.andThen(board.recorded.settle), Effect.andThen(TestHost.settle))

/** `event` fired over the drawing of the board's view in `container`: the inputs the view gave `board` for it. */
const fire = (container: Element, board: Recording, event: Event): Step<ReadonlyArray<Board.Input>> =>
  Effect.gen(function*() {
    const drawing = container.querySelector("[role=application] svg")
    if (drawing === null) return yield* Effect.die(new Error("the view drew no board"))
    drawing.dispatchEvent(event)
    yield* settle(board)
    return board.given.splice(0)
  })

/** A wheel fired over the drawing in `container`, and what it did to `board` once the view and the board are idle. */
const wheelOver = (container: Element, board: Recording, wheel: Wheel): Step<Wheeled> =>
  Effect.gen(function*() {
    const event = wheelEvent(wheel)
    const given = yield* fire(container, board, event)
    const c = yield* SubscriptionRef.get(board.recorded.board.camera)
    return { prevented: event.defaultPrevented, given, camera: near([c.x, c.y, c.zoom]) }
  })

const pointer = (type: string, at: Scene.Point) =>
  new PointerEvent(type, { clientX: at.x, clientY: at.y, pointerId: 1, button: 0, bubbles: true, cancelable: true })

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
 * The kanban board's view over its recording adapter (with `over`, a planted mutant's change to it), server-rendered
 * and hydrated.
 */
const viewing = (behavior: Behavior | "absent", over: (adapter: Adapter) => Adapter = (a) => a) =>
  Effect.gen(function*() {
    const board = yield* recording(behavior)
    const { container } = yield* ssr(page(BoardView.make(over(board.adapter))), {})
    yield* settle(board)
    return {
      w: board.w,
      h: board.h,
      wheel: (wheel) => wheelOver(container, board, wheel),
      press: (at) =>
        Effect.zipWith(
          fire(container, board, pointer("pointerdown", at)),
          fire(container, board, pointer("pointerup", at)),
          (down, up) => Array.map(Array.appendAll(down, up), (input) => input._tag)
        )
    } satisfies Viewing
  })

/** A page that views one of two boards, as its props say, in one view: the same view, its board changed. */
const switching = (embedded: Adapter, panned: Adapter) =>
  Html.component({
    name: "Page",
    props: Schema.Struct({ board: Schema.Literals(["embedded", "panned"]) }),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => BoardView.make(h.props.board === "embedded" ? embedded : panned)(h)
  })

/**
 * The keys a wheel is given to the board with, through the board's own `Input`: Control as `ctrl`, and Command apart
 * from it, as `meta`.
 */
const keysOf = (held: Wheel["held"]): Pick<Extract<Board.Input, { readonly _tag: "Wheel" }>, "ctrl" | "meta"> =>
  held === "Command" ? { ctrl: false, meta: true } : { ctrl: held === "Control" }

/**
 * The board took the wheel: its default prevented, the wheel given as it came, with the keys held, and the camera at
 * `camera`.
 */
const taken = (wheel: Wheel, camera: ReadonlyArray<number>): Wheeled => ({
  prevented: true,
  given: [{ _tag: "Wheel", at: wheel.at, deltaX: wheel.deltaX, deltaY: wheel.deltaY, ...keysOf(wheel.held) }],
  camera: near(camera)
})

/** The page kept the wheel: its default not prevented, nothing given to the board, and the camera still at `camera`. */
const left = (camera: ReadonlyArray<number>): Wheeled => ({ prevented: false, given: [], camera: near(camera) })

/** A check that must fail: on a planted mutant, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

/** Mutant: the view as it was before it read the board's wheelBehavior, every plain wheel the page's. */
const unread = (adapter: Adapter): Adapter => ({ ...adapter, wheelBehavior: undefined })

/** Mutant: a view that reads a board given no wheelBehavior as the stage's default, "zoom". */
const zoomByDefault = (adapter: Adapter): Adapter => ({ ...adapter, wheelBehavior: adapter.wheelBehavior ?? "zoom" })

describe("BoardView: the board's wheel", () => {
  /**
   * "pan": Control with the wheel 500 px up at the middle m doubles the zoom about m, which keeps the camera's point:
   * (w / 2, h / 2) at zoom 2. A plain wheel of (30, 40) then pans by those deltas over the zoom, (15, 20): the camera
   * goes to (w / 2 + 15, h / 2 + 20). Command with the wheel 500 px up at m zooms too, given with `meta` and not `ctrl`:
   * it doubles the zoom again about m, to 4, the camera's point kept. The board takes all three: each default
   * prevented, the plain one given with neither key.
   */
  const pans = (v: Viewing) =>
    Effect.gen(function*() {
      const m = { x: v.w / 2, y: v.h / 2 }
      const zoom: Wheel = { at: m, deltaX: 0, deltaY: -500, held: "Control" }
      expect(yield* v.wheel(zoom)).toEqual(taken(zoom, [m.x, m.y, 2]))
      const pan: Wheel = { at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 }
      expect(yield* v.wheel(pan)).toEqual(taken(pan, [m.x + 15, m.y + 20, 2]))
      const command: Wheel = { at: m, deltaX: 0, deltaY: -500, held: "Command" }
      expect(yield* v.wheel(command)).toEqual(taken(command, [m.x + 15, m.y + 20, 4]))
    })

  it.effect("given \"pan\", a plain wheel pans the board by its deltas over the zoom, and the page does not scroll", () =>
    run(Effect.gen(function*() {
      yield* pans(yield* viewing("pan"))
      yield* rejects(pans(yield* viewing("pan", unread)))
    })))

  /**
   * "zoom": a plain wheel 200 px up at a = (100, 50) zooms by 2 ^ (200 / 500) = 2 ^ 0.4 about a. Home shows each scene
   * point at its own px, so the scene point under a is a, and the camera goes to a - (a - m) / 2 ^ 0.4.
   */
  const zooms = (v: Viewing) =>
    Effect.gen(function*() {
      const a = { x: 100, y: 50 }
      const z = 2 ** 0.4
      const wheel: Wheel = { at: a, deltaX: 0, deltaY: -200 }
      expect(yield* v.wheel(wheel)).toEqual(
        taken(wheel, [a.x - (a.x - v.w / 2) / z, a.y - (a.y - v.h / 2) / z, z])
      )
    })

  it.effect("given \"zoom\", a plain wheel zooms the board about the pointer, and the page does not scroll", () =>
    run(Effect.gen(function*() {
      yield* zooms(yield* viewing("zoom"))
      yield* rejects(zooms(yield* viewing("zoom", unread)))
    })))

  /**
   * No `wheelBehavior`: a plain wheel of (30, 40) is the page's, neither given to the board nor prevented, so the page
   * scrolls, and the camera stays home (m, zoom 1). Command with the wheel 500 px up at m is the board's, given with
   * `meta` and not `ctrl`: it doubles the zoom about m, which keeps the camera's point.
   */
  const embeds = (v: Viewing) =>
    Effect.gen(function*() {
      const m = { x: v.w / 2, y: v.h / 2 }
      expect(yield* v.wheel({ at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 })).toEqual(left([m.x, m.y, 1]))
      const zoom: Wheel = { at: m, deltaX: 0, deltaY: -500, held: "Command" }
      expect(yield* v.wheel(zoom)).toEqual(taken(zoom, [m.x, m.y, 2]))
    })

  it.effect("given no wheelBehavior, a plain wheel is the page's and Control or Command with the wheel zooms", () =>
    run(Effect.gen(function*() {
      yield* embeds(yield* viewing("absent"))
      yield* rejects(embeds(yield* viewing("absent", zoomByDefault)))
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
      yield* rejects(declines(yield* viewing("none", unread)))
    })))

  /**
   * A view whose board changes follows the new board's: a page views a board given no wheelBehavior, then, in the same
   * view, one given "pan". A plain wheel of (30, 40) is the page's on the first, and pans the second by those deltas
   * from home: (w / 2 + 30, h / 2 + 40) at zoom 1.
   */
  const follows = (over: (adapter: Adapter) => Adapter) =>
    Effect.gen(function*() {
      const embedded = yield* recording("absent")
      const panned = yield* recording("pan")
      const { container, root } = yield* ssr(switching(over(embedded.adapter), over(panned.adapter)), {
        board: "embedded"
      })
      yield* settle(embedded)
      const wheel: Wheel = { at: { x: 100, y: 50 }, deltaX: 30, deltaY: 40 }
      expect(yield* wheelOver(container, embedded, wheel)).toEqual(left([embedded.w / 2, embedded.h / 2, 1]))
      root.setProps({ board: "panned" })
      yield* settle(panned)
      expect(yield* wheelOver(container, panned, wheel)).toEqual(
        taken(wheel, [panned.w / 2 + 30, panned.h / 2 + 40, 1])
      )
    })

  it.effect("a view whose board changes takes the wheels the new board's wheelBehavior makes its own", () =>
    run(Effect.gen(function*() {
      yield* follows((a) => a)
      yield* rejects(follows(unread))
    })))
})
