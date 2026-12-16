import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

const box = (id: string, width: number, height: number) => Visual.rect({ width, height }).pipe(Visual.withId(id))

describe("Layout's visual bridges", () => {
  it.effect("visualGraph lays measured nodes out with an engine, labels at their edges", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "two",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 100, 50) }, { id: "b", visual: box("b", 60, 30) }],
        edges: [{ id: "ab", from: "a", to: "b", label: "next" }]
      })
      const scene = yield* Visual.compile(graph)
      expect(scene.height).toBeGreaterThan(80)
      const at = (id: string) => Array.findFirst(scene.marks, (m) => m.id === id)
      expect(at("a")._tag).toBe("Some")
      expect(at("b")._tag).toBe("Some")
      expect(Array.some(scene.marks, (m) => m._tag === "Text" && Array.join(m.lines, " ") === "next")).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph with no engine named is placed by the Solver in context", () =>
    Effect.gen(function*() {
      const asked: Array<Solver.LayoutRequest> = []
      const spy = Layer.succeed(
        Solver.Solver,
        Solver.Solver.of({
          capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
          solve: (request) => {
            asked.push(request)
            return Effect.succeed({
              nodes: {
                a: { id: "a", box: { x: 10, y: 20, width: 100, height: 50 } },
                b: { id: "b", box: { x: 200, y: 90, width: 60, height: 30 } }
              },
              edges: {},
              size: { width: 300, height: 150 },
              unhonored: []
            })
          }
        })
      )
      const graph = Layout.visualGraph({
        key: "spied",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 100, 50) }, { id: "b", visual: box("b", 60, 30) }],
        edges: [{ id: "ab", from: "a", to: "b" }]
      })
      const scene = yield* Visual.compile(graph).pipe(Effect.provide(spy))
      expect(Array.map(asked, (r) => Array.map(r.nodes, (n) => n.id))).toEqual([["a", "b"]])
      const rect = (id: string) => Array.findFirst(scene.marks, (m) => m.id === id && m._tag === "Rect")
      expect(Option.map(rect("a"), (m) => (m._tag === "Rect" ? [m.x, m.y] : []))).toEqual(Option.some([10, 20]))
      expect(Option.map(rect("b"), (m) => (m._tag === "Rect" ? [m.x, m.y] : []))).toEqual(Option.some([200, 90]))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph's ports are anchors of their own, on the sides a PortConstraint fixes", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "ported",
        version: 1,
        nodes: [
          { id: "a", visual: box("a", 100, 50), ports: [{ id: "out", side: "right" }] },
          { id: "b", visual: box("b", 60, 30), ports: [{ id: "in", side: "left" }, { id: "spare", side: "top" }] }
        ],
        edges: [{ id: "ab", from: "a", to: "b", fromPort: "out", toPort: "in" }],
        rules: [
          { _tag: "PortConstraint", node: "a", mode: "FIXED_SIDE" },
          { _tag: "PortConstraint", node: "b", mode: "FIXED_SIDE" }
        ]
      })
      const prepared = yield* Visual.prepare(graph)
      const box_ = (name: string) => prepared.boxOf(name)
      const a = box_("a")
      const b = box_("b")
      const out = box_("a.out")
      const into = box_("b.in")
      const spare = box_("b.spare")
      expect(out._tag === "Some" && a._tag === "Some" && out.value.x).toBeCloseTo(
        a._tag === "Some" ? a.value.x + a.value.width : NaN,
        6
      )
      expect(into._tag === "Some" && b._tag === "Some" && into.value.x).toBeCloseTo(
        b._tag === "Some" ? b.value.x : NaN,
        6
      )
      // A port no line uses sits in the middle of its side.
      expect(spare._tag === "Some" && b._tag === "Some" && spare.value.y).toBeCloseTo(
        b._tag === "Some" ? b.value.y : NaN,
        6
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualTrack puts measured items on named lines", () =>
    Effect.gen(function*() {
      const track = Layout.visualTrack({
        key: "row",
        version: 1,
        tracks: { x: ["one", "two"], y: ["row"], gap: { x: 20, y: 0 } },
        items: [
          { id: "p", visual: box("p", 40, 20), x: { on: "one" }, y: { on: "row" } },
          { id: "q", visual: box("q", 30, 20), x: { on: "two" }, y: { on: "row" } }
        ]
      })
      const scene = yield* Visual.compile(track)
      expect(scene.width).toBeGreaterThanOrEqual(90)
    }).pipe(Effect.provide(Testing.fixedText())))

  // The manual engine honours `Pin` and keeps a box pinned past the top-left where it is pinned. Its grid has two
  // columns (the ceiling of √2), each cell as wide as the widest node and the node spacing, 60 + 32: b, second and not
  // pinned, at 92, 0; a pinned with its top-left at -70, 30. The graph's frame runs from -70 to b's right, 152, across
  // and from 0 to a's bottom, 50, down: 222 by 50, everything in it 70 px right of where the engine put it. Beside a
  // 50 px square in a row it starts at 50: a at 50, 30, b at 212, 0, and the line from a's right, 90, 40, to b's left,
  // 212, 15. As it was, the graph's box was 152 wide, from the far edges alone, and a was drawn 70 px left of it, over
  // the square.
  it.effect("visualGraph frames a box an engine pinned past the top-left, so nothing of it spills out", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "pinned",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 40, 20) }, { id: "b", visual: box("b", 60, 30) }],
        edges: [{ id: "ab", from: "a", to: "b" }],
        engine: Layout.manual,
        rules: [{ _tag: "Pin", node: "a", at: { x: -70, y: 30 } }]
      }).pipe(Visual.withId("g"))
      const row = Visual.row([box("left", 50, 50), graph])
      const prepared = yield* Visual.prepare(row)
      expect(Array.map(["left", "g", "a", "b"], (id) => Option.getOrUndefined(prepared.boxOf(id)))).toEqual([
        { x: 0, y: 0, width: 50, height: 50 },
        { x: 50, y: 0, width: 222, height: 50 },
        { x: 50, y: 30, width: 40, height: 20 },
        { x: 212, y: 0, width: 60, height: 30 }
      ])
      const scene = yield* Visual.compile(row)
      const line = Array.findFirst(scene.marks, (m) => m._tag === "Path")
      expect([scene.width, scene.height, Option.map(line, (m) => Scene.bounds([m]))]).toEqual([
        272,
        50,
        Option.some({ x: 90, y: 15, width: 122, height: 25 })
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
