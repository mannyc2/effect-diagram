/**
 * The views' kept features (PLAN step notes, s1 RESULTS section 6, by today's numbers), each driven through
 * `TestBoard` as a hand drives the view (`BoardView.make`, its plugins), time on the TestClock. Each test names today's
 * test it follows.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import { Pie } from "effect-diagram/types/pie"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { branching } from "../drag-models.ts"
import { isPng, rasterizer, sizeOf } from "../host.ts"
import { isPath } from "../tags.ts"
import { logged, mark } from "./log.ts"

/** Whether a test host's node is an element. */
const isElement = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Element")

const kanban = Kanban.guide.example as Kanban
const flow = Flowchart.guide.example as Flowchart
const pie = Pie.guide.example as Pie
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const state = <M>(t: TestBoard.TestBoard<M>) => SubscriptionRef.get(t.board.state)
const boxOf = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))
const markBox = (scene: Scene.Scene, id: string) => Scene.bounds(Array.filter(scene.marks, (m) => m.id === id))
/** A point of the drawing that presses `part`: the first on a 4 px grid over its box. */
const pointOn = (scene: Scene.Scene, part: string) => {
  const b = boxOf(scene, part)
  for (let y = b.y; y <= b.y + b.height; y += 4) {
    for (let x = b.x; x <= b.x + b.width; x += 4) {
      if (Option.getOrUndefined(Scene.hit(scene, { x, y }))?.part === part) return { x, y }
    }
  }
  throw new Error(`no point presses ${part}`)
}
const middleOf = <M>(t: TestBoard.TestBoard<M>, part: string) =>
  Effect.map(state(t), (s) => {
    const b = boxOf(s.scene, part)
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
const opacity = <M>(t: TestBoard.TestBoard<M>, id: string) => globalThis.Number(t.marks().get(id)?.["opacity"] ?? 1)
const frames = <M>(t: TestBoard.TestBoard<M>, n: number, delta = 16) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* t.frame(delta)
  })

describe("TestBoard", () => {
  // The gate: a board driven with no browser, every input through what the view's mount tells it with.
  it.effect("drives a board with no browser: a press selects a card, a drag drops it in Done", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      const card = yield* middleOf(t, "cards/docs")
      const pressed = mark(t.page)
      yield* t.press(card)
      expect((yield* state(t)).selection).toEqual(["cards/docs"])
      // The pointer goes straight to the board, with no message of the view's; what the board says of the card it
      // selected comes back, heard as the region's words.
      expect(logged(t.page, pressed)).toEqual(["BoardView: Said"])
      expect(t.marks().get("cards/docs#box")?.["data-state"]).toBe("selected")
      expect(t.said()).toBe("Write the docs selected. Space picks it up.")
      const done = yield* middleOf(t, "columns/done")
      yield* t.drag(card, { x: done.x, y: card.y })
      yield* frames(t, 30)
      const s = yield* state(t)
      expect(Option.getOrUndefined(Array.findFirst(s.model.cards, (c) => c.id === "docs"))?.column).toBe("done")
      expect(globalThis.Number(t.marks().get("cards/docs#box")?.["x"])).toBe(markBox(s.scene, "cards/docs#box").x)
      // The keys reach the board through the board's box.
      const escaped = mark(t.page)
      yield* t.key("Escape")
      expect((yield* state(t)).selection).toEqual([])
      // Nothing selected says nothing where presses don't pin: no words come back.
      expect(logged(t.page, escaped)).toEqual([])
    })))

  // Feature 75 (today's EffectUiProps:79): a page's change plays from the scene shown to the new one.
  it.effect("plays a page's change from the scene on screen to the new one, frame by frame", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      const from = globalThis.Number(t.marks().get("cards/docs#box")?.["x"])
      yield* t.board.edit([{ op: "replace", path: "/cards/docs/column", value: "done" }])
      yield* t.frame()
      const to = markBox((yield* state(t)).scene, "cards/docs#box").x
      const xs: Array<number> = []
      for (let i = 0; i < 20; i++) {
        yield* t.frame()
        xs.push(globalThis.Number(t.marks().get("cards/docs#box")?.["x"]))
      }
      expect(Array.some(xs, (x) => x > from && x < to)).toBe(true)
      expect(xs.at(-1)).toBe(to)
    })))

  // Feature 78 (today's BoardDrag:429, TestDrag.press): a press draws nothing; it reads the states from the scene.
  it.effect("counts what a press costs: on a hundred-node flowchart, no draw and no frame, the states read at once", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(branching(100), { width: 1200 })
      yield* t.press(yield* middleOf(t, "nodes/n40"))
      const cost = t.cost()
      expect([cost.draws, cost.frames]).toEqual([0, 0])
      expect(cost.states).toBeGreaterThan(1)
    })))
})

