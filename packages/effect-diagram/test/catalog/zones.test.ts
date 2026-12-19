// @vitest-environment happy-dom
/**
 * A part let go anywhere over a container lands in it (brief p6, item 1; p7, item 4): the catalog's move into a
 * container is a drop zone over the container as the press found it, every mark that draws it
 * (`Drag.dropTarget(container, into, { in: "start" })`). It takes the pointer over the container and, past it, where
 * the move draws the part, as a state there does (`Drag.targetOf`, where `keyboardDragLaw` carries a pointer). Of two
 * zones that hold the pointer, the smaller takes it, and a state drawn within the stickiness of the pointer takes it
 * from a zone that holds it by its box. A container round the part's own, which holds the press, keeps its state. The
 * moves and their order are as they were, and the keys go to each where `Drag.targetOf` puts it. While the catalog kept
 * a state for every container, each walk here but the last Kanban one put the part back.
 *
 * Worked by hand on the sequence guide's example, drawn at its own size. POST /orders (Web app to API) is in no block;
 * alt1's frame runs from (176.5, 193) to (405.5, 372). Pressed at its arrow's middle, (129.95, 179), the message is
 * held by its body there, so the pointer is the held point. The move into alt1 draws it as alt1's first step, its
 * middle at (129.95, 217) (`Drag.targetOf`); the move after alt1's run draws it at (129.95, 372).
 *
 * - Carried in six even steps to (330, 340), well inside alt1's frame: the first step, (163.29, 205.83), is left of the
 *   frame (x under 176.5), 42.80 px from the press and 35.16 from where alt1 draws the message, nearer by 7.64, within
 *   the stickiness (8): the start holds. Each later step is inside the frame: the move into alt1. Let go, the message
 *   is alt1's first step. As a state alone, the move was 68.50 px off at the second step, 85.60 from the press and
 *   154.47 from the place after alt1, and each later step farther from the nearest of the three (108.68 px at the
 *   third): past `whenFar`'s 48 (`gapOut`), so the drag showed the start throughout and a drop put the message back.
 *
 * On the page's Kanban (`release`), on `TestBoard` at width 640, where the board's pointer is the scene's: the lanes
 * Backlog, In progress and Done run across x 28 to 228, 232 to 432 and 436 to 636, each from y 28 to 160. Share link
 * is pressed at (77, 94), inside its words (its main mark, from (44, 83.3) to (114, 100.1)), so the pointer is the held
 * point. Its states: the start at (77, 94); after Export PNG at (77, 138); first in In progress at (281, 94) and in
 * Done at (485, 94), as drawn (phase 5's numbers). A lane's zone is its column's every mark: the lane and its heading
 * (LANE_ZONE in `../drag/diagnosed.test.ts`).
 *
 * - To Done's lane at the height it was picked up, (536, 94), in six steps of 76.5 px: 153.5 (its own lane, 76.5 from
 *   the start and 127.5 from where In progress draws the card: far, none) and 230 (between two lanes, 51 from In
 *   progress's: none); 306.5 and 383, in In progress's lane; 459.5 and 536, in Done's. Let go, the card is in Done.
 * - To 20 px above In progress's foot, (332, 140), in six steps of (42.5, 7.67): (119.5, 101.67), 43.19 px from the
 *   start, within 48: the start; (162, 109.33) and (204.5, 117), in its own lane, past 48 from every state (119.98 and
 *   79.88 from In progress's): none; (247, 124.67), (289.5, 132.33) and (332, 140), in In progress's lane. Let go, the
 *   card is in In progress.
 * - To (536, 180), under every lane: the last step is 20 px under Done's lane and 99.98 px from where Done draws the
 *   card, past 48 from every state. Let go, the card is put back. This holds before and after.
 *
 * Nested containers: on an alt `outer` holding Pay, an alt `inner` (holding Check), the else and Done, with Hello (Web
 * app to API) in no block before outer: outer's frame runs from (38.5, 135) to (278, 404), inner's from (139.5, 220)
 * to (268, 305). Hello is pressed at its arrow's middle, (113.95, 121), above both. The move into outer draws it at
 * (113.95, 159) and the move into inner at (113.95, 244), left of inner's frame.
 *
 * - To (200, 300) in six steps of (14.34, 29.83): (128.29, 150.83), (142.63, 180.67) and (156.98, 210.5) are inside
 *   outer's frame alone (y under 220), and none within 8 px of a place (16.5 from outer's): into outer; (171.32,
 *   240.33), (185.66, 270.17) and (200, 300) are inside inner's too, the smaller, which takes the pointer from outer
 *   shown (NESTED_HOLDS): into inner. Let go, Hello is in inner.
 * - To (60, 300) in six steps of (-8.99, 29.83): each is inside outer's frame and left of inner's (x under 139.5),
 *   and none within 8 px of a place (12.15 from outer's at the first): into outer. Let go, Hello is in outer.
 *
 * On `keyboard.test.ts`'s first flowchart (a in g1, b in g2, c alone, no lines), drawn at its own size: c is centred on
 * (61.5, 36), g1's frame runs from (16, 80) to (107, 176) and g2's from (16, 200) to (107, 296). The move into g2 lays
 * g2 out from (16, 136) to (107, 458) and draws c at (61.5, 198) (`Drag.targetOf`), 2 px above g2's frame as pressed.
 * c is pressed at its middle and carried in six even steps:
 *
 * - to (61.5, 198), where the move into g2 draws it, 22 px under g1's frame (past its hold, the stickiness round it,
 *   shown): c lands in g2, as the keys land it (`keyboardDragLaw`).
 * - to g2's middle as pressed, (61.5, 248): c lands in g2, let go over its frame. As a state alone, the move was 50 px
 *   off, past `whenFar`'s 48, and the drop put c back.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart, type Model_ as FlowchartModel } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

const target = Diagram.dragTarget(Sequence)

/** The point `k` of `n` even steps from `from` to `to`. */
const along = (from: Scene.Point, to: Scene.Point, k: number, n: number): Scene.Point => ({
  x: from.x + ((to.x - from.x) * k) / n,
  y: from.y + ((to.y - from.y) * k) / n
})

