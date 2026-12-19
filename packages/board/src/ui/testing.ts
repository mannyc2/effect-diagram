/**
 * `effect-diagram/ui/testing`: `TestBoard` drives a board's view (`BoardView.make`) on Effect UI's test host, with no
 * browser: a board from `Board.makeRecorded`, settled as `TestSession` settles one, plus the DOM. Where the test has a
 * DOM (happy-dom), a hover, a press, a drag (or its press, moves and release one at a time), a wheel, with a key held
 * or none, a pinch and the page's scroll fire the pointer, wheel and scroll events Chrome fires for them, in its order,
 * at the view's own gesture mount, run on a box of the hands' own (`hands.ts`), and what the mount makes of them goes
 * on to the view: so a browser's event the mount misreads (a `lostpointercapture` after a release, taken as a cancel)
 * reaches the board as it would in Chrome. A finger's press lands on what the view drew under it, as the board's scene
 * hits it through the board's camera: the mark's style says whether the page may take the touch for its scroll
 * (`touch-action`). With no DOM, the mount cannot run: the hands answer for it with what it reports for a mouse inside
 * the board's box, points in the drawing's box, which the view maps to its messages, and a finger or the page's scroll,
 * whose reading is the mount's alone, dies. A key fires at the board's box, so every input reaches the board through
 * the view's own handlers and Commands. `frame` moves the TestClock and fires an animation frame; `marks` and `svg`
 * read what the view drew, and `page` is the mounted page, for a locator and the view's message log. `mount` mounts the
 * view a page makes of a recorded board, one at a time over the same board.
 *
 * @stability experimental
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import type { Play } from "effect/ui/testing"
import { Locator, TestHost } from "effect/ui/testing"
import * as Board from "../Board.ts"
import * as BoardView from "../BoardView.ts"
import { toScene, viewportOf } from "../internal/board/space.ts"
import { Gesture, TrackGestures } from "./board/gestures.ts"
import * as Hands from "./hands.ts"

const KEY = { code: "", shift: false, ctrl: false, alt: false, meta: false, composing: false, repeat: false }
const FOCUS = { focusVisible: true }
const POINTER = { button: 0, shift: false, ctrl: false, alt: false, meta: false, pointerId: 1, pointerType: "mouse" }

/**
 * A mounted board's view and the hands that drive it. Every action settles the test host and the board before it
 * returns. Points are in the drawing's box: the view's px, which the board reads through its camera.
 * @stability experimental
 */
