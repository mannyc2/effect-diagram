/**
 * A free node's moves (`DragTarget.moves` on a drawing the manual engine laid out): pins, in the frame the `Pin` rule
 * reads, the engine's, so each move offered puts the node a step from where it stands, as the keys' nudge does.
 *
 * Worked by hand on a small free chart: A pinned at 100, 50 and B unpinned, a line from A to B, each box 35 by 40 (the
 * test's text). The drawing has a 16 px margin and no title, and no mark passes the margin, so the engine's 0, 0 is
 * drawn at 16, 16: A's middle at 116, 66. The manual engine puts B where its grid does, whatever is pinned: two nodes
 * make two columns, each cell the largest box and 24 px across, 59 px, and B is in the second, so B's middle is at
 * 76.5, 20 in the engine's frame, drawn at 92.5, 36 (A, where it is pinned, lies over B's corner: a pin puts a node
 * where it is dropped and moves no other). A moves a step (8 px) each way from its pin: 92, 50; 108, 50; 100, 42;
 * 100, 58, each drawn 8 px from 116, 66. B moves from 76.5, 20 to 68.5, 20; 84.5, 20 and 76.5, 28, not up: a pin keeps
 * the box inside the engine's frame, and B's top is at its edge.
 *
 * Checked on `DragTarget.moves`, and shown failing on the scene with no frame named (its pins read in the scene's own
 * frame: A's would be 108, 66 and the like, drawn 16 px further right and down than offered).
 *
 * Then a layered drawing whose pin puts its neighbours before zero, so its origin is not at the margin: a part dragged
 * to where each move offered draws it, in its rank or another, lands there and nowhere else.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import { rejects } from "../stage/kit.ts"
import { isRect } from "../tags.ts"

type Model = Model_

const FREE: Model = {
  nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
  edges: [{ from: "a", to: "b" }],
  layout: { engine: "manual", rules: [{ _tag: "Pin", part: "a", x: 100, y: 50 }] }
}

const target = DragTarget.make(Flowchart)

/** A node's middle as drawn: its main box's. */
const middle = (scene: Scene.Scene, key: string): readonly [number, number] =>
  Option.match(Array.findFirst(Array.filter(scene.marks, isRect), (m) => m.part === key), {
    onNone: () => [NaN, NaN],
    onSome: (m) => [m.x + m.width / 2, m.y + m.height / 2]
  })

/** The answers, by hand: where each node is drawn, then each move offered and where its drawing puts the node. */
const ANSWERS = [
  ["nodes/a", [116, 66], [
    ["move:pin:92:50", [108, 66]],
    ["move:pin:108:50", [124, 66]],
    ["move:pin:100:42", [116, 58]],
    ["move:pin:100:58", [116, 74]]
  ]],
  ["nodes/b", [92.5, 36], [
    ["move:pin:68.5:20", [84.5, 36]],
    ["move:pin:84.5:20", [100.5, 36]],
    ["move:pin:76.5:28", [92.5, 44]]
  ]]
]

/** What the moves offered on `seen` (the scene on screen, as the catalog reads it) are, and where each is drawn. */
const offered = (seen: (scene: Scene.Scene) => Scene.Scene) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, FREE)
    return yield* Effect.forEach(["a", "b"], (id) =>
      Effect.gen(function*() {
        const key = `nodes/${id}`
        const moves = DragTarget.moves(Flowchart, FREE, seen(scene), { collection: "nodes", id })
        const drawn = yield* Effect.forEach(moves, (choice) =>
          Effect.map(
            target.render(Option.getOrThrow(target.apply(FREE, choice)), scene),
            (next) => [choice.key, middle(next, key)] as const
          ), { concurrency: 1 })
        return [key, middle(scene, key), drawn] as const
      }), { concurrency: 1 })
  })

const holds = (seen: (scene: Scene.Scene) => Scene.Scene) =>
  Effect.map(offered(seen), (got) => expect(got).toEqual(ANSWERS))

/** Broken: the scene with no frame named, so the catalog reads a pin in the scene's own. */
const frameless = (scene: Scene.Scene): Scene.Scene => ({ ...scene, points: Record.remove(scene.points, "origin") })

describe("DragTarget.moves: a free node's pins are in the frame the Pin rule reads", () => {
  it.effect("a pinned node and an unpinned one on a small free chart, each move worked by hand", () =>
    Effect.gen(function*() {
      yield* holds((scene) => scene)
      yield* rejects(holds(frameless))
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** A leads to B, C and D, and D to E, D pinned at x 0: B and C stand before zero top to bottom, A left to right. */
const moved = (direction: "TB" | "LR"): Model => ({
  nodes: Array.map(["a", "b", "c", "d", "e"], (id) => ({ id })),
  edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "a", to: "d" }, { from: "d", to: "e" }],
  layout: { direction, rules: [{ _tag: "Pin", part: "d", x: 0 }] }
})

/** Twenty steps from one point to another, the last on it. */
const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> =>
  Array.map(Array.range(0, 20), (i) => ({
    x: from.x + (to.x - from.x) * (i / 20),
    y: from.y + (to.y - from.y) * (i / 20)
  }))

describe("a layered drawing whose pin moves its origin", () => {
  it.effect("drops a part where the pointer let it go, in its own rank and in the next", () =>
    Effect.forEach(["TB", "LR"] as const, (direction) =>
      Effect.gen(function*() {
        const model = moved(direction)
        const { scene } = yield* Diagram.drawTotal(Flowchart, model)
        // D is drawn at the origin, its pin's 0, past the margin and half its own width.
        const [dx] = middle(scene, "nodes/d")
        expect(dx).toBe(scene.points["origin"]?.x)
        expect(dx).toBeGreaterThan(60)
        const moves = DragTarget.moves(Flowchart, model, scene, { collection: "nodes", id: "b" })
        expect(Array.map(moves, (m) => m.label)).toEqual([
          "Move b before d",
          "Move b after d",
          "Move b to the rank of e, before e",
          "Move b to the rank of e, after e"
        ])
        const [x, y] = middle(scene, "nodes/b")
        yield* Effect.forEach(moves, (choice) =>
          Effect.gen(function*() {
            const at = yield* Drag.targetOf(target, model, scene, "nodes/b", { x, y }, choice)
            const last = yield* Stream.runLast(Drag.play(target, model, scene, "nodes/b", walk({ x, y }, at)))
            const dropped = Option.getOrThrow(Option.flatMap(last, (p) => p.choice))
            expect(dropped.key).toBe(choice.key)
            const drawn = yield* target.render(Option.getOrThrow(target.apply(model, dropped)), scene)
            expect(middle(drawn, "nodes/b")).toEqual([at.x, at.y])
            expect(middle(drawn, "nodes/d")[0]).toBeCloseTo(drawn.points["origin"]?.x ?? NaN, 3)
          }), { concurrency: 1, discard: true })
      }), { concurrency: 1, discard: true }).pipe(Effect.provide(Testing.fixedText())))
})