/** A step as the answers name it: its text, else its id, else its type; and the block it is in. */
const named = (step: Model["steps"][number]): string => {
  const name = "text" in step ? step.text : ("id" in step ? step.id : undefined) ?? step.type
  return "in" in step && step.in !== undefined ? `${name} in ${step.in}` : name
}

/**
 * A pointer drag of `part` of `model` from its arrow's middle to `to` in six even steps, each landed: the key shown at
 * each step, what a drop there lands on, and the steps once it lands.
 */
const walked = (model: Model, part: string, to: Scene.Point) =>
  Effect.scoped(Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Sequence, model)
    const from = Option.getOrThrow(
      Option.fromUndefinedOr(Drag.grabPoint(scene, part, { _tag: "Body", u: 0.5, v: 0.5 }))
    )
    const session = yield* Drag.start(target, { state: model, scene, part, pointer: Drag.sample(from, 0, 0) })
    const shown: Array<string> = []
    for (let k = 1; k <= 6; k++) {
      yield* session.move(Drag.sample(along(from, to, k, 6), k, 16 * k))
      yield* session.awaitSettled
      shown.push((yield* session.latest).matchId)
    }
    const dropped = yield* session.drop
    const steps = Option.match(Option.flatMap(dropped, (c) => target.apply(model, c)), {
      onNone: () => Array.map(model.steps, named),
      onSome: (m) => Array.map(m.steps, named)
    })
    return [shown, Option.getOrElse(Option.map(dropped, (c) => c.key), () => "none"), steps]
  }))

const GUIDE: Model = Sequence.guide.example
const INTO_ALT1 = "into:in:steps/alt1"

