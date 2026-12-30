/**
 * A look's finish (`Look.finish`) on a live board and in a drawing whose parts are pressed. It is laid on as a view
 * draws and never kept: the board's scene, its parts and its boxes stay as they are without one. So a look that changes
 * nothing else lays nothing out, and undo leaves the drawing as it was.
 *
 * The Kanban board, 640 px wide: Write the docs (`cards/docs`) is 192 by 56 at (32, 76). The finish draws a surface as
 * paper with an open edge, over a sheet and under a frame.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardView from "@effect-diagram/board/BoardView"
import { partsOf } from "@effect-diagram/board/ui"
import * as TestBoard from "@effect-diagram/board/ui/testing"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Kanban } from "../kanban.ts"

const kanban = Kanban.guide.example as Kanban
const finish = {
  colors: { paper: { light: "#fffdf6" }, ink: { light: "#2b2a28" } },
  surfaces: { surface: [{ fill: "paper" }, { name: "edge", open: true, stroke: "ink", strokeWidth: 2 }] },
  line: { stroke: "ink" },
  sheet: [{ name: "ground", fill: "paper" }],
  frame: [{ name: "rim", stroke: "ink", strokeWidth: 8 }]
} satisfies Scene.Finish
const LAID = [{ op: "add", path: "/finish", value: finish }] as const
/** The edge the finish draws round Write the docs' box. */
const EDGE = "cards/docs#box#edge"

const board = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, animate: false })
  const seen = yield* TestBoard.mount(recorded, BoardView.make(recorded.board))
  return { ...recorded, seen, scene: Effect.map(SubscriptionRef.get(recorded.board.state), (s) => s.scene) }
})
const layers = Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)

describe("a finish on a live board", () => {
  it.effect("is painted by a change of the look with nothing laid out, and undone whole", () =>
    Effect.gen(function*() {
      const { board: b, cost, events, scene, seen } = yield* board
      const plain = { scene: yield* scene, marks: seen.marks() }
      const { draws } = cost()
      yield* b.restyle(LAID)
      yield* seen.frame()
      expect(cost().draws).toBe(draws)
      const inked = yield* scene
      expect(inked.finish).toEqual(finish)
      expect(Array.map(inked.marks, (m) => m.id)).toEqual(Array.map(plain.scene.marks, (m) => m.id))
      expect(yield* events).toContainEqual(expect.objectContaining({ _tag: "Restyled", patch: LAID }))

      // The card is its paper and its edge, each in the finish's own colour and as easy to take hold of.
      const [paper, edge] = Array.map(["cards/docs#box", EDGE], (id) => seen.marks().get(id))
      expect(paper?.["style"]).toContain("#fffdf6")
      expect(edge?.["style"]).toContain("#2b2a28")
      expect([paper?.["data-drag"], edge?.["data-drag"]]).toEqual(["", ""])

      yield* b.undo
      yield* seen.frame()
      expect((yield* scene).finish).toBeUndefined()
      expect(seen.marks()).toEqual(plain.marks)
    }).pipe(Effect.scoped, Effect.provide(layers)))

  it.effect("keeps its sheet and its frame where they are while the camera moves the drawing", () =>
    Effect.gen(function*() {
      const { board: b, seen } = yield* board
      yield* b.restyle(LAID)
      yield* seen.wheel({ x: 100, y: 60 }, -40)
      expect(seen.camera().zoom).toBeGreaterThan(1)
      // The drawing's own plane, which the camera maps, in the box of the same class.
      const plane = Locator.and(Locator.tag("g"), Locator.attr("class", "ed-plane"))
      const inPlane = (inner: Locator.Locator) => seen.page.all(Locator.inside(plane, inner)).length
      for (const id of ["~sheet", "~frame"]) {
        const layer = Locator.attr("data-group", id)
        expect([id, seen.page.all(layer).length, inPlane(layer)]).toEqual([id, 1, 0])
      }
      expect(inPlane(Locator.attr("data-mark", EDGE))).toBe(1)
    }).pipe(Effect.scoped, Effect.provide(layers)))

  it.effect("stays on through a drag, the preview's marks and the dropped ones", () =>
    Effect.gen(function*() {
      const { board: b, frames, scene, seen } = yield* board
      yield* b.restyle(LAID)
      yield* seen.frame()
      const from = (yield* frames).length
      yield* seen.drag({ x: 128, y: 94 }, { x: 330, y: 160 })
      const shown = Array.drop(yield* frames, from)
      expect(shown.length).toBeGreaterThan(4)
      expect(Array.every(shown, (s) => s.finish !== undefined)).toBe(true)
      expect((yield* scene).finish).toEqual(finish)
      expect(seen.marks().get(EDGE)?.["style"]).toContain("#2b2a28")
    }).pipe(Effect.scoped, Effect.provide(layers)))
})

describe("a finish on a drawing whose parts are pressed", () => {
  it("is painted, and changes nothing of what is pressed, how it is named or what takes a press beside it", () => {
    const boxed = (part: string, x: number): Scene.Rect => ({
      _tag: "Rect",
      id: part,
      part,
      role: "node",
      label: part,
      x,
      y: 30,
      width: 50,
      height: 40,
      paint: { fill: "surface" }
    })
    const line: Scene.Path = {
      _tag: "Path",
      id: "line",
      part: "line",
      role: "edge",
      label: "then",
      outline: Scene.polyline([{ x: 60, y: 50 }, { x: 140, y: 50 }]),
      paint: { stroke: "border" }
    }
    const plain: Scene.Scene = { ...Scene.empty(200, 100), marks: [line, boxed("a", 10), boxed("b", 140)] }
    // Lines alone: a surface is its edge.
    const outlined = { ...finish, surfaces: { surface: [{ name: "edge", open: true, stroke: "ink", strokeWidth: 2 }] } }
    const before = partsOf(plain)
    for (const worn of [finish, outlined]) {
      const parts = partsOf({ ...plain, finish: worn })
      expect(parts.pressed).toEqual(before.pressed)
      expect(parts.attrs).toEqual(before.attrs)
      const beside = (p: typeof parts) => Array.filter(p.pieces, (piece) => piece.clear === true)
      expect(beside(parts)).toEqual(beside(before))
      // The box's edge is painted, and takes a press as the box does: nothing about it says otherwise.
      const own = Array.flatMap(parts.pieces, (p) => (p.part === "a" && p.clear !== true ? p.shapes : []))
      const edge = Array.filter(own, (s) => String.includes("#2b2a28")(s.attrs["style"] ?? ""))
      expect(Array.map(edge, (s) => [s.tag, s.attrs["pointer-events"]])).toEqual([["path", undefined]])
    }
  })
})