describe("press plates (feature 20, today's BoardElements:161)", () => {
  it.effect("press a mark smaller than 24 px anywhere in a 24 px plate about its middle, and a line in a 24 px band", () =>
    run(Effect.gen(function*() {
      const p = yield* TestBoard.make(Pie)(pie, { width: 640, pin: true })
      const swatch = markBox((yield* state(p)).scene, "slices/Dogs#swatch")
      expect(swatch.height).toBeLessThan(24)
      // Off the swatch, 5 px over its top edge: inside the plate.
      yield* p.press({ x: swatch.x + swatch.width / 2, y: swatch.y - 5 })
      expect((yield* state(p)).selection).toEqual(["slices/Dogs"])
      yield* p.press({ x: swatch.x + swatch.width / 2, y: swatch.y - 5 })
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640, pin: true })
      const s = yield* state(t)
      const node = boxOf(s.scene, "nodes/draw")
      // A box taller than the plate gains no margin: 10 px over it is the ground.
      yield* t.press({ x: node.x + node.width / 2, y: node.y - 10 })
      expect((yield* state(t)).selection).toEqual([])
      const line = Option.getOrUndefined(Array.findFirst(s.scene.marks, (m) => m.id === "edges/write->check"))
      if (!isPath(line)) return expect.unreachable()
      const at = Scene.pointAt(line.outline, { share: 0.5 })
      yield* t.press({ x: at.point.x - at.tangent.y * 9, y: at.point.y + at.tangent.x * 9 })
      expect((yield* state(t)).selection).toEqual(["edges/write->check"])
    })))
})

describe("pin (features 53 and 54, today's BoardUpdate:48 and :74)", () => {
  it.effect("pins a flowchart's node, fades what has no tie to it, and lets go on a second press, Escape or the ground", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640, pin: true })
      const draw = yield* middleOf(t, "nodes/draw")
      yield* t.press(draw)
      expect((yield* state(t)).selection).toEqual(["nodes/draw"])
      expect(t.said()).toBe("Draw, pinned.")
      // The node, its line to check and check stay; the rest fades.
      expect([opacity(t, "nodes/draw"), opacity(t, "edges/check->draw"), opacity(t, "nodes/check")]).toEqual([1, 1, 1])
      expect([opacity(t, "nodes/write"), opacity(t, "edges/write->check")]).toEqual([0.2, 0.2])
      // The selection's words wait out the window the pin's opened (`A11y.WINDOW_MS`).
      yield* t.press(draw)
      yield* t.frame(A11y.WINDOW_MS)
      expect([(yield* state(t)).selection, t.said(), opacity(t, "nodes/write")]).toEqual([[], "Draw, unpinned.", 1])
      yield* t.press(draw)
      yield* t.key("Escape")
      expect((yield* state(t)).selection).toEqual([])
      yield* t.press(draw)
      yield* t.press({ x: 1, y: 1 })
      expect((yield* state(t)).selection).toEqual([])
    })))

  it.effect("pins a line that has an id of its own, and the two boxes it joins stay lit", () =>
    run(Effect.gen(function*() {
      const [first, second] = flow.edges
      const named: Flowchart = { ...flow, edges: [{ ...first!, id: "review" }, second!] }
      const t = yield* TestBoard.make(Flowchart)(named, { width: 640, pin: true })
      const line = Option.getOrUndefined(Array.findFirst((yield* state(t)).scene.marks, (m) => m.id === "edges/review"))
      if (!isPath(line)) return expect.unreachable()
      yield* t.press(Scene.pointAt(line.outline, { share: 0.5 }).point)
      expect((yield* state(t)).selection).toEqual(["edges/review"])
      expect([opacity(t, "edges/review"), opacity(t, "nodes/write"), opacity(t, "nodes/check")]).toEqual([1, 1, 1])
      expect([opacity(t, "nodes/draw"), opacity(t, "edges/check->draw")]).toEqual([0.2, 0.2])
    })))

  it.effect("pins a pie's slice, a type that marks nothing pressable, its share and legend lit with it", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Pie)(pie, { width: 640, pin: true })
      yield* t.press(pointOn((yield* state(t)).scene, "slices/Cats"))
      expect((yield* state(t)).selection).toEqual(["slices/Cats"])
      expect([opacity(t, "slices/Cats"), opacity(t, "slices/Cats#share"), opacity(t, "slices/Cats#name")]).toEqual([
        1,
        1,
        1
      ])
      expect([opacity(t, "slices/Dogs"), opacity(t, "slices/Rats#name")]).toEqual([0.2, 0.2])
    })))

  it.effect("pins a kanban's card, and the column it's in stays, since the card is a part inside it", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640, pin: true })
      yield* t.press(yield* middleOf(t, "cards/docs"))
      expect([opacity(t, "cards/docs#box"), opacity(t, "columns/todo#lane")]).toEqual([1, 1])
      expect([opacity(t, "columns/done#lane"), opacity(t, "cards/#1#box")]).toEqual([0.2, 0.2])
    })))
})

