/**
 * The live board's component with no runtime: Stories drive its `update` with messages, Scenes drive its view, and a
 * Play's log replayed through `update` (`Story.fromLog`) checks that `update` reads nothing but the Model, the props
 * and the message. The session's facts reach `update` in `ChangedBoard`, and a press names the part it hit.
 */
import { assert, describe, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Camera from "effect-diagram/Camera"
import * as Draw from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { build, copy, zoom } from "effect-diagram/ui"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlScene, TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, Story, TestHost } from "effect/ui/testing"
import { pressedAt } from "../../../board/src/internal/board/board.ts"
import { DiagramBoard } from "../../../board/src/ui/board/component.ts"
import { Gesture, TrackGestures, TrackZoomGestures } from "../../../board/src/ui/board/gestures.ts"
import { DiagramBoardMessage } from "../../../board/src/ui/board/messages.ts"
import { commandsOf, copyPictureOf } from "../../../board/src/ui/board/update.ts"

const kanban = Kanban.guide.example as KanbanModel
const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Text.layerBuiltin))
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const play = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

/** A kanban board, 640 wide, and its Commands. */
const kanbanBoard = (options?: Board.Options<KanbanModel>) =>
  Effect.map(Board.make(Kanban, kanban, { width: 640, ...options }), (board) => ({ board, ...commandsOf(board) }))

/** What the session says at a change, a 400 by 300 scene with nothing selected unless `fields` says otherwise. */
const changed = (
  fields: Partial<Omit<Extract<DiagramBoardMessage, { _tag: "ChangedBoard" }>, "_tag">> = {}
) => DiagramBoardMessage.ChangedBoard({ said: "", width: 400, height: 300, ...fields })

