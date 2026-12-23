// @vitest-environment happy-dom
/**
 * The part a drag holds, as a reader sees it on the board mid-drag: driven through `TestBoard`, the pointer's press and
 * moves sent as the view's gesture mount sends them, and not yet released. The catalog builds each type's drag with
 * `Drag.withFloating`, "the grabbed part drawn at the pointer over the state behind it, so it never leaves the
 * pointer". A page built in Chrome found it broken twice: a Kanban card dragged over the next card drawn under it, and
 * a mind map's topic carried up past the top of its short drawing cut off at the drawing's edge.
 *
 * A drawing paints its marks in their order, the scene's (`Scene.nested`), so the held part shows over the state
 * behind it only where its marks come after every other mark. The preview's scene kept them where they were in the
 * scene's order (drag's `view.ts`, `placedOf`, moved the part's marks to the pointer in place, `shift`); it draws them
 * after every other mark now (m2-drag's, M2).
 *
 * The pointer can carry the held part past the scene's frame, which the drawing's `viewBox` shows. A browser cuts what
 * leaves an element whose `overflow` is not `visible` (an `svg` in a page by its own style sheet's rule), so the part
 * shows whole only where nothing between it and the page cuts: read from the cascade, the view's markup copied into
 * happy-dom with the browser's rule for an `svg`, as happy-dom has none. A zoomed drawing is a window onto the scene,
 * cut at its frame.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import type { Model_ as MindModel } from "effect-diagram/types/mindmap"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

/** The test host's nodes' guards. */
const { $is: isNode } = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>()
const isElement = /*#__PURE__*/ isNode("Element")
const isTextNode = /*#__PURE__*/ isNode("Text")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

/** The page's Kanban: three columns, the first two with two cards each. */
const release = {
  columns: [{ id: "todo", name: "Backlog" }, { id: "doing", name: "In progress" }, { id: "done", name: "Done" }],
  cards: [
    { id: "share", name: "Share link", column: "todo" },
    { id: "export", name: "Export PNG", column: "todo" },
    { id: "dark", name: "Dark mode", column: "doing" },
    { id: "keys", name: "Keyboard drag", column: "doing" },
    { id: "import", name: "Mermaid import", column: "done" }
  ]
} as KanbanModel

/** A press at `from`, then `steps` moves to `to`, a frame after each, as a hand drags: the part stays held. */
const hold = <M>(t: TestBoard.TestBoard<M>, from: Scene.Point, to: Scene.Point, steps: number) =>
  Effect.gen(function*() {
    yield* t.answer(TrackGestures.name, Gesture.Down({ ...from, pointer: 1 }))
    for (let i = 1; i <= steps; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }
      yield* t.answer(TrackGestures.name, Gesture.Move({ ...at, pointer: 1 }))
      yield* t.frame(16)
    }
  })

/** The scene the board shows while the drag goes on: its preview's. */
const previewOf = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.flatMap(SubscriptionRef.get(t.board.state), (s) =>
    isDragging(s.interaction)
      ? Effect.succeed({ part: s.interaction.part, scene: s.interaction.preview.scene })
      : Effect.die(new Error(`nothing is held: ${s.interaction._tag}`)))

const boxOf = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))

/** The drawing's marks in the order it paints them (its `svg`'s, in document order), each held or not. */
const painted = <M>(t: TestBoard.TestBoard<M>) => {
  const out: Array<{ readonly id: string; readonly held: boolean }> = []
  const walk = (n: TestHost.TestNode) => {
    if (!isElement(n)) return
    const id = n.attrs["data-mark"]
    if (id !== undefined) out.push({ id, held: n.attrs["data-state"] === "dragging" })
    for (const c of n.children) walk(c)
  }
  const drawing = t.page.query(Locator.and(Locator.tag("svg"), Locator.attr("class", "ed-root")))
  if (drawing !== undefined) walk(drawing)
  return out
}

/** Over the state behind it: some mark is held, and every mark painted after the first held one is held too. */
const onTop = (order: ReadonlyArray<{ readonly held: boolean }>) => {
  return Option.match(Array.findFirstIndex(order, (m) => m.held), {
    onNone: () => false,
    onSome: (first) => Array.every(Array.drop(order, first), (m) => m.held)
  })
}

