/**
 * `effect-diagram/ui/testing`: `TestBoard` drives a `BoardView` on Effect UI's test host, with no browser: a board
 * from `Board.makeRecorded`, settled as `TestSession` settles one, plus the DOM. It answers for the view's gesture
 * mount with what the mount reports once it has turned the browser's events into points in the drawing's box, which
 * the view maps to its messages, and fires keys at the board's box, so every input reaches `Board.input` through the
 * view's own handlers and Commands. `frame` moves the TestClock and fires an animation frame; `marks` and `svg` read
 * what the view drew.
 *
 * @stability experimental
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import type { Play } from "effect/ui/testing"
import { Locator, TestHost } from "effect/ui/testing"
import * as Board from "../Board.ts"
import { viewOf } from "../internal/board/board.ts"
import { Gesture, TrackGestures, TrackZoomGestures } from "./board/gestures.ts"
import { BoardView } from "./BoardView.ts"

const KEY = { code: "", shift: false, ctrl: false, alt: false, meta: false, composing: false, repeat: false }
const FOCUS = { focusVisible: true }

/**
 * A mounted `BoardView` and the hands that drive it. Every action settles the test host and the board before it
 * returns. Points are in the drawing's box, which is the scene's units until the view zooms.
 * @stability experimental
 */
export interface TestBoard<M> {
  readonly board: Board.Board<M>
  /** A press and release at a point. */
  readonly press: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /** A pointer drag in `steps` moves (default 8), each settled, as a hand makes it. */
  readonly drag: (from: Scene.Point, to: Scene.Point, steps?: number) => Effect.Effect<void, Play.StepError>
  readonly key: (
    key: Extract<Board.Input, { readonly _tag: "Key" }>["key"],
    shift?: boolean
  ) => Effect.Effect<void, Play.StepError>
  /** The box resized, with the sizes the hidden copies of the page's cards measured at. */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void, Play.StepError>
  /** One animation frame, `delta` ms after the last (default 16): the TestClock moves and the frame fires. */
  readonly frame: (delta?: number) => Effect.Effect<void, Play.StepError>
  /** The marks on screen by id, with their attributes. */
  readonly marks: () => ReadonlyMap<string, Readonly<Record<string, string>>>
  /** The drawing's `svg` element's attributes. */
  readonly svg: () => Readonly<Record<string, string>>
  /** Control or Command with the wheel, `deltaY` px at a point, as the gesture mount sends it. */
  readonly wheel: (at: Scene.Point, deltaY: number) => Effect.Effect<void, Play.StepError>
  /** Two fingers spread `by` times about a point, as the gesture mount sends it. */
  readonly pinch: (at: Scene.Point, by: number) => Effect.Effect<void, Play.StepError>
  /** `+`/`=` zooms in about the middle; `-` zooms out; `0` resets. */
  readonly zoomKey: (key: "+" | "=" | "-" | "0") => Effect.Effect<void, Play.StepError>
  /** Control or Command with C at the board's box: its picture to the clipboard through the view's `copy`. */
  readonly copy: Effect.Effect<void, Play.StepError>
  /** Tab onto the board's box: focus from the keyboard, its ring showing. */
  readonly focus: Effect.Effect<void, Play.StepError>
  /** The live region's words. */
  readonly said: () => string
  /** What the last action cost: the draws it ran (a drag's renders among them), the frames it showed, and the states the last press reached. */
  readonly cost: () => { readonly draws: number; readonly frames: number; readonly states: number }
}

/** An element's attributes, those it has. */
const attrsOf = (node: TestHost.TestNode | undefined): Readonly<Record<string, string>> =>
  node?._tag !== "Element"
    ? {}
    : Record.fromEntries(Array.filter(Record.toEntries(node.attrs), (e): e is [string, string] => e[1] !== undefined))

const collect = (node: TestHost.TestNode, out: Map<string, Readonly<Record<string, string>>>) => {
  if (node._tag !== "Element") return
  const id = node.attrs["data-mark"]
  if (id !== undefined) out.set(id, attrsOf(node))
  for (const child of node.children) collect(child, out)
}

/**
 * Mounts a board for a model in a `BoardView` on the test host, for the life of the scope. Provide
 * `TestHost.layer()` and `TestAnimationFrames.layer` beside the text layers; time moves on the TestClock.
 * @stability experimental
 */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>) =>