describe("a card that was dropped", () => {
  /** A card pressed, all it isn't tied to faint, and then dropped in Done. */
  const dropped = (pin = false) =>
    Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640, pin })
      const card = yield* middleOf(t, "cards/docs")
      yield* t.press(card)
      expect([opacity(t, "cards/#1#box"), opacity(t, "columns/done#lane")]).toEqual([0.2, 0.2])
      yield* t.drag(card, { x: (yield* middleOf(t, "columns/done")).x, y: card.y })
      yield* frames(t, 30)
      return t
    })
  /** What is selected, and how strong a card that is not tied to it is drawn. */
  const seen = <M>(t: TestBoard.TestBoard<M>) =>
    Effect.map(state(t), ({ selection }) => [selection, opacity(t, "cards/#1#box")])

  it.effect("stays selected and ringed, and nothing is faint any more", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped()
      expect(yield* seen(t)).toEqual([["cards/docs"], 1])
      expect(t.marks().get("cards/docs#box")?.["data-state"]).toBe("selected")
      expect(Array.dedupe(Array.map([...t.marks().keys()], (id) => opacity(t, id)))).toEqual([1])
    })))

  it.effect("is as it was where the drag was put back", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      yield* t.press(yield* middleOf(t, "cards/docs"))
      yield* t.key("Space")
      yield* t.key("ArrowRight")
      yield* t.key("Escape")
      yield* frames(t, 30)
      expect(yield* seen(t)).toEqual([["cards/docs"], 1])
    })))

  it.effect("is picked by the next press on it, which draws the rest faint again", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped()
      yield* t.press(yield* middleOf(t, "cards/docs"))
      expect(yield* seen(t)).toEqual([["cards/docs"], 0.2])
    })))

  it.effect("is where the keys go on from, and what they come to is picked: here its column", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped()
      yield* t.key("ArrowUp")
      expect([(yield* state(t)).selection, opacity(t, "columns/todo#lane")]).toEqual([["columns/done"], 0.2])
    })))

  it.effect("is left as it was by a press that goes: a pinch's first finger, or a touch that scrolls the page", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped()
      const press = { pointer: 7, sample: Drag.sample(yield* middleOf(t, "cards/#1"), 1, 0) }
      yield* t.board.input({ _tag: "Down", ...press })
      yield* t.frame()
      expect((yield* state(t)).selection).toEqual(["cards/#1"])
      yield* t.board.input({ _tag: "Cancel", ...press })
      yield* t.frame()
      expect(yield* seen(t)).toEqual([["cards/docs"], 1])
    })))

  it.effect("is pinned by a press where presses pin, and let go by the one after", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped(true)
      expect([yield* seen(t), t.said()]).toEqual([[["cards/docs"], 1], "Write the docs dropped."])
      const card = yield* middleOf(t, "cards/docs")
      yield* t.press(card)
      expect([yield* seen(t), t.said()]).toEqual([[["cards/docs"], 0.2], "Write the docs, pinned."])
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.press(card)
      expect([yield* seen(t), t.said()]).toEqual([[[], 1], "Write the docs, unpinned."])
      expect((yield* state(t)).picked).toBe(false)
    })))

  it.effect("is let go by the ground with nothing said of a pin, where presses pin", () =>
    run(Effect.gen(function*() {
      const t = yield* dropped(true)
      yield* t.press({ x: 1, y: 1 })
      yield* t.frame(A11y.WINDOW_MS)
      expect([yield* seen(t), t.said()]).toEqual([[[], 1], "Write the docs dropped."])
    })))
})