/**
 * Share link (192 x 36 at (32, 76), its middle (128, 94)) is pressed at its middle and carried 24 px down in four moves:
 * the preview, still the start's, draws it at the pointer, its box from y 100 to 136, over Export PNG's, still at y 120
 * to 156: 16 px of the two overlap.
 */
const overExport = Effect.gen(function*() {
  const t = yield* TestBoard.make(Kanban)(release, { width: 640 })
  yield* hold(t, { x: 128, y: 94 }, { x: 128, y: 118 }, 4)
  return { t, preview: yield* previewOf(t) }
})

describe("the held part, over the state behind it", () => {
  it.effect("the case: a Kanban card carried down over the next card, which the preview leaves where it was", () =>
    run(Effect.gen(function*() {
      const { preview, t } = yield* overExport
      expect(preview.part).toBe("cards/share")
      expect([boxOf(preview.scene, "cards/share"), boxOf(preview.scene, "cards/export")]).toEqual([
        { x: 32, y: 100, width: 192, height: 36 },
        { x: 32, y: 120, width: 192, height: 36 }
      ])
      // The card's marks are the ones the drawing marks held, and the check tells a held part on top from one under.
      expect(Array.map(Array.filter(painted(t), (m) => m.held), (m) => m.id)).toEqual([
        "cards/share#box",
        "cards/share"
      ])
      expect([onTop([]), onTop([{ held: true }, { held: false }]), onTop([{ held: false }, { held: true }])]).toEqual(
        [false, false, true]
      )
    })))

  // Drawn under Export PNG while the preview's scene kept the card's marks before Export PNG's (`placedOf` in drag's
  // `view.ts` moved a floating part's marks in place). m2-drag's, M2: the part on the pointer goes last in the scene.
  it.effect("a Kanban card carried over the next card is painted over it, after every other mark", () =>
    run(Effect.gen(function*() {
      const { t } = yield* overExport
      expect(onTop(painted(t))).toBe(true)
    })))
})

/** The page's mind map, as its Mermaid reads: Launch, with People (and Hire two engineers), Budget, Dates (and Beta). */
const launchPlan = {
  nodes: [
    { id: "launch", label: "Launch", shape: "circle" },
    { id: "people", label: "People", parent: "launch", shape: "rounded" },
    { id: "hire", label: "Hire two engineers", parent: "people", shape: "rounded" },
    { id: "budget", label: "Budget", parent: "launch", shape: "rounded" },
    { id: "dates", label: "Dates", parent: "launch", shape: "rounded" },
    { id: "beta", label: "Beta in May", parent: "dates", shape: "rounded" }
  ]
} as MindModel

const escaped = (s: string) =>
  String.replaceAll(String.replaceAll(String.replaceAll(s, "&", "&amp;"), "<", "&lt;"), "\"", "&quot;")
const htmlOf = (n: TestHost.TestNode): string =>
  isTextNode(n)
    ? escaped(n.text)
    : `<${n.tag}${Array.join(Array.map(Record.toEntries(n.attrs), ([k, v]) => ` ${k}="${escaped(v)}"`), "")}>${
      Array.join(Array.map(n.children, htmlOf), "")
    }</${n.tag}>`

/** A browser's own rule for an `svg` in a page (SVG 2's user agent style sheet): it cuts what leaves its viewport. */
const UA_SVG = "svg:not(:root){overflow:hidden}"

/** The view's markup as a page, in happy-dom, a planted change to it made before the first read. */
const pageOf = <M>(t: TestBoard.TestBoard<M>, plant?: (doc: Document) => void) => {
  const body = Array.join(Array.map(t.page.container.children, htmlOf), "")
  const doc = new DOMParser().parseFromString(
    `<!doctype html><html><head><style>${UA_SVG}</style></head><body>${body}</body></html>`,
    "text/html"
  )
  plant?.(doc)
  return doc
}

