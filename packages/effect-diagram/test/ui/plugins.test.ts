/**
 * The board's view's own plugins (`BoardView.plugins`), each over a hand-made state its board's adapter shows: what it
 * draws, worked by hand, and what a reader's press on it does to the board. Each drawing's check also runs on a planted
 * mutant, a plugin with one plausible slip, which it must reject. And `make` draws the same over a board as over its
 * adapter.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Camera from "effect-diagram/Camera"
import type * as Draw from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import { Html, HtmlServer } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { placedAll } from "../../../board/src/ui/board/definition.ts"
import { guidesOf } from "../../../board/src/ui/board/plugins/snapGuides.ts"
import { chordOf } from "../../../board/src/ui/board/update.ts"
import { logged, mark } from "./log.ts"

/** Whether a test host's node is an element. */
const isElement = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Element")

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

const kanban = Kanban.guide.example as KanbanModel
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const play = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

type Plugin = BoardView.BoardPlugin<KanbanModel>
type State = Board.State<KanbanModel>

/** A page with nothing in it but a view. */
const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })

/**
 * The kanban board's view with one plugin, over its adapter showing a hand-made state: the board's own with `fields`,
 * its scene the one on screen. Answers the mounted page.
 */
const showing = (plugin: Plugin, fields: Partial<State>) =>
  Effect.gen(function*() {
    const board = yield* Board.make(Kanban, kanban, { width: 640 })
    const state: State = { ...(yield* SubscriptionRef.get(board.state)), ...fields }
    const adapter: Board.ViewAdapter<KanbanModel> = {
      ...board.viewAdapter,
      state: yield* SubscriptionRef.make(state),
      onScreen: () => state.scene,
      shown: () => Option.none()
    }
    const root = yield* TestHost.mount(page(BoardView.make(adapter, { plugins: [plugin] })), {})
    yield* TestHost.settle
    return root
  })

/** A check that must fail: on a planted mutant, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

/** An element's attributes, by name, in order. */
const attrs = (node: TestHost.TestNode | undefined, names: ReadonlyArray<string>) =>
  Array.map(names, (name) => (isElement(node) ? node.attrs[name] : undefined))
const BOX = ["x", "y", "width", "height"]

/** A page of boxes, each its own part, where `boxes` puts them. */
const pageOf = (boxes: Readonly<Record<string, Scene.Box>>) =>
  Scene.fromPage(Array.map(Record.toEntries(boxes), ([id, box]) => ({ id, viewport: box, document: box })), "document")

describe("plugins.zoomHud", () => {
  /** What the HUD says over a board whose camera stands at zoom 1.5. */
  const says150 = (plugin: Plugin) =>
    Effect.gen(function*() {
      const root = yield* showing(plugin, { camera: Camera.make({ x: 320, y: 100, zoom: 1.5 }) })
      expect(Locator.textOf(root.get(Locator.attr("data-ed-zoom-level")))).toBe("150%")
    })

  it.effect("says the camera's zoom in percent: 150% at 1.5", () =>
    play(Effect.gen(function*() {
      yield* says150(BoardView.plugins.zoomHud())
      // Planted: the HUD says the drawing's fit (its scale, 1 here) for the camera's zoom.
      const fitted: Plugin = {
        id: "zoomHud",
        toolbar: (h, adapter) =>
          h.output.attrs({ "data-ed-zoom-level": "" }).children(
            `${Math.round(adapter.state.value.scene.fit.scale * 100)}%`
          )
      }
      yield* rejects(says150(fitted))
    })))

  it.effect("steps the board's camera from its buttons as -, + and 0 do, and says each zoom", () =>
    play(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640, plugins: [BoardView.plugins.zoomHud()] })
      const level = () => Locator.textOf(t.page.get(Locator.attr("data-ed-zoom-level")))
      const step = (key: string) => t.click(Locator.attr("data-ed-zoom", key))
      expect([t.camera().zoom, level()]).toEqual([1, "100%"])
      // The camera's steps: 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4.
      const from = mark(t.page)
      yield* step("+")
      expect([t.camera().zoom, level(), t.said()]).toEqual([1.5, "150%", "Zoomed to 150%."])
      // The HUD's own message runs its Command, which sends the key to the board; the board says the zoom, and its
      // words come back to the view.
      expect(logged(t.page, from)).toEqual([
        "BoardZoomHud: PressedStep",
        "BoardZoomHud runs effect-diagram/BoardView/zoomHud/Step",
        "BoardView: Said"
      ])
      yield* step("+")
      expect([t.camera().zoom, level()]).toEqual([2, "200%"])
      yield* step("-")
      expect([t.camera().zoom, level()]).toEqual([1.5, "150%"])
      yield* step("0")
      // Three steps in one window: the last is said as it ends (`A11y.WINDOW_MS`).
      expect([t.camera().zoom, level(), t.said()]).toEqual([1, "100%", "Zoomed to 150%."])
      yield* t.frame(A11y.WINDOW_MS)
      expect(t.said()).toBe("Zoomed to 100%.")
    })))
})