// Lane ex-features' findings on flowchart and kanban boards: a drop went unconfirmed (the region still said the card
// was selected), an unlabeled line was read as its key ("edges/s9->s10, pinned."), Tab and a zoom said nothing.
describe("the live region, in words", () => {
  it.effect("confirms a drop, and says a part Escape puts back", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      const column = (s: { readonly model: Kanban }) =>
        Option.getOrUndefined(Array.findFirst(s.model.cards, (c) => c.id === "docs"))?.column
      const was = column(yield* state(t))
      yield* t.press(yield* middleOf(t, "cards/docs"))
      yield* t.key("Space")
      expect(t.said()).toMatch(/^Holding Write the docs\./)
      yield* t.key("ArrowRight")
      expect(t.said()).toMatch(/Write the docs/)
      yield* t.key("Space")
      yield* frames(t, 30)
      expect(column(yield* state(t))).not.toBe(was)
      expect(t.said()).toBe("Write the docs dropped.")
      yield* t.key("Space")
      yield* t.key("ArrowRight")
      yield* t.key("Escape")
      yield* frames(t, 30)
      expect(t.said()).toBe("Write the docs put back.")
    })))

  it.effect("reads an unlabeled line as the line from one end's words to the other's", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640, pin: true })
      yield* t.press(pointOn((yield* state(t)).scene, "edges/write->check"))
      expect(t.said()).toBe("The line from Write the model to Check, pinned.")
    })))

  it.effect("says how the keys walk the board when Tab brings focus to it", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      expect(t.said()).toBe("")
      yield* t.focus
      expect(t.said()).toBe("Arrow keys choose a part. Space picks it up.")
      yield* t.key("ArrowDown")
      expect(t.said()).toMatch(/ selected\. Space picks it up\.$/)
    })))

  // The zoom is the board's camera's (spec 04 §3.3): `+` steps to the stage's next zoom, 1.5 after 1 (v1's view
  // zoomed by 1.25), and a wheel 500 px away doubles it (v1's took 200 ln 2 px). The board says each, a window
  // (`A11y.WINDOW_MS`) apart.
  it.effect("says each zoom, by + and 0, the wheel and a pinch", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640 })
      yield* t.zoomKey("+")
      expect(t.said()).toBe("Zoomed to 150%.")
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.wheel({ x: 0, y: 0 }, -500)
      expect(t.said()).toBe("Zoomed to 300%.")
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.zoomKey("0")
      expect(t.said()).toBe("Zoomed to 100%.")
      yield* t.frame(A11y.WINDOW_MS)
      yield* t.pinch({ x: 0, y: 0 }, 1.5)
      expect(t.said()).toBe("Zoomed to 150%.")
    })))
})