const app = HtmlLocator.role("application")
const status = HtmlLocator.role("status")
const svg = Locator.tag("svg")
const middleOf = (scene: Scene.Scene, part: string) => {
  const b = Scene.bounds(Scene.ofPart(scene, part))
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
/** A point of the drawing a press finds no part at: the first on a 4 px grid. */
const groundOf = (scene: Scene.Scene) => {
  for (let y = 0; y <= scene.height; y += 4) {
    for (let x = 0; x <= scene.width; x += 4) if (pressedAt(scene, { x, y }) === undefined) return { x, y }
  }
  throw new Error("no ground")
}

describe("DiagramBoard's update, in Stories", () => {
  it.effect("pans a board that zooms from a press on its ground, and sends a press on a part to the session", () =>
    run(Effect.gen(function*() {
      const { board, SendPointer } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board, zoom })
      // The ground: a pan starts, and the press still goes to the session.
      s.send(changed()).send(DiagramBoardMessage.PressedPointer({ x: 10, y: 10, pointer: 1 }))
      s.expectExact(SendPointer.make({ phase: "Down", x: 10, y: 10, pointer: 1 })).resolve(SendPointer, Component.noop)
      assert.deepStrictEqual(s.model.pan, { x: 10, y: 10, pointer: 1 })
      // That pointer's moves move the view, bounded by the scene's size, and go nowhere else.
      s.send(DiagramBoardMessage.MovedPointer({ x: 30, y: 20, pointer: 1 })).expectNone()
      assert.deepStrictEqual(s.model.zoom, { scale: 1, x: 20, y: 10 })
      s.send(DiagramBoardMessage.MovedPointer({ x: 2000, y: 20, pointer: 1 }))
      assert.strictEqual(s.model.zoom.x, 300)
      s.send(DiagramBoardMessage.ReleasedPointer({ x: 2000, y: 20, pointer: 1 })).resolve(SendPointer, Component.noop)
      assert.isUndefined(s.model.pan)
      // A press on a part: no pan, and its move goes to the session, through the zoom.
      s.send(DiagramBoardMessage.PressedPointer({ x: 330, y: 10, pointer: 2, part: "cards/docs" }))
      s.expectExact(SendPointer.make({ phase: "Down", x: 30, y: 0, pointer: 2 })).resolve(SendPointer, Component.noop)
      s.send(DiagramBoardMessage.MovedPointer({ x: 370, y: 10, pointer: 2 }))
      s.expectExact(SendPointer.make({ phase: "Move", x: 70, y: 0, pointer: 2 })).resolve(SendPointer, Component.noop)
      assert.isUndefined(s.model.pan)
      assert.strictEqual(s.model.zoom.x, 300)
    })))

  it.effect("leaves the ground to the session on a board that doesn't zoom", () =>
    run(Effect.gen(function*() {
      const { board, SendPointer } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board })
      s.send(changed()).send(DiagramBoardMessage.PressedPointer({ x: 10, y: 10, pointer: 1 }))
      s.resolve(SendPointer, Component.noop).send(DiagramBoardMessage.MovedPointer({ x: 30, y: 20, pointer: 1 }))
      s.resolve(SendPointer, Component.noop).send(DiagramBoardMessage.RequestedZoom({ by: 2, x: 0, y: 0 }))
      assert.isUndefined(s.model.pan)
      assert.deepStrictEqual(s.model.zoom, { x: 0, y: 0, scale: 1 })
    })))

  it.effect("zooms by a request about its point, from 1 to 8 times, and says each new percentage", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board, zoom })
      // Before the session's first change the scene's size is unknown, and nothing zooms.
      s.send(DiagramBoardMessage.RequestedZoom({ by: 1.25, x: 200, y: 150 }))
      assert.deepStrictEqual(s.model.zoom, { x: 0, y: 0, scale: 1 })
      s.send(changed()).send(DiagramBoardMessage.RequestedZoom({ by: 1.25, x: 200, y: 150 }))
      assert.deepStrictEqual([s.model.zoom.scale, s.model.said], [1.25, "Zoomed to 125%."])
      s.send(DiagramBoardMessage.RequestedZoom({ by: 100, x: 200, y: 150 }))
      assert.deepStrictEqual([s.model.zoom.scale, s.model.said], [8, "Zoomed to 800%."])
      s.send(DiagramBoardMessage.RequestedZoomReset())
      assert.deepStrictEqual([s.model.zoom, s.model.said], [{ x: 0, y: 0, scale: 1 }, "Zoomed to 100%."])
    })))

  it.effect("says where a held part went: dropped where it lands, or put back by Escape", () =>
    run(Effect.gen(function*() {
      const { board, SendKey } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board })
      const holding = "Holding Write the docs. Arrow keys choose a place, Space drops, Escape cancels."
      const selected = { selected: "cards/docs", said: "Write the docs selected. Space picks it up." }
      s.send(changed(selected)).send(changed({ said: holding }))
      s.send(changed({ lands: "Into Done.", said: "Into Done." }))
      assert.strictEqual(s.model.said, "Into Done.")
      s.send(changed({ ...selected, dropped: "Write the docs" }))
      assert.strictEqual(s.model.said, "Write the docs dropped.")
      // The words stand while that part stays selected.
      s.send(changed(selected))
      assert.strictEqual(s.model.said, "Write the docs dropped.")
      // Escape forgets where it would land, so the part goes back.
      s.send(changed({ said: holding })).send(changed({ lands: "Into Done.", said: "Into Done." }))
      s.send(DiagramBoardMessage.PressedKey({ key: "Escape", shift: false }))
      s.expectExact(SendKey.make({ key: "Escape", shift: false })).resolve(SendKey, Component.noop)
      s.send(changed({ ...selected, dropped: "Write the docs" }))
      assert.strictEqual(s.model.said, "Write the docs put back.")
    })))

  it.effect("keeps the words other messages wrote while the same part stays selected", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board, zoom })
      const selected = { selected: "cards/docs", said: "Write the docs selected. Space picks it up." }
      s.send(changed(selected)).send(DiagramBoardMessage.RequestedZoom({ by: 2, x: 0, y: 0 })).send(changed(selected))
      assert.strictEqual(s.model.said, "Zoomed to 200%.")
      s.send(changed({ selected: "cards/#1", said: "Fix the bug selected. Space picks it up." }))
      assert.strictEqual(s.model.said, "Fix the bug selected. Space picks it up.")
    })))

  it.effect("walks a build frame by frame for its length, and a reader's press ends it", () =>
    run(Effect.gen(function*() {
      const { board, SendPointer } = yield* kanbanBoard()
      const s = yield* Story.make(DiagramBoard, { board, build: build() })
      assert.deepStrictEqual([s.model.walk, s.subscriptions.length], [0, 2])
      s.send(changed({ length: 100 })).send(DiagramBoardMessage.TickedFrame({ delta: 40 }))
      assert.strictEqual(s.model.walk, 40)
      // A frame counts 100 ms at most, and the walk ends at the build's length, and the frames with it.
      s.send(DiagramBoardMessage.TickedFrame({ delta: 500 }))
      assert.deepStrictEqual([s.model.walk, s.subscriptions.length], [undefined, 1])
      const t = yield* Story.make(DiagramBoard, { board, build: build() })
      t.send(changed({ length: 100 })).send(DiagramBoardMessage.PressedPointer({ x: 1, y: 1, pointer: 1 }))
      t.resolve(SendPointer, Component.noop)
      assert.isUndefined(t.model.walk)
    })))

  it.effect("copies on the shortcut only with the copy feature, and says how it went", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanbanBoard()
      const without = yield* Story.make(DiagramBoard, { board })
      without.send(DiagramBoardMessage.PressedCopyShortcut()).expectNone()
      const png = copy(() => Effect.succeed(new Uint8Array()))
      const CopyPicture = copyPictureOf(board, png)!
      const s = yield* Story.make(DiagramBoard, { board, copy: png, scheme: "dark" })
      s.send(DiagramBoardMessage.PressedCopyShortcut()).expectExact(CopyPicture.make({ scheme: "dark" }))
      s.resolve(CopyPicture, DiagramBoardMessage.SucceededCopyPicture())
      assert.strictEqual(s.model.said, "Picture copied.")
      s.send(DiagramBoardMessage.PressedCopyShortcut())
      s.resolve(CopyPicture, DiagramBoardMessage.FailedCopyPicture({ reason: "no room." }))
      assert.strictEqual(s.model.said, "Couldn't copy the picture: no room.")
    })))
})