describe("plugins.minimap", () => {
  /** Two parts on a page 400 by 300: `a` at its top left, `b` at its bottom right. */
  const scene = pageOf({ a: Scene.box(0, 0, 100, 50), b: Scene.box(300, 250, 100, 50) })
  const inMap = (locator: Locator.Locator) => locator.pipe(Locator.inside(Locator.attr("class", "ed-minimap")))

  /** The minimap over that page, the camera centred on (250, 100) at zoom 2. */
  const framed = (plugin: Plugin) =>
    Effect.gen(function*() {
      const root = yield* showing(plugin, { scene, camera: Camera.make({ x: 250, y: 100, zoom: 2 }) })
      // The whole page, small: its viewBox the page's, each part a box where the page has it.
      expect(attrs(root.get(Locator.attr("class", "ed-minimap")), ["viewBox"])).toEqual(["0 0 400 300"])
      expect(attrs(root.get(inMap(Locator.attr("data-ed-part", "b"))), BOX)).toEqual(["300", "250", "100", "50"])
      // The view's 400 by 300 at zoom 2 shows 200 by 150 of the page, centred on (250, 100): from (150, 25).
      expect(attrs(root.get(inMap(Locator.attr("data-ed-viewport"))), BOX)).toEqual(["150", "25", "200", "150"])
    })

  it.effect("draws the page small with the rectangle the camera shows: (150, 25), 200 by 150, at zoom 2", () =>
    play(Effect.gen(function*() {
      yield* framed(BoardView.plugins.minimap())
      // Planted: the rectangle starts at the camera's point, as the stage's camera reads it, not centred on it.
      const cornered: Plugin = {
        id: "minimap",
        overlay: (h, adapter) => {
          const { camera, scene } = adapter.state.value
          const at = (n: number) => Svg.num(n)
          return h.svg.attrs({ class: "ed-minimap", viewBox: `0 0 ${scene.width} ${scene.height}` }).children(
            h.rect.attrs({ "data-ed-part": "b", x: "300", y: "250", width: "100", height: "50" }),
            h.rect.attrs({
              "data-ed-viewport": "",
              x: at(camera.x),
              y: at(camera.y),
              width: at(scene.width / camera.zoom),
              height: at(scene.height / camera.zoom)
            })
          )
        }
      }
      yield* rejects(framed(cornered))
    })))

  it.effect("centres the camera where a press on it lands, its zoom kept, and holds it still while a part is held", () =>
    play(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640, plugins: [BoardView.plugins.minimap()] })
      const camera = () => [t.camera().x, t.camera().y, t.camera().zoom]
      yield* t.zoomKey("+")
      // A press at the scene's (100, 50), then the pointer carried to (140, 70): the camera follows it.
      const pressed = mark(t.page)
      yield* t.answer("TrackMinimap", { x: 100, y: 50 })
      expect(camera()).toEqual([100, 50, 1.5])
      // The camera moves at the zoom it had: the board says nothing.
      expect(logged(t.page, pressed)).toEqual([
        "BoardMinimap: PressedMap",
        "BoardMinimap runs effect-diagram/BoardView/minimap/Look"
      ])
      yield* t.answer("TrackMinimap", { x: 120, y: 60 }, { x: 140, y: 70 })
      expect(camera()).toEqual([140, 70, 1.5])
      // A card picked up from the keys: a press on the minimap leaves the camera where the drag's press found it.
      yield* t.key("ArrowRight")
      yield* t.key("Space")
      expect((yield* SubscriptionRef.get(t.board.state)).interaction._tag).toBe("Dragging")
      const held = mark(t.page)
      yield* t.answer("TrackMinimap", { x: 10, y: 10 })
      expect(camera()).toEqual([140, 70, 1.5])
      // The press is heard, and runs nothing.
      expect(logged(t.page, held)).toEqual(["BoardMinimap: PressedMap"])
    })))
})