export interface TestBoard<M> {
  readonly board: Board.Board<M>
  /** The mounted page: a locator's root over the view, and its message log (`page.log()`). */
  readonly page: TestHost.TestRoot<null, never, never>
  /** A mouse's press and release at a point, on what covers the board there too (a build). */
  readonly press: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /** A mouse's drag in `steps` moves (default 8), each settled, as a hand makes it. */
  readonly drag: (from: Scene.Point, to: Scene.Point, steps?: number) => Effect.Effect<void, Play.StepError>
  readonly key: (
    key: Extract<Board.Input, { readonly _tag: "Key" }>["key"],
    shift?: boolean
  ) => Effect.Effect<void, Play.StepError>
  /** The box resized, with the sizes the hidden copies of the page's cards measured at. */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void, Play.StepError>
  /** One animation frame, `delta` ms after the last (default 16): the TestClock moves and the frame fires. */
  readonly frame: (delta?: number) => Effect.Effect<void, Play.StepError>
  /**
   * The marks a reader sees, by id, with their attributes: those of what covers the board while something does (a
   * build), else the drawing's and a film's over it. A plugin's own drawing (a minimap) is none of them.
   */
  readonly marks: () => ReadonlyMap<string, Readonly<Record<string, string>>>
  /** The drawing's `svg` element's attributes. */
  readonly svg: () => Readonly<Record<string, string>>
  /** A press, the main button held: with a DOM, its events as Chrome fires them; with none, the mount's report. */
  readonly down: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * A move with the main button held: with a DOM, a `pointermove` as Chrome fires it, listing the points the browser
   * merged into it (`merged`, each `before` ms before it) and then its own; with none, the mount's report of it. Where
   * `late` is given, the view takes what the mount reports that many ms on the TestClock after the event, as a busy
   * page would.
   */
  readonly move: (
    at: Scene.Point,
    options?: {
      readonly merged?: ReadonlyArray<Hands.Merged> | undefined
      readonly late?: number | undefined
    }
  ) => Effect.Effect<void, Play.StepError>
  /** The main button let go: with a DOM, its events as Chrome fires them; with none, the mount's report. */
  readonly up: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * The mouse moved to a point with no button held, a hover: with a DOM, a `pointermove` as Chrome fires it, none where
   * the mouse is there already; with none, the mount's report of it.
   */
  readonly hover: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * Control with the wheel, or Command (`key`), `deltaY` px at a point: with a DOM, the board's only where its
   * `wheelBehavior` takes it, as the gesture mount sends it; with none, the board's always.
   */
  readonly wheel: (at: Scene.Point, deltaY: number, key?: Hands.WheelKey) => Effect.Effect<void, Play.StepError>
  /**
   * The wheel with no key held, `by` px across (`x`) and down (`y`) at a point, as a mouse's wheel or a trackpad's two
   * fingers turn it: with a DOM, the board's only where its `wheelBehavior` takes every wheel ("zoom", "pan"), as the
   * gesture mount sends it, and the page's otherwise; with none, the board's always.
   */
  readonly scroll: (at: Scene.Point, by: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * Two fingers spread `by` times about a point: with a DOM, pressed 100 px apart, the first above the point, then
   * spread in four moves each, as Chrome fires them; with none, one pinch of `by` about the point, as the gesture
   * mount sends a pinch.
   */
  readonly pinch: (at: Scene.Point, by: number) => Effect.Effect<void, Play.StepError>
  /** A finger lands at a point, on what the view drew there, as Chrome fires a touch's press. Needs a DOM. */
  readonly touchDown: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * The finger moves, its capture shown at its first move. A touch that landed where the page may take it (nothing
   * there drawn with `touch-action:none`) is the page's scroll from its first move: Chrome fires the move, then cancels
   * the pointer, and nothing more of it. Needs a DOM.
   */
  readonly touchMove: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /** The finger lifts: its release, the capture lost, and the finger off the screen; nothing where the page took it. */
  readonly touchUp: (at: Scene.Point) => Effect.Effect<void, Play.StepError>
  /**
   * The page scrolls `by` px across (`x`) and down (`y`) under the still mouse, as Chrome scrolls it: the board's box
   * moves as far up and left on the screen, and the document hears `scroll`, no pointer event; the mouse, where it was
   * on the screen, is over the view's point `by` further on. Needs a DOM.
   */
  readonly scrollPage: (by: Scene.Point) => Effect.Effect<void, Play.StepError>
  /** A camera key on the board's box: `+`/`=` and `-` step the zoom, `0` sets it back to 1. */
  readonly zoomKey: (key: "+" | "=" | "-" | "0") => Effect.Effect<void, Play.StepError>
  /** Control or Command with C at the board's box: its picture to the clipboard through the `copy` plugin. */
  readonly copy: Effect.Effect<void, Play.StepError>
  /** Tab onto the board's box: focus from the keyboard, its ring showing. */
  readonly focus: Effect.Effect<void, Play.StepError>
  /** A click on what a locator finds in the page: a plugin's button. */
  readonly click: (locator: Locator.Locator) => Effect.Effect<void, Play.StepError>
  /** What a mount of the view (by its name) reports, in order, as the browser's events would make it report them. */
  readonly answer: (mount: string, ...values: ReadonlyArray<unknown>) => Effect.Effect<void, Play.StepError>
  /** The live region's words. */
  readonly said: () => string
  /** The board's camera now: the scene point at the middle of the view, and its zoom. */
  readonly camera: () => Camera.Camera
  /** What the last action cost: the draws it ran (a drag's renders among them), the frames it showed, and the states the last press reached. */
  readonly cost: () => { readonly draws: number; readonly frames: number; readonly states: number }
}

/** Whether a test host's node is an element, not text. */
const isElement = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Element")

/** An element's attributes, those it has. */
const attrsOf = (node: TestHost.TestNode | undefined): Readonly<Record<string, string>> =>
  node === undefined || !isElement(node)
    ? {}
    : Record.fromEntries(Array.filter(Record.toEntries(node.attrs), (e): e is [string, string] => e[1] !== undefined))

const collect = (node: TestHost.TestNode, out: Map<string, Readonly<Record<string, string>>>) => {
  if (!isElement(node)) return
  const id = node.attrs["data-mark"]
  if (id !== undefined) out.set(id, attrsOf(node))
  for (const child of node.children) collect(child, out)
}

/** The drawing's `svg` elements: the forms, the drawing and a film's, not a plugin's. */
const DRAWN = /*#__PURE__*/ Locator.and(
  /*#__PURE__*/ Locator.tag("svg"),
  /*#__PURE__*/ Locator.not(
    /*#__PURE__*/ Locator.inside(/*#__PURE__*/ Locator.attr("data-ed-plugin"), /*#__PURE__*/ Locator.tag("svg"))
  )
)
const COVER = /*#__PURE__*/ Locator.attr("data-ed-cover")

/**
 * Mounts a board for a model in a board's view on the test host, for the life of the scope. Provide
 * `TestHost.layer()` and `TestAnimationFrames.layer` beside the text layers; time moves on the TestClock.
 * @stability experimental
 */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>) =>