// v1's view zoomed itself (`zoom`, its own placement); the board's camera does now, through the view's keys, wheel and
// pinch (item 1 of m2-view). Its steps and bounds are the stage's: `+` goes to 1.5, the least zoom is 0.25 (v1's 1),
// and a drag of the ground goes to the board, which pans nothing (v1's view panned it).
describe("the board's camera through the view (features 21 and 59, today's Browser:200 and BoardUpdate:464)", () => {
  /** The camera as numbers, to six places: its middle and its zoom. */
  const cameraOf = <M>(t: TestBoard.TestBoard<M>) =>
    Effect.map(state(t), ({ camera: c }) => Array.map([c.x, c.y, c.zoom], (n) => Number.round(n, 6)))
  /** The drawing's map of the scene into the view, as numbers (SVG writes two places); none at home. */
  const planeOf = <M>(t: TestBoard.TestBoard<M>) => {
    const g = t.page.query(Locator.and(Locator.tag("g"), Locator.attr("class", "ed-plane")))
    const m = isElement(g) ? g.attrs["transform"] : undefined
    return m === undefined
      ? undefined
      : Array.map(
        String.split(String.replace(m, /^matrix\(|\)$/g, ""), " "),
        (n) => globalThis.Number(n) || 0
      )
  }

  it.effect("zooms by keys about the middle, the wheel and a pinch about the pointer, and draws under its camera", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640 })
      const s = yield* state(t)
      const w = s.scene.width
      const h = s.scene.height
      expect([yield* cameraOf(t), planeOf(t)]).toEqual([[w / 2, h / 2, 1], undefined])
      yield* t.zoomKey("+")
      // About the middle: the middle stays where it was, and a scene point p shows at (p - middle) * 1.5 + middle.
      expect(yield* cameraOf(t)).toEqual([w / 2, h / 2, 1.5])
      expect(planeOf(t)).toEqual([1.5, 0, 0, 1.5, Number.round(-w / 4, 2), Number.round(-h / 4, 2)])
      yield* t.zoomKey("-")
      expect([yield* cameraOf(t), planeOf(t)]).toEqual([[w / 2, h / 2, 1], undefined])
      yield* t.zoomKey("+")
      yield* t.zoomKey("0")
      expect(yield* cameraOf(t)).toEqual([w / 2, h / 2, 1])
      // A wheel turned away zooms in about the pointer: the scene's origin, under it, stays at the view's origin, so
      // the middle, half the view from it, is a quarter of the scene from the origin.
      yield* t.wheel({ x: 0, y: 0 }, -500)
      expect(yield* cameraOf(t)).toEqual([Number.round(w / 4, 6), Number.round(h / 4, 6), 2])
      yield* t.pinch({ x: 0, y: 0 }, 1.5)
      expect(yield* cameraOf(t)).toEqual([Number.round(w / 6, 6), Number.round(h / 6, 6), 3])
      // Never under the camera's least zoom: the first of its steps.
      yield* t.pinch({ x: 0, y: 0 }, 0.01)
      expect(yield* cameraOf(t)).toEqual([2 * w, 2 * h, 0.25])
    })))

  it.effect("leaves the camera at 1 on a board whose camera holds it there: keys, the wheel and a pinch", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, {
        width: 640,
        camera: { zoomSteps: [1], minZoom: 1, maxZoom: 1 }
      })
      const s = yield* state(t)
      yield* t.zoomKey("+")
      yield* t.wheel({ x: 10, y: 10 }, -300)
      yield* t.pinch({ x: 10, y: 10 }, 2)
      expect([yield* cameraOf(t), planeOf(t), t.said()]).toEqual([
        [s.scene.width / 2, s.scene.height / 2, 1],
        undefined,
        ""
      ])
    })))

  it.effect("presses through the zoom: a press lands on the part under it in the zoomed drawing", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640, pin: true })
      yield* t.pinch({ x: 0, y: 0 }, 2)
      const draw = yield* middleOf(t, "nodes/draw")
      yield* t.press({ x: draw.x * 2, y: draw.y * 2 })
      expect((yield* state(t)).selection).toEqual(["nodes/draw"])
    })))
})

