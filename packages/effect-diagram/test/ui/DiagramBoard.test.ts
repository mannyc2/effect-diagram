/**
 * The board's view as a component (v1's `DiagramBoard`, now `BoardView`) with no runtime: Stories drive its `update`
 * with messages and the board as it reads it (`shared(Seen, …)`), Scenes drive its view, and a Play's log replayed
 * through `update` (`Story.fromLog`) checks that `update` reads nothing but the Model, the props, the message and the
 * board as read. v1's view read the board's facts from a `ChangedBoard` message its own stream made; this one reads
 * them from the board's `UiAtom` (spec 04 §3.3), so each change is a `shared` step. The words are the board's since M2:
 * it says them (`../board/voice.test.ts`), and the view says each announcement it hears (`Heard`, a `shared` step too).
 */
import { assert, describe, it } from "@effect/vitest"
import type * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Camera from "effect-diagram/Camera"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlScene, TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, Story, TestHost } from "effect/ui/testing"
import { BoardView as View } from "../../../board/src/ui/board/component.ts"
import { placedOf } from "../../../board/src/ui/board/definition.ts"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"
import { Heard } from "../../../board/src/ui/board/heard.ts"
import { BoardViewMessage as Msg } from "../../../board/src/ui/board/messages.ts"
import { Build, BuildMessage } from "../../../board/src/ui/board/plugins/build.ts"
import { Seen, type Seen as Read } from "../../../board/src/ui/board/seen.ts"
import { chordOf, commandsOf } from "../../../board/src/ui/board/update.ts"

const kanban = Kanban.guide.example as KanbanModel
const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Text.layerBuiltin))
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const play = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

/** A kanban board, 640 wide, its view adapter, the board as the view first reads it, and the view's Commands. */
const kanbanBoard = (options?: Board.Options<KanbanModel>) =>
  Effect.gen(function*() {
    const board = yield* Board.make(Kanban, kanban, { width: 640, ...options })
    const adapter = board.viewAdapter
    const state = yield* SubscriptionRef.get(board.state)
    const seen: Read = { state, onScreen: state.scene, shown: Option.none() }
    return { board, adapter, seen, ...commandsOf(adapter) }
  })

/** The gesture mount on the box of a board given no `wheelBehavior`. */
const gestures = TrackGestures({ wheelBehavior: undefined })

/** The board as read with its state changed by `fields`. */
const at = (seen: Read, fields: Partial<Board.State<KanbanModel>>): Read => ({
  ...seen,
  state: { ...seen.state, ...fields }
})

/** A drag of `part` whose preview would land on `choice` (none: it goes back), as hand-made as a preview can be. */
const holding = (seen: Read, part: string, choice?: string): Read => {
  const lands = choice === undefined
    ? Option.none()
    : Option.some<Draw.Choice>({ key: "into", gesture: "into", label: choice, patch: [], layout: [] })
  const preview: Drag.Preview<Draw.Choice> = {
    pointerSeq: 1,
    epoch: 0,
    matchId: "",
    choice: lands,
    shown: lands,
    continuous: false,
    scene: seen.state.scene,
    pointer: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    drawn: 1,
    states: 1,
    settled: true
  }
  return at(seen, { selection: [], interaction: { _tag: "Dragging", part, preview } })
}

/** An announcement the board made, as its view hears it. */
const heard = (message: string, key: string, at = 0): A11y.Announcement => ({ message, level: "polite", key, at })