describe("DiagramBoard's view, in Scenes", () => {
  it.effect("sends the board's keys to the session, and leaves Tab and keys it doesn't take to the browser", () =>
    run(Effect.gen(function*() {
      const { board, SendKey } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(DiagramBoard, { board })
      s.expectMount(TrackGestures()).keydown(app, "ArrowRight").expectDefaultPrevented()
      s.expectExact(SendKey.make({ key: "ArrowRight", shift: false })).resolve(SendKey, Component.noop)
      s.keydown(app, " ", { shift: true }).expectExact(SendKey.make({ key: "Space", shift: true }))
      s.resolve(SendKey, Component.noop).keydown(app, "Tab").expectIgnored()
      // Without the zoom and copy features, their keys stay the page's.
      s.keydown(app, "+").expectIgnored().keydown(app, "c", { ctrl: true }).expectIgnored()
    })))

  it.effect("names the part a press hit on the scene on screen, through the zoom: the ground pans, a part doesn't", () =>
    run(Effect.gen(function*() {
      const { board, SendPointer } = yield* kanbanBoard()
      const scene = (yield* SubscriptionRef.get(board.state)).scene
      const s = yield* HtmlScene.make(DiagramBoard, { board, zoom })
      const [changes = ""] = s.expectMount(TrackZoomGestures()).subscriptions
      s.subscription(changes, changed({ width: scene.width, height: scene.height }))
      s.expect(svg).toHaveAttribute("data-zoom", "1 0 0")
      const ground = groundOf(scene)
      s.mounted(TrackZoomGestures, Gesture.Down({ ...ground, pointer: 1 })).resolve(SendPointer, Component.noop)
      s.mounted(TrackZoomGestures, Gesture.Move({ x: ground.x + 20, y: ground.y + 10, pointer: 1 }))
      s.expect(svg).toHaveAttribute("data-zoom", "1 20 10")
      s.mounted(TrackZoomGestures, Gesture.Up({ x: ground.x + 20, y: ground.y + 10, pointer: 1 }))
      s.resolve(SendPointer, Component.noop)
      // The card is drawn 20 and 10 units over: a press there finds it, and its move goes to the session, through the
      // zoom.
      const card = middleOf(scene, "cards/docs")
      const [down, move] = [{ x: card.x + 20, y: card.y + 10 }, { x: card.x + 60, y: card.y + 10 }]
      const unzoomed = (at: Scene.Point) => Camera.fromSpace({ x: 20, y: 10, scale: 1, rotate: 0 }, at)
      s.mounted(TrackZoomGestures, Gesture.Down({ ...down, pointer: 2 }))
      s.expectExact(SendPointer.make({ phase: "Down", ...unzoomed(down), pointer: 2 })).resolve(
        SendPointer,
        Component.noop
      )
      s.mounted(TrackZoomGestures, Gesture.Move({ ...move, pointer: 2 }))
      s.expectExact(SendPointer.make({ phase: "Move", ...unzoomed(move), pointer: 2 }))
      s.resolve(SendPointer, Component.noop).expect(svg).toHaveAttribute("data-zoom", "1 20 10")
    })))

  it.effect("maps the box's measure and a zoom gesture to the board's messages", () =>
    run(Effect.gen(function*() {
      const { board, ResizeBoard } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(DiagramBoard, { board, zoom })
      s.expectMount(TrackZoomGestures()).mounted(TrackZoomGestures, Gesture.Measured({ width: 500, sizes: {} }))
      const [changes = ""] = s.expectExact(ResizeBoard.make({ width: 500, sizes: {} })).subscriptions
      s.resolve(ResizeBoard, Component.noop).subscription(changes, changed())
      s.mounted(TrackZoomGestures, Gesture.Zoom({ by: 2, x: 0, y: 0 }))
      s.expect(svg).toHaveAttribute("data-zoom", "2 0 0").expect(status).toHaveText("Zoomed to 200%.")
    })))

  it.effect("says how the keys walk the board when Tab brings focus to it, only where a part moves", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanbanBoard()
      const s = yield* HtmlScene.make(DiagramBoard, { board })
      s.expectMount(TrackGestures()).focus(app)
      s.expect(status).toHaveText("Arrow keys choose a part. Space picks it up.")
      const still = yield* kanbanBoard({ target: Draw.dragTarget(Kanban, { drag: (g) => g.stay }) })
      const t = yield* HtmlScene.make(DiagramBoard, { board: still.board })
      t.expectMount(TrackGestures()).focus(app).expectIgnored().expect(status).toHaveText("")
    })))
})

describe("DiagramBoard's update replays a Play's log", () => {
  it.effect("reads nothing but its arguments: a log of presses, drags, keys and zooms replays with no divergence", () =>
    play(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640, zoom })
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
      yield* t.drag(groundOf(scene), { x: 0, y: 0 })
      yield* t.zoomKey("0")
      const host = yield* TestHost.TestHost
      const replay = Story.fromLog(DiagramBoard, host.log.entries())
      assert.isUndefined(replay.divergence)
      assert.isAbove(replay.replayed, 20)
      assert.strictEqual(replay.model.said, t.said())
    })))
})