describe("plugins.snapGuides", () => {
  /** `a` at (40, 120), 100 by 40, and `b` at (bx, 20), 70 by 30: their left edges line up when bx is 40, nothing else. */
  const preview = (bx: number) => pageOf({ a: Scene.box(40, 120, 100, 40), b: Scene.box(bx, 20, 70, 30) })

  /** A drag of `a` whose preview is `scene`, as hand-made as a preview can be. */
  const holdingA = (scene: Scene.Scene): State["interaction"] => {
    const preview: Drag.Preview<Draw.Choice> = {
      pointerSeq: 1,
      epoch: 0,
      matchId: "",
      choice: Option.none(),
      shown: Option.none(),
      continuous: false,
      scene,
      pointer: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      drawn: 1,
      states: 1,
      settled: true
    }
    return { _tag: "Dragging", part: "a", preview }
  }

  /** The guides drawn while `a` is held over `preview(bx)`, the camera at `zoom`: each line's ends. */
  const guides = (plugin: Plugin, bx: number, zoom: number) =>
    Effect.gen(function*() {
      const scene = preview(bx)
      const camera = Camera.make({ x: scene.width / 2, y: scene.height / 2, zoom })
      const root = yield* showing(plugin, { scene, camera, selection: [], interaction: holdingA(scene) })
      return Array.map(root.all(Locator.attr("data-ed-guide")), (line) => attrs(line, ["x1", "y1", "x2", "y2"]))
    })

  const linesUp = (plugin: Plugin) =>
    Effect.gen(function*() {
      // The left edges at x 40: one line down it over both boxes, from b's top (20) to a's bottom (160).
      expect(yield* guides(plugin, 40, 1)).toEqual([["40", "20", "40", "160"]])
      // b 0.4 to the right is within half a screen px at zoom 1: the line is b's.
      expect(yield* guides(plugin, 40.4, 1)).toEqual([["40.4", "20", "40.4", "160"]])
      // At zoom 2 the same 0.4 is 0.8 screen px: no line.
      expect(yield* guides(plugin, 40.4, 2)).toEqual([])
      // b at 60 lines up with nothing of a's (60, 95 and 130 across against 40, 90 and 140).
      expect(yield* guides(plugin, 60, 1)).toEqual([])
    })

  it.effect("draws a line where the held part's preview lines up with another part, within half a screen px", () =>
    play(Effect.gen(function*() {
      yield* linesUp(BoardView.plugins.snapGuides())
      // Planted: the guides are found within half the scene's unit, whatever the camera's zoom.
      const unzoomed: Plugin = {
        id: "snapGuides",
        overlay: (h, adapter) => {
          const { interaction } = adapter.state.value
          const found = isDragging(interaction) ? guidesOf(interaction.preview.scene, interaction.part, 1) : []
          return h.svg.children(Array.map(found, (g) =>
            h.line.attrs({
              "data-ed-guide": g.axis,
              x1: Svg.num(g.at),
              y1: Svg.num(g.from),
              x2: Svg.num(g.at),
              y2: Svg.num(g.to)
            })))
        }
      }
      yield* rejects(linesUp(unzoomed))
    })))
})

describe("BoardView.make", () => {
  const html = (view: (h: Html.H<never>) => View.Content<never>) =>
    Effect.map(HtmlServer.renderToHtml(page(view), {}, { budget: 0 }), (r) => r.html)

  it.effect("draws the same over a board as over its view adapter, its plugins too", () =>
    play(Effect.gen(function*() {
      const board = yield* Board.make(Kanban, kanban, { width: 640 })
      const plugins: ReadonlyArray<Plugin> = [BoardView.plugins.zoomHud(), BoardView.plugins.minimap()]
      const over = yield* html(BoardView.make(board, { plugins }))
      expect(yield* html(BoardView.make(board.viewAdapter, { plugins }))).toBe(over)
      // What it compares is the board drawn: a card, the HUD's zoom and the minimap's rectangle.
      const missing = Array.filter(
        [`data-mark="cards/docs"`, "data-ed-zoom-level", "data-ed-viewport"],
        (s) => !String.includes(s)(over)
      )
      expect(missing).toEqual([])
      // Another board's adapter draws otherwise: the comparison can fail.
      const narrow = yield* Board.make(Kanban, kanban, { width: 400 })
      expect(yield* html(BoardView.make(narrow.viewAdapter, { plugins }))).not.toBe(over)
    })))

  /**
   * L6: a view that calls `make` on every render, its plugins made again each time, places them once: the same placed
   * array for the same adapter and plugins (each by its id and members), so the chord Command memo (`chordOf`) hits.
   * Another adapter, or another plugin made with its own arguments, is placed anew.
   */
  it.effect("places the same plugins over the same adapter once, made again or not", () =>
    play(Effect.gen(function*() {
      const board = yield* Board.make(Kanban, kanban, { width: 640 })
      const fresh = (): ReadonlyArray<Plugin> => [
        BoardView.plugins.zoomHud(),
        BoardView.plugins.minimap(),
        BoardView.plugins.snapGuides()
      ]
      const placed = placedAll(board.viewAdapter, fresh())
      expect(placedAll(board.viewAdapter, fresh())).toBe(placed)
      expect(chordOf(placedAll(board.viewAdapter, fresh()))).toBe(chordOf(placed))
      expect(placedAll(board.viewAdapter, [])).not.toBe(placed)
      const narrow = yield* Board.make(Kanban, kanban, { width: 400 })
      expect(placedAll(narrow.viewAdapter, fresh())).not.toBe(placed)
      const built = (): ReadonlyArray<Plugin> => [BoardView.plugins.build({ step: 100 })]
      expect(placedAll(board.viewAdapter, built())).not.toBe(placedAll(board.viewAdapter, built()))
      const kept = built()
      expect(placedAll(board.viewAdapter, kept)).toBe(placedAll(board.viewAdapter, kept))
    })))
})
