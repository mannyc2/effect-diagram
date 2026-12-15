/**
 * The board's view as a component (v1's `DiagramBoard`, now `BoardView`) with no runtime: Stories drive its `update`
 * with messages and the board as it reads it (`shared(Seen, …)`), Scenes drive its view, and a Play's log replayed
 * through `update` (`Story.fromLog`) checks that `update` reads nothing but the Model, the props, the message and the
 * board as read. v1's view read the board's facts from a `ChangedBoard` message its own stream made; this one reads
 * them from the board's `UiAtom` (spec 04 §3.3), so each change is a `shared` step, and the words are the board's.
 */
import { assert, describe, it } from "@effect/vitest"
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
  // it), and the view says each new percentage it reads.
  it.effect("says each new zoom of the board's camera in percent, and nothing for a zoom it already said", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      const zoomed = (zoom: number) => at(seen, { camera: Camera.make({ x: 1, y: 2, zoom }) })
      s.shared(Seen, seen).shared(Seen, zoomed(1.25))
      assert.deepStrictEqual([s.model.zoom, s.model.said], [125, "Zoomed to 125%."])
      s.shared(Seen, zoomed(8))
      assert.deepStrictEqual([s.model.zoom, s.model.said], [800, "Zoomed to 800%."])
      // A move of the camera at the same zoom is no new zoom: the words go on to what the board says.
      s.shared(Seen, at(zoomed(8), { selection: ["cards/docs"] }))
      assert.strictEqual(s.model.said, "Write the docs selected. Space picks it up.")
      s.shared(Seen, zoomed(1))
      assert.deepStrictEqual([s.model.zoom, s.model.said], [100, "Zoomed to 100%."])
    })))

  // The words say what the board did with the drop, read off its state as the drag ends: a drop that landed leaves it a
  // version on from the one the part was held at, dropped; one that landed nothing leaves it there, put back. What the
  // last preview showed is no guide: the page may refuse it, and a browser follows each release with the cancel its
  // press's capture ends with (`lostpointercapture`), both before the board's change comes back (`drop.test.ts`).
  it.effect("says what a drop did: dropped where the board landed it, put back where it landed nothing", () =>
    run(Effect.gen(function*() {
      const { adapter, seen, SendKey, SendPointer } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      const selected = at(seen, { selection: ["cards/docs"] })
      /** The board once a drop of the card landed on `from`: a version on, the card selected. */
      const landed = (from: Read) => at(from, { selection: ["cards/docs"], version: from.state.version + 1 })
      s.shared(Seen, seen).shared(Seen, selected)
      assert.strictEqual(s.model.said, "Write the docs selected. Space picks it up.")
      s.shared(Seen, holding(seen, "cards/docs"))
      assert.strictEqual(
        s.model.said,
        "Holding Write the docs. Arrow keys choose a place, Space drops, Escape cancels."
      )
      s.shared(Seen, holding(seen, "cards/docs", "Into Done."))
      assert.strictEqual(s.model.said, "Into Done.")
      const one = landed(seen)
      s.shared(Seen, one)
      assert.strictEqual(s.model.said, "Write the docs dropped.")
      // The words stand while that part stays selected.
      s.shared(Seen, at(one, { width: 641 }))
      assert.strictEqual(s.model.said, "Write the docs dropped.")
      // A drop the page refused ends the drag at the version it was held at: put back, though the preview showed a move.
      s.shared(Seen, holding(one, "cards/docs", "Into Todo.")).shared(Seen, one)
      assert.strictEqual(s.model.said, "Write the docs put back.")
      // Let go as a browser lets go: the release, then the cancel its capture ends with, before the board's change
      // comes back. The drop landed: dropped.
      s.shared(Seen, holding(one, "cards/docs", "Into Done."))
      s.send(Msg.ReleasedPointer({ x: 332, y: 116, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Up", x: 332, y: 116, pointer: 1, seq: 1 }))
      s.resolve(SendPointer, Component.noop).send(Msg.CancelledPointer({ x: 332, y: 116, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Cancel", x: 332, y: 116, pointer: 1, seq: 2 }))
      s.resolve(SendPointer, Component.noop).shared(Seen, landed(one))
      assert.strictEqual(s.model.said, "Write the docs dropped.")
      // Escape: the board puts the part back, landing nothing.
      const two = landed(one)
      s.shared(Seen, holding(two, "cards/docs")).shared(Seen, holding(two, "cards/docs", "Into Done."))
      s.send(Msg.PressedKey({ key: "Escape", shift: false }))
      s.expectExact(SendKey.make({ key: "Escape", shift: false })).resolve(SendKey, Component.noop)
      s.shared(Seen, two)
      assert.strictEqual(s.model.said, "Write the docs put back.")
    })))

  it.effect("keeps the words other messages wrote while the same part stays selected", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* Story.make(View, { adapter, plugins: [] })
      const selected = at(seen, { selection: ["cards/docs"] })
      s.shared(Seen, seen).shared(Seen, selected).send(Msg.FocusedBoard())
      s.shared(Seen, at(selected, { width: 641 }))
      assert.strictEqual(s.model.said, "Arrow keys choose a part. Space picks it up.")
      s.shared(Seen, at(seen, { selection: ["cards/#1"] }))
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
      s.shared(Seen, seen).expectMount(gestures).keydown(app, "ArrowRight").expectDefaultPrevented()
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
      s.shared(Seen, seen).expectMount(gestures).expect(plane).toHaveAttribute("transform", false)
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
  // each wheel it reports goes to the board as it came, with Control or Command or without.
  it.effect("maps the box's measure, the wheels and a pinch to the board's inputs, its wheelBehavior to the mount", () =>
    run(Effect.gen(function*() {
      const { adapter, seen, ResizeBoard, SendWheel, SendPinch } = yield* kanbanBoard({
        camera: { wheelBehavior: "pan" }
      })
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).expectMount(TrackGestures({ wheelBehavior: "pan" }))
      s.mounted(TrackGestures, Gesture.Measured({ width: 500, sizes: {} }))
      s.expectExact(ResizeBoard.make({ width: 500, sizes: {} })).resolve(ResizeBoard, Component.noop)
      s.mounted(TrackGestures, Gesture.Wheel({ x: 3, y: 4, deltaX: 30, deltaY: 40, ctrl: false }))
      s.expectExact(SendWheel.make({ x: 3, y: 4, deltaX: 30, deltaY: 40, ctrl: false })).resolve(
        SendWheel,
        Component.noop
      )
      s.mounted(TrackGestures, Gesture.Wheel({ x: 3, y: 4, deltaX: 0, deltaY: -500, ctrl: true }))
      s.expectExact(SendWheel.make({ x: 3, y: 4, deltaX: 0, deltaY: -500, ctrl: true })).resolve(
        SendWheel,
        Component.noop
      )
      s.mounted(TrackGestures, Gesture.Pinch({ x: 3, y: 4, scale: 2 }))
      s.expectExact(SendPinch.make({ x: 3, y: 4, scale: 2 })).resolve(SendPinch, Component.noop)
      s.shared(Seen, at(seen, { camera: Camera.make({ zoom: 2 }) })).expect(status).toHaveText("Zoomed to 200%.")
    })))

  it.effect("says how the keys walk the board when Tab brings focus to it, only where a part moves", () =>
    run(Effect.gen(function*() {
      const { adapter, seen } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(View, { adapter, plugins: [] })
      s.shared(Seen, seen).expectMount(gestures).focus(app)
      s.expect(status).toHaveText("Arrow keys choose a part. Space picks it up.")
      const still = yield* kanbanBoard({ target: Draw.dragTarget(Kanban, { drag: (g) => g.stay }) })
      const t = yield* HtmlScene.make(View, { adapter: still.adapter, plugins: [] })
      t.shared(Seen, still.seen).expectMount(gestures).focus(app).expectIgnored().expect(status).toHaveText("")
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