describe("a step let go anywhere over a block's frame lands in the block", () => {
  it.effect("POST /orders carried well into alt1's frame shows the move into alt1 from its first step inside", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, GUIDE)
      const press = { x: 129.95, y: 179 }
      // The keys and their order, as before: a zone is listed where its state was.
      expect(Array.map(Drag.reach(target.specAt(GUIDE, scene, "steps/web->api", press), target), (c) => c.key))
        .toEqual([
          "stay",
          INTO_ALT1,
          "into:in:steps/api->bank",
          "into:in:steps/#3",
          "into:in:steps/#4",
          "into:in:steps/api->web",
          "order:1",
          "order:2"
        ])
      expect(yield* walked(GUIDE, "steps/web->api", { x: 330, y: 340 })).toEqual([
        ["", INTO_ALT1, INTO_ALT1, INTO_ALT1, INTO_ALT1, INTO_ALT1],
        INTO_ALT1,
        ["alt1", "POST /orders in alt1", "Authorise in alt1", "else in alt1", "Invoice later in alt1", "201 Created"]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** Hello in no block, then outer holding Pay, inner (holding Check), the else and Done. */
const NESTED: Model = {
  participants: [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, { id: "bank", label: "Bank" }],
  steps: [
    { type: "message", id: "hello", from: "web", to: "api", text: "Hello" },
    { type: "alt", id: "outer", label: "card" },
    { type: "message", from: "web", to: "api", text: "Pay", in: "outer" },
    { type: "alt", id: "inner", label: "3ds", in: "outer" },
    { type: "message", from: "api", to: "bank", text: "Check", in: "inner" },
    { type: "else", id: "otherwise", label: "invoice", in: "outer" },
    { type: "message", from: "api", to: "web", text: "Done", in: "outer" }
  ]
}
const INTO_OUTER = "into:in:steps/outer"
const INTO_INNER = "into:in:steps/inner"

describe("nested blocks: of two frames that hold the pointer, the smaller takes the step", () => {
  it.effect("Hello carried through outer into inner lands in inner; kept in outer's frame, in outer", () =>
    Effect.gen(function*() {
      expect(yield* walked(NESTED, "steps/hello", { x: 200, y: 300 })).toEqual([
        [INTO_OUTER, INTO_OUTER, INTO_OUTER, INTO_INNER, INTO_INNER, INTO_INNER],
        INTO_INNER,
        [
          "outer",
          "Pay in outer",
          "inner in outer",
          "Hello in inner",
          "Check in inner",
          "otherwise in outer",
          "Done in outer"
        ]
      ])
      expect(yield* walked(NESTED, "steps/hello", { x: 60, y: 300 })).toEqual([
        [INTO_OUTER, INTO_OUTER, INTO_OUTER, INTO_OUTER, INTO_OUTER, INTO_OUTER],
        INTO_OUTER,
        [
          "outer",
          "Hello in outer",
          "Pay in outer",
          "inner in outer",
          "Check in inner",
          "otherwise in outer",
          "Done in outer"
        ]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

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

/**
 * Share link pressed at (77, 94) on `TestBoard` at width 640, carried in six even steps to `to`, a frame after each,
 * and let go there: what a drop lands on at each step (`none` where the card is put back), and its column after.
 */
const letGo = (to: Scene.Point) =>
  run(Effect.gen(function*() {
    const t = yield* TestBoard.make(Kanban)(release, { width: 640 })
    const from = { x: 77, y: 94 }
    yield* t.answer(TrackGestures.name, Gesture.Down({ ...from, pointer: 1 }))
    const choices: Array<string> = []
    for (let k = 1; k <= 6; k++) {
      yield* t.answer(TrackGestures.name, Gesture.Move({ ...along(from, to, k, 6), pointer: 1 }))
      yield* t.frame(16)
      const s = yield* SubscriptionRef.get(t.board.state)
      choices.push(
        isDragging(s.interaction)
          ? Option.getOrElse(Option.map(s.interaction.preview.choice, (c) => c.key), () => "none")
          : s.interaction._tag
      )
    }
    yield* t.answer(TrackGestures.name, Gesture.Up({ ...to, pointer: 1 }))
    yield* t.frame(16)
    const after = yield* SubscriptionRef.get(t.board.state)
    const column = Option.map(Array.findFirst(after.model.cards, (c) => c.id === "share"), (c) => c.column)
    return [choices, column] as const
  }))

const DOING = "into:column:columns/doing"
const DONE = "into:column:columns/done"

describe("a Kanban card let go anywhere over a lane lands in it (TestBoard, width 640)", () => {
  it.effect("let go over Done's lane at its own height, or 20 px above In progress's foot, it lands there", () =>
    Effect.gen(function*() {
      expect(yield* letGo({ x: 536, y: 94 })).toEqual([
        ["none", "none", DOING, DOING, DONE, DONE],
        Option.some("done")
      ])
      expect(yield* letGo({ x: 332, y: 140 })).toEqual([
        ["none", "none", "none", DOING, DOING, DOING],
        Option.some("doing")
      ])
    }))

  it.effect("let go under every lane, it is put back", () =>
    Effect.gen(function*() {
      const [choices, column] = yield* letGo({ x: 536, y: 180 })
      expect([Array.last(choices), column]).toEqual([Option.some("none"), Option.some("todo")])
    }))
})

/** `keyboard.test.ts`'s first flowchart: a in g1, b in g2, c alone. */
const GROUPED: FlowchartModel = {
  nodes: [{ id: "a", label: "Write", group: "g1" }, { id: "b", label: "Check", group: "g2" }, {
    id: "c",
    label: "Draw"
  }],
  edges: [],
  groups: [{ id: "g1", label: "One" }, { id: "g2", label: "Two" }]
}
const INTO_G2 = "into:group:groups/g2"

/** c pressed at its middle, carried in six even steps to `to`, each landed, and let go: what the drop lands on. */
const letGoC = (to: Scene.Point) =>
  Effect.scoped(Effect.gen(function*() {
    const flow = Diagram.dragTarget(Flowchart)
    const { scene } = yield* Diagram.drawTotal(Flowchart, GROUPED)
    const from = Option.getOrThrow(
      Option.fromUndefinedOr(Drag.grabPoint(scene, "nodes/c", { _tag: "Body", u: 0.5, v: 0.5 }))
    )
    const pointer = Drag.sample(from, 0, 0)
    const session = yield* Drag.start(flow, { state: GROUPED, scene, part: "nodes/c", pointer })
    for (let k = 1; k <= 6; k++) {
      yield* session.move(Drag.sample(along(from, to, k, 6), k, 16 * k))
      yield* session.awaitSettled
    }
    return Option.getOrElse(Option.map(yield* session.drop, (c) => c.key), () => "none")
  }))

describe("a flowchart's node let go where a move into a group draws it, or over the group's frame, lands in it", () => {
  it.effect("c carried to where the move into g2 draws it, or to g2's middle as pressed, lands in g2", () =>
    Effect.gen(function*() {
      expect([yield* letGoC({ x: 61.5, y: 198 }), yield* letGoC({ x: 61.5, y: 248 })]).toEqual([INTO_G2, INTO_G2])
    }).pipe(Effect.provide(Testing.fixedText())))
})