/** Each element from the held part's first mark up to the page that cuts what leaves it, by tag and class. */
const cutters = (doc: Document) => {
  const win = doc.defaultView
  const held = doc.querySelector("[data-state=\"dragging\"]")
  if (win === null || held === null) return ["nothing held"]
  const out: Array<string> = []
  for (let at = held.parentElement; at !== null && at !== doc.documentElement; at = at.parentElement) {
    const style = win.getComputedStyle(at)
    const values = Array.map(["overflow", "overflow-x", "overflow-y"], (p) => String.trim(style.getPropertyValue(p)))
    if (Array.some(values, (v) => v !== "" && v !== "visible")) out.push(`${at.localName}.${at.getAttribute("class")}`)
  }
  return out
}

/** The planted changes the check must reject, one for each element between the held part and the page. */
const plants: ReadonlyArray<readonly [string, (doc: Document) => void]> = [
  ["the drawing's own overflow left to the browser's rule", (doc) => {
    for (const e of doc.querySelectorAll<SVGElement>("svg.ed-root")) e.style.removeProperty("overflow")
  }],
  ["the plane cutting at its edge", (doc) => {
    for (const e of doc.querySelectorAll<HTMLElement>(".ed-plane")) e.style.setProperty("overflow", "hidden")
  }],
  ["the box a scroller", (doc) => {
    for (const e of doc.querySelectorAll<HTMLElement>(".ed-board")) e.style.setProperty("overflow-x", "auto")
  }]
]

/**
 * The page's mind map on a board 1280 px wide: the two-sided form, 621 x 117 at scale 1, so the camera's home draws the
 * scene's px as the view's. Beta in May is pressed at its middle and carried in eight moves to 4 px under the
 * drawing's top: kept at the press's offset from the pointer, its box's top is half its height, 16 px, over it, so 12
 * px over the frame.
 */
const pastTheTop = Effect.gen(function*() {
  const t = yield* TestBoard.make(Mindmap)(launchPlan, { width: 1280 })
  const start = boxOf((yield* SubscriptionRef.get(t.board.state)).scene, "nodes/beta")
  const middle = { x: start.x + start.width / 2, y: start.y + start.height / 2 }
  yield* hold(t, middle, { x: middle.x, y: 4 }, 8)
  return { t, start, preview: yield* previewOf(t) }
})

describe("the held part, whole past the drawing's edge", () => {
  it.effect("the case: a topic carried 12 px over the top of a mind map 117 px tall", () =>
    run(Effect.gen(function*() {
      const { preview, start, t } = yield* pastTheTop
      expect([preview.part, t.svg()["viewBox"]]).toEqual(["nodes/beta", "0 0 621 117"])
      expect(boxOf(preview.scene, "nodes/beta")).toEqual({ ...start, y: 4 - start.height / 2 })
      expect(4 - start.height / 2).toBe(-12)
    })))

  it.effect("a topic carried past the top of the drawing is cut by nothing between it and the page", () =>
    run(Effect.gen(function*() {
      const { t } = yield* pastTheTop
      expect(cutters(pageOf(t))).toEqual([])
      // Each element between the part and the page, made to cut, is caught.
      for (const [name, plant] of plants) {
        expect({ name, caught: cutters(pageOf(t, plant)).length > 0 }).toEqual({ name, caught: true })
      }
    })))

  it.effect("zoomed in, a held topic is cut at the drawing's frame, a window onto the scene", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Mindmap)(launchPlan, { width: 1280 })
      yield* t.zoomKey("+")
      // Zoomed 1.5 about the middle (310.5, 58.5): Dates' middle (191.5, 58.5) shows at (132, 58.5).
      expect(t.camera()).toMatchObject({ x: 310.5, y: 58.5, zoom: 1.5 })
      expect(boxOf((yield* SubscriptionRef.get(t.board.state)).scene, "nodes/dates")).toEqual({
        x: 141,
        y: 42.5,
        width: 101,
        height: 32
      })
      yield* hold(t, { x: 132, y: 58.5 }, { x: 132, y: 4 }, 8)
      expect((yield* previewOf(t)).part).toBe("nodes/dates")
      expect(cutters(pageOf(t))).toEqual(["svg.ed-root", "div.ed-plane", "div.ed-board"])
    })))
})
