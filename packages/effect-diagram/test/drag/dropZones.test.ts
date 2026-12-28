/**
 * Drop zones on finished diagrams. A zone is the box round every mark that draws its part or shows it: a Kanban's column
 * takes a card let go over its lane, not over its heading alone. Of two zones in each other that hold the pointer, as a
 * sequence's block inside a block, the smaller takes it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Kanban } from "effect-diagram/types/kanban"
import { Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** What a drag along `path` of `part` shows at each point, each landed, and what a drop at its end lands on. */
const shownAlong = <M>(
  target: Diagram.DragTarget<M>,
  state: M,
  scene: Scene.Scene,
  part: string,
  spec: Drag.Spec<M, Diagram.Choice>,
  path: ReadonlyArray<Scene.Point>
) =>
  Effect.scoped(Effect.gen(function*() {
    const [from, ...rest] = path
    const pointer = Drag.sample(from ?? { x: 0, y: 0 }, 0, 0)
    const s = yield* Drag.start(target, { state, scene, part, pointer, spec })
    const shown: Array<string> = []
    for (const [k, at] of rest.entries()) {
      yield* s.move(Drag.sample(at, k + 1, 16 * (k + 1)))
      yield* s.awaitSettled
      shown.push((yield* s.latest).matchId)
    }
    return [shown, Option.getOrElse(Option.map(yield* s.drop, (c) => c.key), () => "none")]
  }))

/** The `n + 1` points of `n` even steps from `from` to `to`. */
const stepsTo = (from: Scene.Point, to: Scene.Point, n: number): ReadonlyArray<Scene.Point> =>
  Array.makeBy(n + 1, (k) => ({ x: from.x + ((to.x - from.x) * k) / n, y: from.y + ((to.y - from.y) * k) / n }))

/** A choice `DragTarget.moves` offers the part `id` of `collection`, by its key. */
const moveOf = <M>(
  type: Diagram.Diagram<M, unknown>,
  state: M,
  scene: Scene.Scene,
  [collection, id]: readonly [string, string],
  key: string
) => Option.getOrThrow(Array.findFirst(DragTarget.moves(type, state, scene, { collection, id }), (c) => c.key === key))

const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

describe("LANE_ZONE: a drop zone over a part is where the part is drawn, its body too", () => {
  /** The page's Kanban, as `../catalog/zones.test.ts` drags it. */
  const release = {
    columns: [{ id: "todo", name: "Backlog" }, { id: "doing", name: "In progress" }, { id: "done", name: "Done" }],
    cards: [
      { id: "share", name: "Share link", column: "todo" },
      { id: "export", name: "Export PNG", column: "todo" },
      { id: "dark", name: "Dark mode", column: "doing" },
      { id: "keys", name: "Keyboard drag", column: "doing" },
      { id: "import", name: "Mermaid import", column: "done" }
    ]
  } as Kanban
  /**
   * Drawn at width 640, Done's lane runs from (436, 28) to (636, 160), its heading from (452, 39.3) to (480, 56.1).
   * Share link is pressed at (77, 94), inside its words (its main mark), so the pointer is the held point. Its drag, as
   * the catalog builds one: the start, guessed there, and a zone over Done, in the start's drawing, that moves the card
   * into Done, the nearer winning; and the start again past 48 px of both (`whenFar`, back inside 40). The move draws
   * the card at (485, 94), and a zone takes the pointer there too, by its distance. Carried to (536, 94) in six steps
   * of 76.5 px: 153.5, 230, 306.5 and 383 are outside Done's lane, the nearer state 76.5, 153, 178.5 and 102 px off,
   * so the start shows; 459.5 and 536 are inside it, under the heading, so the move into Done shows, and a drop there
   * lands it. The zone is every mark the column draws, its lane (`columns/done#lane`) with its heading, the mark named
   * as the part and so its main mark. Read off the main mark alone, it held the pointer over "Done" alone: at 536 the
   * move is 51 px off, past 48, and the card was put back. Naming the lane as the column instead would move each column
   * ahead of every card in the keys' walk, which reads the parts in the order their main marks are drawn, lanes first.
   */
  it.effect(
    "a zone over Done takes the card let go anywhere over Done's lane, not over its heading alone (press.ts, land.ts; m2-diagnose, M2)",
    () =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.drawTotal(Kanban, release, { width: 640 })
        const into = moveOf(Kanban, release, scene, ["cards", "share"], "into:column:columns/done")
        const stay = Drag.fixed<Kanban, Diagram.Choice>(STAY, { guess: { x: 77, y: 94 } })
        const zone = Drag.dropTarget<Kanban, Diagram.Choice>("columns/done", into, { in: "start" })
        const spec = Drag.whenFar(Drag.closest([stay, zone]), stay, { gapIn: 40, gapOut: 48 })
        const path = stepsTo({ x: 77, y: 94 }, { x: 536, y: 94 }, 6)
        expect(yield* shownAlong(DragTarget.make(Kanban), release, scene, "cards/share", spec, path)).toEqual([
          ["", "", "", "", into.key, into.key],
          into.key
        ])
      }).pipe(Effect.provide(Testing.fixedText()))
  )
})

describe("NESTED_HOLDS: of two drop zones that hold the pointer, one inside the other, the smaller takes it", () => {
  /** Hello in no block, then outer holding Pay, inner (holding Check), the else and Done. */
  const nested: Sequence = {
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
  /**
   * outer's frame runs from (38.5, 135) to (278, 404), inner's from (139.5, 220) to (268, 305). Hello is pressed at its
   * arrow's middle, (113.95, 121), above both. Its drag: the start, guessed there, and a zone over each frame, in the
   * start's drawing, that moves it into that block. Carried to (200, 300) in six steps of (14.34, 29.83): the first
   * three are inside outer's frame alone (y under 220), so outer's zone shows; the last three are inside inner's too,
   * the smaller, which takes the pointer from outer, shown, and a drop there lands Hello in inner. Each zone is its
   * frame with its words. A zone's gap is 0 anywhere inside it, so outer's, shown, was within the stickiness of inner's
   * (0 of 8 px), and `pick` kept it (match.ts: `w.gap - gap < stickiness`): the drag showed outer to the end and the
   * drop landed Hello in outer.
   */
  it.effect(
    "carried through outer's frame into inner's, the drag shows inner and lands there (match.ts pick; m2-diagnose, M2)",
    () =>
      Effect.gen(function*() {
        const target = DragTarget.make(Sequence)
        const { scene } = yield* Diagram.drawTotal(Sequence, nested)
        const outer = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/outer")
        const inner = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/inner")
        const spec = Drag.closest([
          Drag.fixed<Sequence, Diagram.Choice>(STAY, { guess: { x: 113.95, y: 121 } }),
          Drag.dropTarget<Sequence, Diagram.Choice>("steps/outer", outer, { in: "start" }),
          Drag.dropTarget<Sequence, Diagram.Choice>("steps/inner", inner, { in: "start" })
        ])
        const path = stepsTo({ x: 113.95, y: 121 }, { x: 200, y: 300 }, 6)
        expect(yield* shownAlong(target, nested, scene, "steps/hello", spec, path)).toEqual([
          [outer.key, outer.key, outer.key, inner.key, inner.key, inner.key],
          inner.key
        ])
      }).pipe(Effect.provide(Testing.fixedText()))
  )
})