const app = HtmlLocator.role("application")
const status = HtmlLocator.role("status")
const plane = Locator.and(Locator.tag("g"), Locator.attr("class", "ed-plane"))
const middleOf = (scene: Scene.Scene, part: string) => {
  const b = Scene.bounds(Scene.ofPart(scene, part))
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

describe("BoardView's update, in Stories", () => {
  // v1's two tests of a pan by the ground (features 21 and 59) leave with the view's own zoom: a press on the ground
  // goes to the board as any press does, and the board's camera pans (wheelBehavior "pan", a minimap's press).
  it.effect("sends every press and move to the board in the view's px, numbered in the view's order", () =>
    run(Effect.gen(function*() {
      const { adapter, SendPointer } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      s.send(Msg.PressedPointer({ x: 10, y: 10, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Down", x: 10, y: 10, pointer: 1, seq: 1 }))
      s.resolve(SendPointer, Component.noop).send(Msg.MovedPointer({ x: 30, y: 20, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Move", x: 30, y: 20, pointer: 1, seq: 2 }))
      s.resolve(SendPointer, Component.noop).send(Msg.ReleasedPointer({ x: 30, y: 20, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Up", x: 30, y: 20, pointer: 1, seq: 3 }))
      s.resolve(SendPointer, Component.noop)
      // A copy of the adapter numbers on from the Model, as the board reads samples in order (PAT-19: v1 counted in
      // a closure kept per board, so a copy started again from 1 and the board dropped its samples as old).
      const copy = yield* Story.make(View, { adapter: { ...adapter }, plugins: [] })
      copy.given((m) => ({ ...m, seq: 3 })).send(Msg.PressedPointer({ x: 1, y: 2, pointer: 2 }))
      copy.expectExact(commandsOf({ ...adapter }).SendPointer.make({ phase: "Down", x: 1, y: 2, pointer: 2, seq: 4 }))
      copy.resolve(SendPointer, Component.noop)
    })))

  // v1's view zoomed itself, from 1 to 8 times; the board's camera does now (its bounds are the camera's, tested with
  // it), and the board says each new percentage (`./BoardView.test.ts`). The view says what it hears, and nothing of a
  // change it reads.
  it.effect("says each announcement it hears, and nothing of a change of the board it reads", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined)
      s.shared(Seen, at(seen, { camera: Camera.make({ x: 1, y: 2, zoom: 1.25 }) }))
      assert.strictEqual(s.model.said, "")
      s.shared(Heard, heard("Zoomed to 125%.", "zoom"))
      assert.strictEqual(s.model.said, "Zoomed to 125%.")
      s.shared(Seen, at(seen, { selection: ["cards/docs"] }))
      assert.strictEqual(s.model.said, "Zoomed to 125%.")
      s.shared(Heard, heard("Write the docs selected. Space picks it up.", "selection"))
      assert.strictEqual(s.model.said, "Write the docs selected. Space picks it up.")
    })))

  // The view read a drop's end off its state till M2: a drag that ended a version on had landed, it read, so a drop
  // the page refused after another edit landed meanwhile was said dropped. The board says it now, from what it landed
  // (`../board/voice.test.ts`).
  it.effect("says a drop's end as the board says it, whatever version the state it reads stands at", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      s.shared(Seen, holding(seen, "cards/docs", "Into Done.")).shared(Heard, undefined)
      s.shared(Heard, heard("Into Done.", "drag"))
      s.shared(Seen, at(seen, { selection: ["cards/docs"], version: 1 }))
      assert.strictEqual(s.model.said, "Into Done.")
      s.shared(Heard, heard("Write the docs put back.", "drag", 250))
      assert.strictEqual(s.model.said, "Write the docs put back.")
    })))

  it.effect("keeps the words other messages wrote till the board says more", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined).send(Msg.FocusedBoard())
      s.shared(Seen, at(seen, { selection: ["cards/docs"], width: 641 }))
      assert.strictEqual(s.model.said, "Arrow keys choose a part. Space picks it up.")
      s.shared(Heard, heard("Parse the grammar selected. Space picks it up.", "selection"))
      assert.strictEqual(s.model.said, "Parse the grammar selected. Space picks it up.")
    })))

  it.effect("walks a build frame by frame for its length, paused while hidden; a press or a new selection ends it", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      // A build 100 ms long, whatever the scene. While it plays it hears whether the tab shows, and takes frames.
      const walk = () => Motion.timeline([{ _tag: "Hold", duration: 100 }])
      const s = yield* Story.make(Build, { adapter, walk })
      assert.deepStrictEqual([s.model.at, s.subscriptions.length], [0, 2])
      s.shared(Seen, seen).send(BuildMessage.TickedFrame({ delta: 40 }))
      assert.strictEqual(s.model.at, 40)
      // Hidden: no frames asked for, and one that comes anyway plays nothing; shown, frames again.
      s.send(BuildMessage.ChangedVisibility({ visible: false }))
      assert.strictEqual(s.subscriptions.length, 1)
      s.send(BuildMessage.TickedFrame({ delta: 40 }))
      assert.strictEqual(s.model.at, 40)
      s.send(BuildMessage.ChangedVisibility({ visible: true }))
      assert.strictEqual(s.subscriptions.length, 2)
      // A frame counts 100 ms at most, and the walk ends at the build's length, and the frames with it.
      s.send(BuildMessage.TickedFrame({ delta: 500 }))
      assert.deepStrictEqual([s.model.at, s.subscriptions.length], [undefined, 0])
      const t = yield* Story.make(Build, { adapter, walk })
      t.send(BuildMessage.PressedCover())
      assert.isUndefined(t.model.at)
      const u = yield* Story.make(Build, { adapter, walk })
      u.shared(Seen, seen).shared(Seen, at(seen, { width: 641 }))
      assert.strictEqual(u.model.at, 0)
      u.shared(Seen, at(seen, { selection: ["cards/docs"] }))
      assert.isUndefined(u.model.at)
    })))

  it.effect("runs a chord only through a plugin that takes it, and says how it went", () =>
    run(Effect.gen(function*() {
      const { adapter } = yield* kanbanBoard()
      const without = yield* Story.make(View, { adapter, plugins: [] })
      without.send(Msg.PressedChord({ key: "c" })).expectNone()
      const plugins = [placedOf(BoardView.plugins.copy<KanbanModel>(() => Effect.succeed(new Uint8Array())), adapter)]
      const RunChord = chordOf(plugins)
      const s = yield* Story.make(View, { adapter, plugins, scheme: "dark" })
      s.send(Msg.PressedChord({ key: "x" })).expectNone()
      s.send(Msg.PressedChord({ key: "c" })).expectExact(RunChord.make({ key: "c", scheme: "dark" }))
      s.resolve(RunChord, Msg.Said({ words: "Picture copied." }))
      assert.strictEqual(s.model.said, "Picture copied.")
      s.send(Msg.PressedChord({ key: "c" }))
      s.resolve(RunChord, Msg.Said({ words: "Couldn't copy the picture: no room." }))
      assert.strictEqual(s.model.said, "Couldn't copy the picture: no room.")
    })))
})