describe("a build (features 56, 57, 58 and 77, today's BoardUpdate:193, :360 and :389, EffectUiProps:320)", () => {
  it.effect("reveals the parts one by one, each `step` ms, held `hold` ms between them, and a reader's press ends it", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, {
        width: 640,
        plugins: [BoardView.plugins.build({ step: 100, hold: 200 })]
      })
      const nodes = () =>
        Array.filter([...t.marks().keys()], (id) => String.startsWith(id, "nodes/") && !String.includes(id, "#"))
      const shown = () => Array.filter(nodes(), (id) => opacity(t, id) === 1)
      yield* t.frame(1)
      // The first part fades in over its step; none of the others has begun.
      expect([nodes(), shown()]).toEqual([["nodes/write"], []])
      yield* frames(t, 7)
      expect([nodes(), shown()]).toEqual([["nodes/write"], ["nodes/write"]])
      // Held 200 ms: nothing new.
      yield* frames(t, 10, 18)
      expect(nodes()).toEqual(["nodes/write"])
      yield* frames(t, 7)
      expect(shown()).toEqual(["nodes/write", "nodes/check"])
      // A reader's press ends the build: the whole drawing at once.
      yield* t.press({ x: 1, y: 1 })
      expect(shown()).toEqual(["nodes/write", "nodes/check", "nodes/draw"])
    })))

  // Spec 04 §3.3: a hidden tab pauses the view's frames (`Query.Visibility`). A browser stops a hidden tab's animation
  // frames itself; a host that still sends them, as the test host does, must not play the build on unseen.
  it.effect("pauses while the tab is hidden, and plays on from where it was when the tab shows again", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, {
        width: 640,
        plugins: [BoardView.plugins.build({ step: 100 })]
      })
      const nodes = () =>
        Array.filter([...t.marks().keys()], (id) => String.startsWith(id, "nodes/") && !String.includes(id, "#"))
      const shown = () => Array.filter(nodes(), (id) => opacity(t, id) === 1)
      // 113 ms in: the first part shown, the second begun.
      yield* t.frame(1)
      yield* frames(t, 7)
      expect([nodes(), shown()]).toEqual([["nodes/write", "nodes/check"], ["nodes/write"]])
      const before = t.marks()
      // 1.6 s of frames while hidden, longer than the whole build: nothing moves, and the build plays on later.
      yield* TestHost.setVisible(false)
      yield* frames(t, 100)
      expect(t.marks()).toEqual(before)
      // Shown again, 112 ms more: the second part shown too, at 225 ms of the build.
      yield* TestHost.setVisible(true)
      yield* frames(t, 7)
      expect(shown()).toEqual(["nodes/write", "nodes/check"])
    })))
})

describe("draggable markup (feature 62, today's BoardElements:361)", () => {
  it.effect("gives only a part that drags a grab cursor and touch-action none, and the held part grabbing", () =>
    run(Effect.gen(function*() {
      const still = yield* TestBoard.make(Kanban)(kanban, {
        width: 640,
        target: DragTarget.make(Kanban, { drag: (g) => g.stay })
      })
      expect(Array.filter([...still.marks().values()], (m) => String.includes(m["style"] ?? "", "touch-action")))
        .toEqual([])
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      const card = t.marks().get("cards/docs#box")
      expect(card?.["style"]).toContain("cursor:grab;touch-action:none;user-select:none")
      expect(card?.["data-drag"]).toBe("")
      expect(t.svg()["style"]).not.toContain("touch-action")
      // Pressed and carried 40 px, not let go: the view's pointer events, sampled where its box shows the points.
      const s = yield* state(t)
      const at = yield* middleOf(t, "cards/docs")
      const sample = (p: Scene.Point, seq: number) => Drag.sample(Board.toScreen(s, p), seq, 0)
      yield* t.board.input({ _tag: "Down", sample: sample(at, 1), pointer: 1 })
      yield* t.board.input({ _tag: "Move", sample: sample({ x: at.x + 40, y: at.y }, 2), pointer: 1 })
      yield* t.frame(0)
      expect(t.marks().get("cards/docs#box")?.["style"]).toContain("cursor:grabbing")
      expect(t.marks().get("cards/docs#box")?.["data-state"]).toBe("dragging")
    })))
})