(
  model: M,
  options?: Board.Options<M> & NonNullable<Parameters<typeof BoardView>[2]>
): Effect.Effect<
  TestBoard<M>,
  Play.StepError,
  TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
> =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(diagram)(model, options)
    const { board } = recorded
    const host = yield* TestHost.TestHost
    const context = yield* Effect.context<TestHost.TestHost | TestAnimationFrames.TestAnimationFrames>()
    const { scheme, label, zoom, build, cards, copy } = options ?? {}
    const view = { scheme, label, zoom, build, cards, copy }
    const Page = Html.component({ name: "TestBoard", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => BoardView(h, board, view)
    })
    const root = yield* TestHost.mount(Page, {})
    const ui = Effect.provide(TestHost.settle, context)
    let frameCount = 0
    const syncFrames = Effect.tap(recorded.frames, (f) => Effect.sync(() => void (frameCount = f.length)))
    const settle = Effect.all([ui, recorded.settle, ui, recorded.settle, ui, syncFrames], {
      concurrency: 1,
      discard: true
    })
    yield* settle
    const counts = () => ({ ...(viewOf(board)?.cost() ?? { draws: 0, reached: 0 }), frames: frameCount })
    let base = counts()
    const act = (send: Effect.Effect<void>): Effect.Effect<void, Play.StepError> =>
      Effect.suspend(() => {
        base = counts()
        return Effect.andThen(send, settle)
      })
    const box = () => root.get(Locator.attr("role", "application"))
    // What the gesture mount reports, in order, which the view maps to its messages; answers queue, so they need no
    // settle between them.
    const answer = (...gestures: ReadonlyArray<Gesture>) =>
      Effect.suspend(() => {
        const node = box()
        const mount = Array.findFirst(
          host.host.mounts(),
          (m) => (m.mount.name === TrackGestures.name || m.mount.name === TrackZoomGestures.name) && m.node === node
        )
        if (Option.isNone(mount)) return Effect.die(new Error("the board's gesture mount is not mounted"))
        for (const gesture of gestures) mount.value.answer(gesture)
        return Effect.void
      })
    const pointer = (phase: "Down" | "Move" | "Up", at: Scene.Point) => Gesture[phase]({ ...at, pointer: 1 })
    const fire = (key: string, ctrl = false, shift = false) =>
      Effect.sync(() => Locator.fire(box(), "keydown", { ...KEY, key, ctrl, shift }))
    const zoomBy = (at: Scene.Point, by: number) => act(answer(Gesture.Zoom({ by, ...at })))
    return {
      board,
      press: (at) => act(answer(pointer("Down", at), pointer("Up", at))),
      drag: (from, to, steps = 8) =>
        Effect.gen(function*() {
          const n = Math.max(1, steps)
          yield* act(answer(pointer("Down", from)))
          const start = base
          for (let i = 1; i <= n; i++) {
            yield* act(
              answer(pointer("Move", { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
            )
          }
          yield* act(answer(pointer("Up", to)))
          base = start
        }),
      key: (key, shift = false) => act(fire(key === "Space" ? " " : key, false, shift)),
      resize: (width, sizes) => act(answer(Gesture.Measured({ width, sizes: sizes ?? {} }))),
      frame: (delta = 16) =>
        act(TestClock.adjust(delta).pipe(Effect.andThen(Effect.provide(TestAnimationFrames.fire(delta), context)))),
      marks: () => {
        const out = new Map<string, Readonly<Record<string, string>>>()
        for (const svg of root.all(Locator.tag("svg"))) collect(svg, out)
        return out
      },
      svg: () => attrsOf(root.all(Locator.tag("svg"))[0]),
      wheel: (at, deltaY) => zoomBy(at, Math.exp(-deltaY / 200)),
      pinch: zoomBy,
      zoomKey: (key) => act(fire(key)),
      copy: act(fire("c", true)),
      focus: act(Effect.sync(() => Locator.fire(box(), "focus", FOCUS))),
      said: () => Locator.textOf(root.get(Locator.attr("role", "status"))),
      cost: () => {
        const now = counts()
        return { draws: now.draws - base.draws, frames: now.frames - base.frames, states: now.reached }
      }
    }
  })