describe("BoardView's view, in Scenes", () => {
  // The camera's keys are the board's now (v1 left `+` to the page on a board without its zoom).
  it.effect("sends the board's keys to the board, and leaves Tab and keys it doesn't take to the browser", () =>
    run(Effect.gen(function*() {
      const { adapter, seen, SendKey } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined).expectMount(gestures).keydown(app, "ArrowRight")
      s.expectDefaultPrevented()
      s.expectExact(SendKey.make({ key: "ArrowRight", shift: false })).resolve(SendKey, Component.noop)
      s.keydown(app, " ", { shift: true }).expectExact(SendKey.make({ key: "Space", shift: true }))
      s.resolve(SendKey, Component.noop).keydown(app, "+").expectExact(SendKey.make({ key: "+", shift: false }))
      s.resolve(SendKey, Component.noop).keydown(app, "Tab").expectIgnored()
      // Without the copy plugin, its chord stays the page's.
      s.keydown(app, "c", { ctrl: true }).expectIgnored()
    })))

  // v1 named the part a press hit through its own zoom; the board reads the press through its camera now.
  it.effect("draws the scene under the board's camera, and sends a press where the view shows it", () =>
    run(Effect.gen(function*() {
      const { adapter, seen, SendPointer } = yield* kanbanBoard()
      const { width: w, height: h } = seen.state.scene
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined).expectMount(gestures)
      s.expect(plane).toHaveAttribute("transform", false)
      // Twice the size about the scene's middle: a scene point p shows at 2p - middle.
      s.shared(Seen, at(seen, { camera: Camera.make({ x: w / 2, y: h / 2, zoom: 2 }) }))
      s.expect(plane).toHaveAttribute("transform", `matrix(2 0 0 2 ${-w / 2} ${-h / 2})`)
      const card = middleOf(seen.state.scene, "cards/docs")
      const shown = { x: 2 * card.x - w / 2, y: 2 * card.y - h / 2 }
      s.mounted(TrackGestures, Gesture.Down({ ...shown, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Down", ...shown, pointer: 1, seq: 1 })).resolve(
        SendPointer,
        Component.noop
      )
    })))

  // The board's wheelBehavior goes to the gesture mount, which says which wheels are the board's (./wheel.test.ts);
  // each wheel it reports goes to the board as it came, with Control or without, and Command apart from it.
  it.effect("maps the box's measure, the wheels and a pinch to the board's inputs, its wheelBehavior to the mount", () =>
    run(Effect.gen(function*() {
      const { adapter, seen, ResizeBoard, SendWheel, SendPinch } = yield* kanbanBoard({
        camera: { wheelBehavior: "pan" }
      })
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined).expectMount(TrackGestures({ wheelBehavior: "pan" }))
      s.mounted(TrackGestures, Gesture.Measured({ width: 500, sizes: {} }))
      s.expectExact(ResizeBoard.make({ width: 500, sizes: {} })).resolve(ResizeBoard, Component.noop)
      s.mounted(TrackGestures, Gesture.Wheel({ x: 3, y: 4, deltaX: 30, deltaY: 40, ctrl: false, meta: false }))
      s.expectExact(SendWheel.make({ x: 3, y: 4, deltaX: 30, deltaY: 40, ctrl: false, meta: false })).resolve(
        SendWheel,
        Component.noop
      )
      s.mounted(TrackGestures, Gesture.Wheel({ x: 3, y: 4, deltaX: 0, deltaY: -500, ctrl: true, meta: false }))
      s.expectExact(SendWheel.make({ x: 3, y: 4, deltaX: 0, deltaY: -500, ctrl: true, meta: false })).resolve(
        SendWheel,
        Component.noop
      )
      s.mounted(TrackGestures, Gesture.Wheel({ x: 3, y: 4, deltaX: 0, deltaY: -5, ctrl: false, meta: true }))
      s.expectExact(SendWheel.make({ x: 3, y: 4, deltaX: 0, deltaY: -5, ctrl: false, meta: true })).resolve(
        SendWheel,
        Component.noop
      )
      s.mounted(TrackGestures, Gesture.Pinch({ x: 3, y: 4, scale: 2 }))
      s.expectExact(SendPinch.make({ x: 3, y: 4, scale: 2 })).resolve(SendPinch, Component.noop)
      s.shared(Heard, heard("Zoomed to 200%.", "zoom")).expect(status).toHaveText("Zoomed to 200%.")
    })))

  it.effect("says how the keys walk the board when Tab brings focus to it, only where a part moves", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).shared(Heard, undefined).expectMount(gestures).focus(app)
      s.expect(status).toHaveText("Arrow keys choose a part. Space picks it up.")
      const still = yield* kanbanBoard({ target: Draw.dragTarget(Kanban, { drag: (g) => g.stay }) })
      const t = yield* HtmlScene.make(View, { adapter: still.adapter, plugins: [] })
      t.shared(Seen, still.seen).shared(Heard, undefined).expectMount(gestures).focus(app).expectIgnored()
      t.expect(status).toHaveText("")
    })))
})

describe("BoardView's update replays a Play's log", () => {
  it.effect("reads nothing but its arguments: a log of presses, drags, keys and zooms replays with no divergence", () =>
    play(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      const scene = (yield* SubscriptionRef.get(t.board.state)).scene
      const card = middleOf(scene, "cards/docs")
      yield* t.focus
      yield* t.press(card)
      yield* t.drag(card, { x: card.x + 200, y: card.y })
      for (let i = 0; i < 30; i++) yield* t.frame()
      yield* t.key("Space")
      yield* t.key("ArrowRight")
      yield* t.key("Escape")
      for (let i = 0; i < 30; i++) yield* t.frame()
      yield* t.wheel({ x: 100, y: 100 }, -200)
      yield* t.zoomKey("0")
      const host = yield* TestHost.TestHost
      const replay = Story.fromLog(View, host.log.entries())
      assert.isUndefined(replay.divergence)
      assert.isAbove(replay.replayed, 20)
      assert.strictEqual(replay.model.said, t.said())
    })))
})