describe("the page's cards (feature 68, today's BoardElements:320)", () => {
  it.effect("lays a card out in the room its copy measured, as Board.resize's sizes", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, {
        width: 640,
        plugins: [
          BoardView.plugins.cards((part, h) =>
            String.startsWith(part, "nodes/") ? Option.some(h.span.children(`card ${part}`)) : Option.none()
          )
        ]
      })
      const before = markBox((yield* state(t)).scene, "nodes/draw")
      yield* t.resize(640, { "nodes/draw": { height: before.height + 60 } })
      yield* frames(t, 20)
      const after = markBox((yield* state(t)).scene, "nodes/draw")
      expect(after.height).toBeGreaterThanOrEqual(before.height + 60)
    })))
})

describe("copy as an image (feature 65, today's ui/Copy:20)", () => {
  it.effect("puts the board's picture on the clipboard as a PNG through Png.write, says so, and says why it can't", () =>
    run(Effect.gen(function*() {
      // The page's PNG: Png.write with resvg in WASM and the default face, loaded once, as a page's runtime holds them.
      const services = yield* Layer.build(Layer.merge(rasterizer, Text.layerFontsBuiltin))
      const t = yield* TestBoard.make(Flowchart)(flow, {
        width: 640,
        plugins: [BoardView.plugins.copy((scene, o) => Effect.provide(Png.write(scene, o), services))]
      })
      const { scene } = yield* state(t)
      yield* Effect.provide(Png.write(scene), services)
      const items: Array<{ readonly data: Readonly<Record<string, Promise<Blob>>> }> = []
      const clipboard = { write: (xs: typeof items) => Promise.resolve(void items.push(...xs)) }
      vi.stubGlobal(
        "ClipboardItem",
        class {
          readonly data: Readonly<Record<string, Promise<Blob>>>
          constructor(data: Readonly<Record<string, Promise<Blob>>>) {
            this.data = data
          }
        }
      )
      vi.stubGlobal("navigator", { clipboard })
      const copied = mark(t.page)
      yield* t.copy.pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())))
      // The chord runs the plugin's, whose words come back to the view as its one message.
      expect(logged(t.page, copied)).toEqual(["BoardView: Said"])
      const blob = yield* Effect.promise(() => items[0]?.data["image/png"] ?? Promise.reject(new Error("no image")))
      const png = new Uint8Array(yield* Effect.promise(() => blob.arrayBuffer()))
      // At the screen's scale: twice the drawing where the platform says none.
      const [width, height] = sizeOf(png)
      expect([isPng(png), blob.type, items.length]).toEqual([true, "image/png", 1])
      expect(Math.abs(width - scene.width * 2)).toBeLessThanOrEqual(1)
      expect(Math.abs(height - scene.height * 2)).toBeLessThanOrEqual(1)
      expect(t.said()).toBe("Picture copied.")
      // With no clipboard (this process has none), the live region says why.
      yield* t.copy
      expect(t.said()).toBe("Couldn't copy the picture: this page has no clipboard.")
    })))

  it.effect("leaves Control or Command with C alone on a board without a copy", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640 })
      const from = mark(t.page)
      yield* t.copy
      expect(t.said()).toBe("")
      // No plugin takes the chord, so the view makes no message of it: the key is the page's.
      expect(logged(t.page, from)).toEqual([])
    })))

  it.effect("evaluates a plugin's chord handler at most once per handled keypress", () =>
    run(Effect.gen(function*() {
      let calls = 0
      const once: BoardView.BoardPlugin = {
        id: "once",
        chord: (key) => {
          calls++
          return key === "c" ? Effect.succeed(`Chord ${calls}.`) : undefined
        }
      }
      const t = yield* TestBoard.make(Flowchart)(flow, { width: 640, plugins: [once] })
      yield* t.copy
      expect(calls).toBe(1)
      expect(t.said()).toBe("Chord 1.")
      yield* t.copy
      expect(calls).toBe(2)
      expect(t.said()).toBe("Chord 2.")
    })))
})
