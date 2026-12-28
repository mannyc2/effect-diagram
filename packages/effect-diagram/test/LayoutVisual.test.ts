import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing/text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { isPath, isRect, isText } from "./tags.ts"

const box = (id: string, width: number, height: number) => Visual.rect({ width, height }).pipe(Visual.withId(id))

/** A solver that gives every graph these places (the middles of its nodes), ways and labels, in a frame of 300 by 150. */
const placing = (
  x: ReadonlyArray<number>,
  y: ReadonlyArray<number>,
  routes: ReadonlyArray<Float64Array> = [],
  labels?: ReadonlyArray<number>
) =>
  Layer.succeed(
    Solver.Solver,
    Solver.Solver.of({
      capabilities: { honours: new Set(["Port"]), interactive: false, incremental: false, deterministic: true },
      solve: () =>
        Effect.succeed({
          width: 300,
          height: 150,
          x: Float64Array.from(x),
          y: Float64Array.from(y),
          routes,
          labels: labels && Float64Array.from(labels),
          groups: new Float64Array(0),
          unmet: []
        })
    })
  )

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
      expect(Array.some(scene.marks, (m) => isText(m) && Array.join(m.lines, " ") === "next")).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph puts a label with half a place where one with none goes, in the middle of its line", () =>
    Effect.gen(function*() {
      // From a's right side at 60, 15 to b's left side at 140, 15, in one curve and in two that meet at 100, 15.
      const one = Float64Array.of(60, 15, 90, 15, 110, 15, 140, 15)
      const two = Float64Array.of(60, 15, 70, 15, 90, 15, 100, 15, 110, 15, 130, 15, 140, 15)
      const labelled = [[one, undefined], [two, undefined], [two, [NaN, NaN]], [two, [100, NaN]], [two, [
        NaN,
        15
      ]]] as const
      for (const [line, labels] of labelled) {
        const graph = Layout.visualGraph({
          key: `labelled ${line.length} ${String(labels)}`,
          version: 1,
          nodes: [{ id: "a", visual: box("a", 60, 30) }, { id: "b", visual: box("b", 60, 30) }],
          edges: [{ id: "ab", from: "a", to: "b", label: box("word", 20, 10) }]
        })
        const scene = yield* Visual.compile(graph).pipe(Effect.provide(placing([30, 170], [15, 15], [line], labels)))
        const at = Array.map(Array.filter(scene.marks, isRect), ({ id, x, y }) => [id, x, y])
        expect(at).toEqual([["a", 0, 0], ["b", 140, 0], ["word", 90, 10]])
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph with no engine named is placed by the Solver in context", () =>
    Effect.gen(function*() {
      const asked: Array<Solver.Request> = []
      const spy = Layer.succeed(
        Solver.Solver,
        Solver.Solver.of({
          capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
          solve: (request) => {
            asked.push(request)
            // a, 100 by 50, at 10, 20; b, 60 by 30, at 200, 90: their middles.
            return Effect.succeed({
              width: 300,
              height: 150,
              x: Float64Array.of(60, 230),
              y: Float64Array.of(45, 105),
              routes: [],
              groups: new Float64Array(0),
              unmet: []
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
      const rect = (id: string) => Array.findFirst(scene.marks, (m) => m.id === id && isRect(m))
      expect(Option.map(rect("a"), (m) => (isRect(m) ? [m.x, m.y] : []))).toEqual(Option.some([10, 20]))
      expect(Option.map(rect("b"), (m) => (isRect(m) ? [m.x, m.y] : []))).toEqual(Option.some([200, 90]))
      // Its line was given no way, so there is none to draw.
      expect(Array.some(scene.marks, isPath)).toBe(false)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph's ports are anchors of their own, on the sides they name", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "ported",
        version: 1,
        nodes: [
          { id: "a", visual: box("a", 100, 50), ports: [{ id: "out", side: "right" }] },
          { id: "b", visual: box("b", 60, 30), ports: [{ id: "in", side: "left" }, { id: "spare", side: "top" }] }
        ],
        edges: [{ id: "ab", from: "a", to: "b", fromPort: "out", toPort: "in" }]
      })
      const prepared = yield* Visual.prepare(graph)
      const box_ = (name: string) => Option.getOrThrow(prepared.boxOf(name))
      const a = box_("a")
      const b = box_("b")
      expect(box_("a.out").x).toBeCloseTo(a.x + a.width, 6)
      expect(box_("b.in").x).toBeCloseTo(b.x, 6)
      // A port no line uses sits in the middle of its side.
      expect(box_("b.spare").y).toBeCloseTo(b.y, 6)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualGraph fails by the name of a node that its solver gives no place", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "short",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 100, 50) }, { id: "b", visual: box("b", 60, 30) }],
        edges: [{ id: "ab", from: "a", to: "b" }]
      })
      for (const x of [[60], [60, NaN]]) {
        const error = yield* Effect.flip(Visual.compile(graph).pipe(Effect.provide(placing(x, [45, 105]))))
        expect([error.reason, error.node]).toEqual(["Unresolved", "b"])
      }
      // What a service that is busy answers, for a placement.
      const busy = Layer.succeed(
        Solver.Solver,
        Solver.Solver.of({
          capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
          solve: () => Effect.succeed(JSON.parse(`{ "error": "busy" }`))
        })
      )
      const error = yield* Effect.flip(Visual.compile(graph).pipe(Effect.provide(busy)))
      expect([error.reason, error.node]).toEqual(["Unresolved", "layered"])
    }).pipe(Effect.provide(Testing.fixedText())))

  // b, 100 by 60, from 200, 0 to 300, 60, and a line into the middle of its left side, 200, 30. Of that side's three
  // ports the middle one in order is the line's; the others share what is left of it, 30 px over the line and 30 under.
  // Two alone on the top split its 100 px in thirds, and one with an offset is there: 20 px along the bottom.
  it.effect("visualGraph spreads the ports no line uses along their side, among those that lines use", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "spare",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 100, 50) }, {
          id: "b",
          visual: box("b", 100, 60),
          ports: [
            { id: "below", side: "left", order: 2 },
            { id: "in", side: "left", order: 1 },
            { id: "above", side: "left", order: 0 },
            { id: "first", side: "top" },
            { id: "second", side: "top" },
            { id: "tap", side: "bottom", offset: 20 }
          ]
        }],
        edges: [{ id: "ab", from: "a", to: "b", toPort: "in" }]
      })
      const straight = Float64Array.of(100, 30, 130, 30, 170, 30, 200, 30)
      const prepared = yield* Visual.prepare(graph).pipe(Effect.provide(placing([50, 250], [30, 30], [straight])))
      const at = (port: string) => {
        const { x, y } = Option.getOrThrow(prepared.boxOf(`b.${port}`))
        return [Math.round(x), Math.round(y)]
      }
      expect(Array.map(["above", "in", "below", "first", "second", "tap"], at)).toEqual([
        [200, 15],
        [200, 30],
        [200, 45],
        [233, 0],
        [267, 0],
        [220, 60]
      ])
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
  // pinned, at 92, 0; a pinned with its middle at -50, 40, so its top-left at -70, 30. The graph's frame runs from -70 to b's right, 152, across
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
        rules: [{ _tag: "Pin", part: "a", x: -50, y: 40 }]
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
      const line = Array.findFirst(scene.marks, isPath)
      expect([scene.width, scene.height, Option.map(line, (m) => Scene.bounds([m]))]).toEqual([
        272,
        50,
        Option.some({ x: 90, y: 15, width: 122, height: 25 })
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