(
  model: M,
  options?: Board.Options<M> & BoardView.Options<M>
): Effect.Effect<
  TestBoard<M>,
  Play.StepError,
  TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
> =>
  Effect.flatMap(Board.makeRecorded(diagram)(model, options), (recorded) =>
    mount(
      recorded,
      BoardView.make(recorded.board, { scheme: options?.scheme, label: options?.label, plugins: options?.plugins })
    ))

/**
 * Mounts a view of a board that `Board.makeRecorded` made on the test host, for the life of the scope: the view as a
 * page makes it, such as `BoardView.make` over the board, or over a wrapper of its adapter. The board outlives the
 * mount, so a view mounted after it reads the board as the last one left it. Provide `TestHost.layer()` and
 * `TestAnimationFrames.layer`; time moves on the TestClock.
 * @stability experimental
 */
export const mount = <M>(
  recorded: Board.Recorded<M>,
  view: <Msg>(h: Html.H<Msg>) => View.Content<Msg>
): Effect.Effect<
  TestBoard<M>,
  Play.StepError,
  TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope
> =>
  Effect.gen(function*() {
    const { board } = recorded
    const host = yield* TestHost.TestHost
    const context = yield* Effect.context<TestHost.TestHost | TestAnimationFrames.TestAnimationFrames>()
    const Page = Html.component({ name: "TestBoard", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => view(h)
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
    const counts = () => ({ ...recorded.cost(), frames: frameCount })
    let base = counts()
    const act = (send: Effect.Effect<void, Play.StepError>): Effect.Effect<void, Play.StepError> =>
      Effect.suspend(() => {
        base = counts()
        return Effect.andThen(send, settle)
      })
    const box = () => root.get(Locator.attr("role", "application"))
    const mountOf = (name: string) => {
      const node = name === TrackGestures.name ? box() : undefined
      return Array.findFirst(
        host.host.mounts(),
        (m) => m.mount.name === name && (node === undefined || m.node === node)
      )
    }
    const unmounted = (name: string) => Effect.die(new Error(`the view's ${name} mount is not mounted`))
    // What a mount reports, in order, which the view maps to its messages; answers queue, so they need no settle
    // between them. The gesture mount is the one on the board's box.
    const tell = (name: string, values: ReadonlyArray<unknown>) =>
      Effect.suspend(() => {
        const mount = mountOf(name)
        if (Option.isNone(mount)) return unmounted(name)
        for (const value of values) mount.value.answer(value)
        return Effect.void
      })
    const answer = (...gestures: ReadonlyArray<Gesture>) => tell(TrackGestures.name, gestures)
    const pointer = (phase: "Down" | "Move" | "Up", at: Scene.Point) => Gesture[phase]({ ...at, pointer: 1 })
    const marks = () => {
      const out = new Map<string, Readonly<Record<string, string>>>()
      const covers = root.all(COVER)
      for (const node of covers.length > 0 ? covers : root.all(DRAWN)) collect(node, out)
      return out
    }
    // What the view drew at a point, as a browser hits the drawing: the topmost mark there, by the board's scene read
    // through its camera, and the style the view gave it.
    const drawnAt = (at: Scene.Point): string | undefined => {
      const s = SubscriptionRef.getUnsafe(board.state)
      return Option.match(Scene.hit(s.scene, toScene(s, at), 0), {
        onNone: () => undefined,
        onSome: (mark) => marks().get(mark.id)?.["style"]
      })
    }
    // What the hands' mount reports while a late step holds it, for the view's mount once the TestClock moves on.
    let held: Array<Gesture> | undefined
    // With a DOM, the browser's events at the view's own gesture mount, which goes on to the one on the board's box.
    const hands = Hands.hasDom()
      ? yield* Hands.make(
        (gesture) =>
          held === undefined
            ? Option.map(mountOf(TrackGestures.name), (m) => m.answer(gesture))
            : held.push(gesture),
        () => Hands.argsOf(Option.getOrUndefined(mountOf(TrackGestures.name))?.mount.args),
        drawnAt,
        () => viewportOf(SubscriptionRef.getUnsafe(board.state).scene)
      )
      : undefined
    // A step whose report the view takes `late` ms on: the hands' mount hears its events now, and what it reports is
    // held while the TestClock moves on, then given to the view's mount.
    const later = (late: number, fired: Effect.Effect<void>): Effect.Effect<void, Play.StepError> =>
      late <= 0 ? fired : Effect.gen(function*() {
        const taken: Array<Gesture> = []
        held = taken
        yield* Effect.ensuring(Effect.andThen(fired, ui), Effect.sync(() => (held = undefined)))
        yield* TestClock.adjust(late)
        yield* answer(...taken)
      })
    const byHand = (
      fired: (h: Hands.Hands) => Effect.Effect<void, Play.StepError>,
      answered: () => Effect.Effect<void>
    ): Effect.Effect<void, Play.StepError> =>
      Effect.suspend(() => {
        if (hands === undefined) return answered()
        return Option.isNone(mountOf(TrackGestures.name)) ? unmounted(TrackGestures.name) : fired(hands)
      })
    // A finger's step, or the page's scroll: the mount's reading of them has no stand-in, so with no DOM it dies.
    const byDom = (fired: (h: Hands.Hands) => Effect.Effect<void>): Effect.Effect<void, Play.StepError> =>
      act(byHand(fired, () =>
        Effect.die(new Error("TestBoard's fingers and the page's scroll need a DOM: the gesture mount reads them"))))
    // A press lands on what covers the board there first, then on the board's box, as the browser's event bubbles.
    const pressCovers = (at: Scene.Point) =>
      Effect.sync(() => {
        for (const cover of root.all(COVER)) {
          Locator.fire(cover, "pointerdown", { ...POINTER, ...at })
        }
      })
    const fire = (key: string, ctrl = false, shift = false) =>
      Effect.sync(() =>
        Locator.fire(box(), "keydown", { ...KEY, key, ctrl, shift })
      )
    return {
      board,
      page: root,
      press: (at) =>
        act(Effect.andThen(
          pressCovers(at),
          byHand((h) => h.press(at), () => answer(pointer("Down", at), pointer("Up", at)))
        )),
      drag: (from, to, steps = 8) =>
        Effect.gen(function*() {
          const n = Math.max(1, steps)
          yield* act(
            Effect.andThen(pressCovers(from), byHand((h) => h.down(from), () => answer(pointer("Down", from))))
          )
          const start = base
          for (let i = 1; i <= n; i++) {
            const at = { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }
            yield* act(byHand((h) => h.move(at), () => answer(pointer("Move", at))))
          }
          yield* act(byHand((h) => h.up(to), () => answer(pointer("Up", to))))
          base = start
        }),
      down: (at) => act(Effect.andThen(pressCovers(at), byHand((h) => h.down(at), () => answer(pointer("Down", at))))),
      move: (at, options) => {
        const late = Math.max(0, options?.late ?? 0)
        const merged = options?.merged ?? []
        // With no DOM, the mount's report: the move at the TestClock's now, each merged point `before` ms before it.
        const answered = () =>
          Effect.flatMap(Clock.currentTimeMillis, (now) => {
            const coalesced = Array.map(merged, (m) => ({ ...m.at, t: now - m.before }))
            const moved = Gesture.Move({ ...at, pointer: 1, t: now, ...(merged.length === 0 ? {} : { coalesced }) })
            return late > 0 ? Effect.andThen(TestClock.adjust(late), answer(moved)) : answer(moved)
          })
        return act(byHand((h) => later(late, h.move(at, merged)), answered))
      },
      up: (at) => act(byHand((h) => h.up(at), () => answer(pointer("Up", at)))),
      key: (key, shift = false) => act(fire(key === "Space" ? " " : key, false, shift)),
      resize: (width, sizes) => act(answer(Gesture.Measured({ width, sizes: sizes ?? {} }))),
      frame: (delta = 16) =>
        act(TestClock.adjust(delta).pipe(Effect.andThen(Effect.provide(TestAnimationFrames.fire(delta), context)))),
      marks,
      svg: () => attrsOf(root.all(DRAWN)[0]),
      hover: (at) => act(byHand((h) => h.hover(at), () => answer(pointer("Move", at)))),
      wheel: (at, deltaY, key = "Control") =>
        act(byHand(
          (h) => h.wheel(at, deltaY, key),
          () => answer(Gesture.Wheel({ ...at, deltaX: 0, deltaY, ctrl: key === "Control", meta: key === "Command" }))
        )),
      scroll: (at, by) =>
        act(byHand(
          (h) => h.scroll(at, by),
          () => answer(Gesture.Wheel({ ...at, deltaX: by.x, deltaY: by.y, ctrl: false, meta: false }))
        )),
      pinch: (at, by) => act(byHand((h) => h.pinch(at, by), () => answer(Gesture.Pinch({ ...at, scale: by })))),
      touchDown: (at) => byDom((h) => h.touchDown(at)),
      touchMove: (at) => byDom((h) => h.touchMove(at)),
      touchUp: (at) => byDom((h) => h.touchUp(at)),
      scrollPage: (by) => byDom((h) => h.scrollPage(by)),
      zoomKey: (key) => act(fire(key)),
      copy: act(fire("c", true)),
      focus: act(Effect.sync(() => Locator.fire(box(), "focus", FOCUS))),
      click: (locator) => act(Effect.sync(() => Locator.fire(root.get(locator), "click", {}))),
      answer: (mount, ...values) => act(tell(mount, values)),
      said: () => Locator.textOf(root.get(Locator.attr("role", "status"))),
      camera: () => SubscriptionRef.getUnsafe(board.camera),
      cost: () => {
        const now = counts()
        return { draws: now.draws - base.draws, frames: now.frames - base.frames, states: now.reached }
      }
    }
  })
