/**
 * Layout: the four freedoms on graph fixtures, run through `Layout` (pins on one axis, both and per form; ports
 * before, after, start and end; per-group direction and engine; a custom engine), and the layered engine's Align and
 * Rank. Picking an engine and the small helpers are in LayoutHelpers.test.ts.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Random from "effect/Random"
import { at, edge, end, fan, grouped, H, node, place, SPACING, W } from "./fixtures.ts"

const isKernelSlice = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("KernelSlice")

describe("layout freedom: pins", () => {
  it.effect("pins one axis and leaves the other to the engine", () =>
    Effect.gen(function*() {
      const free = yield* place(Layout.layered, fan)
      const pinned = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300 }])
      expect(at(fan, pinned, "c")[0]).toBeCloseTo(300)
      expect(at(fan, pinned, "c")[1]).toBeCloseTo(at(fan, free, "c")[1])
      expect(pinned.unmet).toEqual([])
      const along = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "c", y: 260 }])
      expect(at(fan, along, "c")[1]).toBeCloseTo(260)
    }))

  it.effect("pins both axes", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300, y: 260 }])
      expect(at(fan, placed, "c")).toEqual([300, 260])
      expect(placed.unmet).toEqual([])
      const manual = yield* place(Layout.manual, fan, [{ _tag: "Pin", part: "a", x: 100, y: 50 }, {
        _tag: "Pin",
        part: "b",
        y: 200
      }])
      expect(at(fan, manual, "a")).toEqual([100, 50])
      expect(at(fan, manual, "b")[1]).toBe(200)
    }))

  it.effect("meets a pin with its neighbours before zero: the drawing keeps its frame and says where it starts", () =>
    Effect.gen(function*() {
      // By hand: boxes 60 by 30, ranks 48 apart, nodes 24. c in the third rank at y 0, so b is 78 above it and a 156, its
      // top at -171. d at x 0 in b's rank, so b is 84 to its left at the least, its left edge at -114 or before.
      const along = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "c", y: 0 }])
      expect(Array.map(["a", "b", "c", "d"], (id) => at(fan, along, id)[1])).toEqual([-156, -78, 0, -78])
      expect(along.origin).toEqual({ x: 0, y: -171 })
      const across = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "d", x: 0 }])
      expect(at(fan, across, "d")[0]).toBe(0)
      expect(at(fan, across, "b")[0]).toBeLessThanOrEqual(-84)
      expect(across.origin?.x).toBeLessThanOrEqual(-114)
      for (const placed of [along, across]) expect([placed.unmet, placed.problems]).toEqual([[], undefined])
    }))

  it.effect("puts one pinned part where it was asked to be, on either axis, in every direction, or says it did not", () =>
    Effect.gen(function*() {
      const graphs = Array.flatMap(["TB", "BT", "LR", "RL"] as const, (direction) => [
        { ...fan, direction },
        {
          ...fan,
          direction,
          nodes: Array.map(fan.nodes, (n, i) => ({ ...n, width: 30 + 25 * i, height: 60 - 12 * i }))
        },
        { ...fan, direction, edges: [...fan.edges, edge("d", "c"), edge("c", "a")] }
      ])
      const cases = Array.flatMap(
        [Layout.layered, Layout.manual],
        (engine) =>
          Array.flatMap(
            graphs,
            (graph) =>
              Array.flatMap(graph.nodes, ({ id }) =>
                Array.flatMap(["x", "y"] as const, (axis) =>
                  Array.map([-90, 0, 35, 400], (to) => ({ engine, graph, id, axis, to }))))
          )
      )
      const missed: Array<string> = []
      for (const { axis, engine, graph, id, to } of cases) {
        const placed = yield* place(engine, graph, [{ _tag: "Pin", part: id, [axis]: to }])
        const off = Math.abs(at(graph, placed, id)[axis === "x" ? 0 : 1] - to)
        if (off > 0.5) missed.push(`${engine.name} ${graph.direction} ${id} ${axis}=${to}: ${off} px off`)
      }
      expect({ missed, tried: cases.length }).toEqual({ missed: [], tried: 768 })
    }))

  it.effect("reports a pin another pin leaves no room for as pin-against-flow instead of breaking the ranks", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, fan, [
        { _tag: "Pin", part: "a", y: 0 },
        { _tag: "Pin", part: "c", y: 0 }
      ])
      expect(placed.unmet).toEqual([])
      expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["pin-against-flow", "/layout/rules/1"]])
      expect(at(fan, placed, "a")[1]).toBe(0)
      expect(at(fan, placed, "c")[1]).toBeGreaterThan(at(fan, placed, "b")[1])
    }))

  it.effect("meets a pin and an align over its part together, and says which wins where they clash", () =>
    Effect.gen(function*() {
      // One pin on the align's line: both hold.
      const one = yield* place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300 }, {
        _tag: "Align",
        targets: ["a", "c"],
        axis: "x"
      }])
      expect([at(fan, one, "a")[0], at(fan, one, "c")[0]]).toEqual([300, 300])
      expect([one.unmet, one.problems]).toEqual([[], undefined])
      // Two pins apart: the later align moves the earlier pin's part to the later pin's line.
      const apart: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "a", x: 100 }, { _tag: "Pin", part: "c", x: 300 }]
      const align: Layout.Rule = { _tag: "Align", targets: ["a", "c"], axis: "x" }
      const later = yield* place(Layout.layered, fan, [...apart, align])
      expect([at(fan, later, "a")[0], at(fan, later, "c")[0]]).toEqual([300, 300])
      expect(later.unmet).toEqual([])
      expect(Array.map(later.problems ?? [], (p) => [p.code, p.at, p.related])).toEqual([
        ["clash", "/layout/rules/0", ["/layout/rules/2"]]
      ])
      // The pins after the align: they keep their parts, and the align is the one that loses.
      const first = yield* place(Layout.layered, fan, [align, ...apart])
      expect([at(fan, first, "a")[0], at(fan, first, "c")[0]]).toEqual([100, 300])
      expect(Array.map(first.problems ?? [], (p) => [p.code, p.at, p.related])).toEqual([
        ["clash", "/layout/rules/0", ["/layout/rules/1"]]
      ])
    }))

  it.effect("lines an align up with the last pin across the flow, wherever a pin along the flow is", () =>
    Effect.gen(function*() {
      const a: Layout.Rule = { _tag: "Pin", part: "a", x: 100 }
      const c: Layout.Rule = { _tag: "Pin", part: "c", x: 300 }
      const down: Layout.Rule = { _tag: "Pin", part: "a", y: 0 }
      const align: Layout.Rule = { _tag: "Align", targets: ["a", "c"], axis: "x" }
      // c's pin is the last of the two across, so its line is the one, and a's pin across loses to the align.
      for (const rules of [[a, c, down, align], [a, c, align, down]]) {
        const placed = yield* place(Layout.layered, fan, rules)
        expect([at(fan, placed, "a"), at(fan, placed, "c")[0]]).toEqual([[300, 0], 300])
        expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["clash", "/layout/rules/0"]])
      }
    }))

  it.effect("applies a pin with a form only in that form", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "c", x: 300, form: "wide" }]
      const free = yield* place(Layout.layered, fan)
      expect(at(fan, yield* place(Layout.layered, { ...fan, form: "wide" }, rules), "c")[0]).toBeCloseTo(300)
      expect(at(fan, yield* place(Layout.layered, { ...fan, form: "narrow" }, rules), "c")).toEqual(at(fan, free, "c"))
      expect(at(fan, yield* place(Layout.layered, fan, rules), "c")).toEqual(at(fan, free, "c"))
    }))
})

describe("layout freedom: ports", () => {
  // a→b, a→c, a→d: the ports asked for on a's end of a→b.
  const out: Layout.Graph = { ...fan, edges: [edge("a", "b"), edge("a", "c"), edge("a", "d")] }
  const side = (direction: Layout.Direction, side: Layout.Side) => {
    const graph = { ...out, direction }
    return Effect.map(place(Layout.layered, graph, [{ _tag: "Port", lines: ["ab"], end: "from", side }]), (placed) => {
      const [ax, ay] = at(graph, placed, "a")
      const [px, py] = end(placed, graph, "ab")
      const near = (v: number, w: number) => Math.abs(v - w) < 0.5
      return near(py, ay + H / 2)
        ? "bottom"
        : near(py, ay - H / 2)
        ? "top"
        : near(px, ax - W / 2)
        ? "left"
        : near(px, ax + W / 2)
        ? "right"
        : "inside"
    })
  }

  it.effect("puts a line's end on the flow-relative side, and turns it with the direction", () =>
    Effect.gen(function*() {
      const flow: ReadonlyArray<Layout.Side> = ["after", "before", "start", "end"]
      const sides = (direction: Layout.Direction) => Effect.forEach(flow, (s) => side(direction, s), { concurrency: 1 })
      expect(yield* sides("TB")).toEqual(["bottom", "top", "left", "right"])
      expect(yield* sides("LR")).toEqual(["right", "left", "top", "bottom"])
      expect(yield* sides("BT")).toEqual(["top", "bottom", "left", "right"])
    }))

  it.effect("keeps fixed sides fixed", () =>
    Effect.gen(function*() {
      expect(yield* side("LR", "left")).toBe("left")
      expect(yield* side("TB", "right")).toBe("right")
      expect(yield* side("BT", "bottom")).toBe("bottom")
    }))

  it.effect("orders the ends on one side", () =>
    Effect.gen(function*() {
      const rules = (first: number, second: number): ReadonlyArray<Layout.Rule> => [
        { _tag: "Port", lines: ["ab"], end: "from", side: "end", order: first },
        { _tag: "Port", lines: ["ac"], end: "from", side: "end", order: second }
      ]
      const ys = (first: number, second: number) =>
        Effect.map(
          place(Layout.layered, out, rules(first, second)),
          (placed) => [end(placed, out, "ab")[1], end(placed, out, "ac")[1]]
        )
      const [ab, ac] = yield* ys(0, 1)
      expect(ab).toBeLessThan(ac ?? NaN)
      const [ab2, ac2] = yield* ys(1, 0)
      expect(ab2).toBeGreaterThan(ac2 ?? NaN)
    }))

  it.effect("routes the other end of a ported line to its own side", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, out, [{ _tag: "Port", lines: ["ab"], end: "to", side: "start" }])
      const [bx] = at(out, placed, "b")
      expect(end(placed, out, "ab", true)[0]).toBeCloseTo(bx - W / 2)
    }))
})

describe("layout freedom: groups", () => {
  const inside = (placed: Layout.Placed, graph: Layout.Graph, id: string) => {
    const [x, y] = at(graph, placed, id)
    const [gx, gy, gw, gh] = placed.groups
    return x - W / 2 >= (gx ?? NaN) && x + W / 2 <= (gx ?? 0) + (gw ?? 0) && y - H / 2 >= (gy ?? NaN) &&
      y + H / 2 <= (gy ?? 0) + (gh ?? 0)
  }

  it.effect("lays a group out in its own direction", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, grouped, [{ _tag: "Group", group: "g", direction: "LR" }])
      const [x, y, z] = Array.map(["x", "y", "z"], (id) => at(grouped, placed, id))
      expect(x?.[1]).toBeCloseTo(y?.[1] ?? NaN)
      expect(y?.[1]).toBeCloseTo(z?.[1] ?? NaN)
      expect(x?.[0]).toBeLessThan(y?.[0] ?? NaN)
      expect(y?.[0]).toBeLessThan(z?.[0] ?? NaN)
      expect(Array.every(["x", "y", "z"], (id) => inside(placed, grouped, id))).toBe(true)
      expect(at(grouped, placed, "s")[1]).toBeLessThan(placed.groups[1] ?? NaN)
    }))

  it.effect("lays a group out with its own engine", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, grouped, [{ _tag: "Group", group: "g", engine: "grid" }])
      const [x, y, z] = Array.map(["x", "y", "z"], (id) => at(grouped, placed, id))
      // Two columns: z wraps under x.
      expect(x?.[1]).toBeCloseTo(y?.[1] ?? NaN)
      expect(z?.[0]).toBeCloseTo(x?.[0] ?? NaN)
      expect(z?.[1]).toBeGreaterThan(x?.[1] ?? NaN)
      expect(Array.every(["x", "y", "z"], (id) => inside(placed, grouped, id))).toBe(true)
    }))

  it.effect("boxes groups round their members when the engine lays out flat", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.manual, grouped)
      expect(placed.groups[2]).toBeGreaterThan(0)
      expect(Array.every(["x", "y", "z"], (id) => inside(placed, grouped, id))).toBe(true)
    }))

  it.effect("comes back unmet for a rule over parts in and out of a group: each level meets only its share", () =>
    Effect.gen(function*() {
      const across: Layout.Rule = { _tag: "Align", targets: ["s", "y"], axis: "y" }
      const within: Layout.Rule = { _tag: "Align", targets: ["x", "z"], axis: "x" }
      expect((yield* place(Layout.layered, grouped, [across])).unmet).toEqual([across])
      expect((yield* place(Layout.layered, grouped, [within])).unmet).toEqual([])
    }))

  it.effect("routes lines that cross into a group to the part inside", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, grouped, [{ _tag: "Group", group: "g", direction: "LR" }])
      const [xx, xy] = at(grouped, placed, "x")
      const [px, py] = end(placed, grouped, "sx", true)
      expect(Math.abs(px - xx) <= W / 2 + 0.5 && Math.abs(py - xy) <= H / 2 + 0.5).toBe(true)
    }))

  it.effect("draws a line between a part and its own group straight to the nearest border it has a clear way to", () =>
    Effect.gen(function*() {
      // By hand: x, y and z one under another, 60 by 30, their group 16 px round them. y has a part above and below, so
      // its line goes out to the right; z's goes down; the group's to x comes in from the right, as its label is above.
      const graph = { ...grouped, edges: [...grouped.edges, edge("y", "g"), edge("z", "g"), edge("g", "x")] }
      const placed = yield* place(Layout.layered, graph)
      const x = at(graph, placed, "x")
      const y = at(graph, placed, "y")
      const z = at(graph, placed, "z")
      const ends = (id: string) => [end(placed, graph, id), end(placed, graph, id, true)]
      expect(ends("yg")).toEqual([[y[0] + 30, y[1]], [y[0] + 46, y[1]]])
      expect(ends("zg")).toEqual([[z[0], z[1] + 15], [z[0], z[1] + 31]])
      expect(ends("gx")).toEqual([[x[0] + 46, x[1]], [x[0] + 30, x[1]]])
      expect(placed.problems).toBeUndefined()
    }))
})

/** How far a point is from a box's border, in px, on either side of it. */
const offBorder = ([cx, cy, w, h]: readonly [number, number, number, number], [x, y]: readonly [number, number]) => {
  const dx = Math.abs(x - cx) - w / 2
  const dy = Math.abs(y - cy) - h / 2
  return dx <= 0 && dy <= 0 ? Math.min(-dx, -dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0))
}

/** The lines of a placement that start or end more than half a pixel off the border of what they join. */
const loose = (graph: Layout.Graph, placed: Layout.Placed): ReadonlyArray<string> => {
  const boxes = new Map<string, readonly [number, number, number, number]>([
    ...Array.map(graph.nodes, (n, i) => [n.id, [placed.x[i] ?? NaN, placed.y[i] ?? NaN, n.width, n.height]] as const),
    ...Array.map(graph.groups, (g, i) => {
      const [x = NaN, y = NaN, w = NaN, h = NaN] = placed.groups.slice(4 * i, 4 * i + 4)
      return [g.id, [x + w / 2, y + h / 2, w, h]] as const
    })
  ])
  const meets = (id: string, p: readonly [number, number]) => offBorder(boxes.get(id) ?? [NaN, NaN, NaN, NaN], p) <= 0.5
  const off = Array.filter(
    graph.edges,
    (e) => !(meets(e.from, end(placed, graph, e.id)) && meets(e.to, end(placed, graph, e.id, true)))
  )
  return Array.map(off, (e) => e.id)
}

const DIRECTIONS = ["TB", "BT", "LR", "RL"] as const

/** Parts in one to four groups, some of them in another and half with a direction of their own, and lines between any. */
const tangle = Effect.gen(function*() {
  const below = (n: number) => Effect.map(Random.next, (r) => Math.floor(r * n))
  const any = <A>(xs: ReadonlyArray<A>, or: A) => Effect.map(below(xs.length), (i) => xs[i] ?? or)
  const groups: Array<Layout.Graph["groups"][number]> = []
  const rules: Array<Layout.Rule> = []
  for (let i = yield* below(4); i >= 0; i--) {
    const inside = groups.length > 0 && (yield* below(5)) < 2
    const parent = inside ? (yield* any(groups, groups[0]))?.id : undefined
    const id = `g${i}`
    groups.push({ id, padding: 16, ...(parent !== undefined && { parent }) })
    if ((yield* below(2)) === 0) rules.push({ _tag: "Group", group: id, direction: yield* any(DIRECTIONS, "TB") })
  }
  const nodes: Array<Layout.Graph["nodes"][number]> = []
  for (let i = 2 + (yield* below(14)); i >= 0; i--) {
    const group = (yield* below(10)) < 7 ? (yield* any(groups, groups[0]))?.id : undefined
    const size = { width: 30 + (yield* below(120)), height: 20 + (yield* below(60)) }
    nodes.push({ id: `n${i}`, ...size, ...(group !== undefined && { group }) })
  }
  const ends = Array.map([...nodes, ...groups], (x) => x.id)
  const edges: Array<Layout.Graph["edges"][number]> = []
  for (let i = yield* below(nodes.length * 2); i >= 0; i--) {
    edges.push({ id: `e${i}`, from: yield* any(ends, "n0"), to: yield* any(ends, "n0") })
  }
  return { direction: yield* any(DIRECTIONS, "TB"), nodes, edges, groups, rules } satisfies Layout.Graph
})

describe("a line laid round a part in its way", () => {
  const turn = (group: string, direction: Layout.Direction): Layout.Rule => ({ _tag: "Group", group, direction })

  it.effect("ends on its box where a lane down the page and one across it leave the same box", () =>
    Effect.gen(function*() {
      // n's side has two lanes: b's runs down the page to its left edge, a's across it to its top.
      const graph: Layout.Graph = {
        direction: "TB",
        nodes: [node("a", "inner"), node("b", "other"), node("c", "inner"), node("n", "outer"), node("d", "other")],
        edges: [edge("n", "a"), edge("b", "n"), edge("a", "c")],
        groups: [
          { id: "outer", padding: 16 },
          { id: "inner", padding: 16, parent: "outer" },
          { id: "other", padding: 16 }
        ],
        rules: [turn("outer", "LR"), turn("inner", "RL"), turn("other", "LR")]
      }
      const placed = yield* place(Layout.layered, graph)
      const [x, y] = at(graph, placed, "n")
      expect(end(placed, graph, "bn", true)).toEqual([x - W / 2, y])
      expect(end(placed, graph, "na")).toEqual([x, y - H / 2])
    }))

  it.effect("stands apart from another that leaves its side, where a part covers the side's middle", () =>
    Effect.gen(function*() {
      // Both lines go round o by a lane right of n and p. n's right side is x 230, y 150 to 250, and p covers y 175 to
      // 225 of it, a touch of 2 px allowed. About the middle they are at 192 and 208: clear of p 31 px lower, so 32 in
      // steps of 4. The outer lane's, two's, is the upper.
      const box = (id: string, width: number, height: number) => ({ id, width, height })
      const pin = (part: string, x: number, y: number): Layout.Rule => ({ _tag: "Pin", part, x, y })
      const graph: Layout.Graph = {
        direction: "TB",
        nodes: [box("n", 60, 100), box("p", 40, 50), box("o", 200, 30), box("t", 60, 30)],
        edges: [{ id: "one", from: "n", to: "t" }, { id: "two", from: "n", to: "t" }],
        groups: [],
        rules: [pin("n", 200, 200), pin("p", 270, 200), pin("o", 190, 320), pin("t", 200, 440)]
      }
      const placed = yield* place(Layout.manual, graph)
      expect([end(placed, graph, "one"), end(placed, graph, "two")]).toEqual([[230, 240], [230, 224]])
    }))

  it.effect("ends on what it joins, whatever the groups and their directions", () =>
    Effect.gen(function*() {
      const found: Array<string> = []
      for (let i = 0; i < 1_000; i++) {
        const graph = yield* Random.withSeed(tangle, i)
        const ids = loose(graph, yield* place(Layout.layered, graph))
        if (ids.length > 0) found.push(`tangle ${i}: ${Array.join(ids, ", ")}`)
      }
      expect(found).toEqual([])
    }))
})

describe("layout freedom: rules that cannot all hold", () => {
  it.effect("says the one a built-in engine drew broken, read off its placement", () =>
    Effect.gen(function*() {
      const three = (edges: Layout.Graph["edges"]): Layout.Graph => ({
        direction: "TB",
        nodes: Array.map(["a", "b", "c"], (id) => node(id)),
        edges,
        groups: [],
        rules: []
      })
      // The line runs b to a, so a, asked before b, is drawn after it.
      const order: Layout.Rule = { _tag: "Order", targets: ["a", "b"], axis: "flow" }
      expect((yield* place(Layout.layered, three([edge("b", "a")]), [order])).unmet).toEqual([order])
      // a is held at 160 and b stays at the top of their rank: their boxes, 30 px tall, share no band.
      const same: Layout.Rule = { _tag: "Rank", targets: ["a", "b"], rank: "same" }
      const pinned = yield* place(Layout.layered, three([]), [same, { _tag: "Pin", part: "a", y: 160 }])
      expect(pinned.unmet).toEqual([same])
      // a sits 188 px past c, as the later rule asks, so not on c's line.
      const line: Layout.Rule = { _tag: "Align", targets: ["a", "c"], axis: "y" }
      const gap: Layout.Rule = { _tag: "Gap", from: "c", to: "a", axis: "y", min: 188 }
      expect((yield* place(Layout.stress, three([edge("a", "b")]), [line, gap])).unmet).toEqual([line])
    }))
})

describe("layout freedom: a custom engine", () => {
  /** Nodes on a diagonal; it routes nothing and honours Pin without meeting it. */
  const diagonal = Layout.engine({
    name: "diagonal",
    honors: ["Pin"],
    run: (graph) =>
      Effect.succeed({
        width: graph.nodes.length * 100,
        height: graph.nodes.length * 100,
        x: Float64Array.from(graph.nodes, (_, i) => i * 100 + W / 2),
        y: Float64Array.from(graph.nodes, (_, i) => i * 100 + H / 2),
        routes: [],
        groups: new Float64Array(0),
        unmet: []
      })
  })

  it.effect("places parts its way, and the composer routes the lines it leaves out", () =>
    Effect.gen(function*() {
      const placed = yield* place(diagonal, fan)
      expect(at(fan, placed, "c")).toEqual([200 + W / 2, 200 + H / 2])
      expect(Array.every(placed.routes, (r) => r.length >= 8)).toBe(true)
      const [ax, ay] = at(fan, placed, "a")
      const [px, py] = end(placed, fan, "ab")
      expect(Math.abs(px - ax) === W / 2 || Math.abs(py - ay) === H / 2).toBe(true)
    }))

  it.effect("comes back unmet for a rule it says it honours but missed", () =>
    Effect.gen(function*() {
      const rule: Layout.Rule = { _tag: "Pin", part: "c", x: 10 }
      expect((yield* place(diagonal, fan, [rule])).unmet).toEqual([rule])
    }))

  it.effect("is heard for what it says of its own accord, as a drawing's engine and as one group's", () =>
    Effect.gen(function*() {
      const said = Problem.make("unhonored", "/edges/xy", "drawn as short as its ends allow")
      const telling = Layout.engine({
        name: "telling",
        honors: [],
        run: (graph) => Effect.map(place(Layout.grid, graph), (placed) => ({ ...placed, problems: [said] }))
      })
      expect((yield* place(telling, fan)).problems).toEqual([said])
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Group", group: "g", engine: "telling" }]
      const placed = yield* Layout.layered.run({ ...grouped, rules }, SPACING, { engines: [telling] })
      expect(placed.problems).toEqual([said])
    }))

  it.effect("reads an Align by the parts' centres, starts or ends, at the sizes the rules give", () =>
    Effect.gen(function*() {
      // Every part's left edge at 0, c 120 wide by its Size rule: the starts line up, the centres and ends do not.
      const lefts = Layout.engine({
        name: "lefts",
        honors: ["Align", "Size"],
        run: (graph) =>
          Effect.succeed({
            width: 120,
            height: graph.nodes.length * 100,
            x: Float64Array.from(graph.nodes, (n) => (n.id === "c" ? 60 : W / 2)),
            y: Float64Array.from(graph.nodes, (_, i) => i * 100 + H / 2),
            routes: [],
            groups: new Float64Array(0),
            unmet: []
          })
      })
      const sized: Layout.Rule = { _tag: "Size", targets: ["c"], width: 120 }
      const align = (at?: "start" | "end"): Layout.Rule => ({
        _tag: "Align",
        targets: ["a", "c"],
        axis: "x",
        ...(at && { at })
      })
      const unmet = (rule: Layout.Rule) => Effect.map(place(lefts, fan, [sized, rule]), (placed) => placed.unmet)
      expect(yield* Effect.all([unmet(align("start")), unmet(align()), unmet(align("end"))], { concurrency: 1 }))
        .toEqual([
          [],
          [align()],
          [align("end")]
        ])
    }))

  it.effect("boxes groups round their members, since it does not honour Group", () =>
    Effect.gen(function*() {
      const placed = yield* place(diagonal, grouped)
      expect(placed.groups[2]).toBeGreaterThan(0)
    }))

  it.effect("runs an engine that waits, finished the same way", () =>
    Effect.gen(function*() {
      const waiting = Layout.engine({
        name: "waiting",
        honors: [],
        run: (graph) => Effect.andThen(Effect.yieldNow, place(Layout.grid, graph))
      })
      const placed = yield* waiting.run({ ...fan }, SPACING)
      expect(placed.routes.length).toBe(fan.edges.length)
      expect(Array.every(placed.routes, (r) => r.length >= 8)).toBe(true)
    }))

  it.effect("finishes an engine's placement at no units of its own, so at the least budget too, and says nothing", () =>
    Effect.gen(function*() {
      // Five nodes on a diagonal, a group round three, no routes and no labels: the composer has the group's box, the
      // routing to do. Finishing is no iteration, so even a budget of 1 unit has room for it.
      const raw: Layout.Placed = {
        width: 430,
        height: 215,
        x: Float64Array.of(0, 100, 200, 300, 400),
        y: Float64Array.of(0, 50, 100, 150, 200),
        routes: Array.map(grouped.edges, () => new Float64Array(0)),
        groups: new Float64Array(4),
        unmet: []
      }
      const waiting = Layout.engine({ name: "raw", honors: [], run: () => Effect.succeed(raw) })
      const least = yield* waiting.run(grouped, SPACING).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.limits(), maxUnits: 1 })
      )
      const whole = yield* waiting.run(grouped, SPACING)
      expect(least).toEqual(whole)
      expect(Array.every(least.routes, (r) => r.length >= 8)).toBe(true)
      expect(least.problems ?? []).toEqual([])
    }))

  it("is picked by name from the settings", () => {
    const { engine, problems } = Layout.pick([Layout.layered, diagonal], { engine: "diagonal" }, Layout.layered)
    expect(engine).toBe(diagonal)
    expect(problems).toEqual([])
  })
})

describe("layered: Align and Rank", () => {
  // Five nodes: a→b, a→c, b→d, c→e.
  const tree: Layout.Graph = {
    direction: "TB",
    nodes: Array.map(["a", "b", "c", "d", "e"], (id) => node(id)),
    edges: [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "e")],
    groups: [],
    rules: []
  }

  it.effect("aligns across the flow: a shared centre, start or end", () =>
    Effect.gen(function*() {
      const centre = yield* place(Layout.layered, tree, [{ _tag: "Align", targets: ["a", "d"], axis: "x" }])
      expect(at(tree, centre, "a")[0]).toBeCloseTo(at(tree, centre, "d")[0])
      expect(centre.unmet).toEqual([])
      const wide: Layout.Graph = {
        ...tree,
        nodes: Array.map(tree.nodes, (n) => (n.id === "d" ? { ...n, width: 120 } : n))
      }
      const start = yield* place(Layout.layered, wide, [{ _tag: "Align", targets: ["a", "d"], axis: "x", at: "start" }])
      expect(at(wide, start, "a")[0] - W / 2).toBeCloseTo(at(wide, start, "d")[0] - 60)
      const finish = yield* place(Layout.layered, wide, [{ _tag: "Align", targets: ["a", "d"], axis: "x", at: "end" }])
      expect(at(wide, finish, "a")[0] + W / 2).toBeCloseTo(at(wide, finish, "d")[0] + 60)
    }))

  it.effect("aligns along the flow as a shared rank", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, tree, [{ _tag: "Align", targets: ["b", "e"], axis: "y" }])
      expect(at(tree, placed, "b")[1]).toBeCloseTo(at(tree, placed, "e")[1])
    }))

  it.effect("ranks parts together, first and last", () =>
    Effect.gen(function*() {
      const same = yield* place(Layout.layered, tree, [{ _tag: "Rank", targets: ["b", "e"], rank: "same" }])
      expect(at(tree, same, "b")[1]).toBeCloseTo(at(tree, same, "e")[1])
      const loose: Layout.Graph = {
        ...tree,
        nodes: [...tree.nodes, node("f"), node("g")],
        edges: [...tree.edges, edge("f", "g")]
      }
      const first = yield* place(Layout.layered, loose, [{ _tag: "Rank", targets: ["g"], rank: "last" }])
      const lowest = Number.ReducerMax.combineAll(Array.map(["a", "b", "c", "d", "e"], (id) => at(loose, first, id)[1]))
      expect(at(loose, first, "g")[1]).toBeGreaterThan(lowest)
      const top = yield* place(Layout.layered, loose, [{ _tag: "Rank", targets: ["f"], rank: "first" }])
      expect(at(loose, top, "f")[1]).toBeCloseTo(at(loose, top, "a")[1])
    }))

  it.effect("reports a rank it cannot give as unmet", () =>
    Effect.gen(function*() {
      const rule: Layout.Rule = { _tag: "Rank", targets: ["d"], rank: "first" }
      expect((yield* place(Layout.layered, tree, [rule])).unmet).toEqual([rule])
    }))

  it.effect("takes a part an Order names twice at its first place, and still places the rest", () =>
    Effect.gen(function*() {
      const nodes = Array.map(["a", "b", "c"], (id) => ({ id, width: 40, height: 20 }))
      for (const engine of [Layout.rail, Layout.layered, Layout.grid, Layout.tree]) {
        const order = (targets: ReadonlyArray<string>) =>
          engine.run({
            direction: "TB",
            nodes,
            edges: [],
            groups: [],
            rules: [{ _tag: "Order", targets, axis: "across" }]
          }, SPACING)
        expect(yield* order(["b", "b", "a", "b"]), engine.name).toEqual(yield* order(["b", "a"]))
      }
    }))

  it.effect("lays a group out with grid when a part inside it has its name", () =>
    Effect.gen(function*() {
      const placed = yield* Layout.grid.run({
        direction: "TB",
        nodes: [{ id: "g", width: 40, height: 20, group: "g" }],
        edges: [],
        groups: [{ id: "g", padding: 10 }],
        rules: []
      }, SPACING)
      expect([...placed.groups].slice(2)).toEqual([60, 40])
    }))

  it.effect("says a group's unknown engine once when a group inside it names its own", () =>
    Effect.gen(function*() {
      const placed = yield* Layout.layered.run({
        direction: "TB",
        nodes: [{ id: "a", width: 40, height: 20, group: "in" }],
        edges: [],
        groups: [{ id: "out", padding: 10 }, { id: "in", padding: 10, parent: "out" }],
        rules: [{ _tag: "Group", group: "out", engine: "nosuch" }, { _tag: "Group", group: "in", engine: "grid" }]
      }, SPACING)
      expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["unknown-engine", "/layout/rules/0"]])
    }))

  it.effect("keeps a Port rule on a line that has the name of a part in another group", () =>
    Effect.gen(function*() {
      const placed = yield* Layout.layered.run({
        direction: "TB",
        nodes: [{ id: "a", width: 40, height: 20 }, { id: "b", width: 40, height: 20 }, {
          id: "ab",
          width: 40,
          height: 20,
          group: "g"
        }],
        edges: [{ id: "ab", from: "a", to: "b" }, { id: "a", from: "b", to: "a" }],
        groups: [{ id: "g", padding: 10 }],
        rules: [{ _tag: "Port", lines: ["ab", "a"], side: "after", end: "from" }]
      }, SPACING)
      expect(placed.unmet).toEqual([])
    }))

  it.effect("keeps parts in order across a rank", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, tree, [{ _tag: "Order", targets: ["c", "b"], axis: "across" }])
      expect(at(tree, placed, "c")[0]).toBeLessThan(at(tree, placed, "b")[0])
    }))

  // By hand: a rank's boxes are 60 wide and 24 apart, the first at the left edge, so their centres across are 30, 114
  // and 198; the first rank's centres are 15 down (boxes 30 high). Unordered, both ranks keep the nodes' own order.
  it.effect("keeps parts in order across the first rank: a rank alone, and one above another", () =>
    Effect.gen(function*() {
      const alone: Layout.Graph = {
        direction: "TB",
        nodes: Array.map(["a", "b", "c"], (id) => node(id)),
        edges: [],
        groups: [],
        rules: []
      }
      const one = yield* place(Layout.layered, alone, [{ _tag: "Order", targets: ["c", "a", "b"], axis: "across" }])
      expect([Array.map(["c", "a", "b"], (id) => at(alone, one, id)), one.unmet]).toEqual([[[30, 15], [114, 15], [
        198,
        15
      ]], []])
      const above: Layout.Graph = {
        ...alone,
        nodes: [...alone.nodes, node("d")],
        edges: [edge("a", "d"), edge("b", "d"), edge("c", "d")]
      }
      const first = yield* place(Layout.layered, above, [{ _tag: "Order", targets: ["c", "b", "a"], axis: "across" }])
      expect([Array.map(["c", "b", "a"], (id) => at(above, first, id)), first.unmet]).toEqual([
        [[30, 15], [114, 15], [198, 15]],
        []
      ])
    }))

  it.effect("spans the ranks an edge's minlen asks for", () =>
    Effect.gen(function*() {
      const short = yield* place(Layout.layered, fan)
      const long = yield* place(Layout.layered, {
        ...fan,
        edges: Array.map(fan.edges, (e) => (e.id === "ad" ? { ...e, minlen: 3 } : e))
      })
      expect(at(fan, long, "d")[1]).toBeGreaterThan(at(fan, short, "d")[1])
    }))

  it.effect("places a label at its line's half rank", () =>
    Effect.gen(function*() {
      const graph: Layout.Graph = {
        ...fan,
        edges: Array.map(fan.edges, (e) => (e.id === "ad" ? { ...e, label: { width: 30, height: 14 } } : e))
      }
      const placed = yield* place(Layout.layered, graph)
      const [, ay] = at(graph, placed, "a")
      const [, dy] = at(graph, placed, "d")
      const ly = placed.labels?.[2 * 2 + 1] ?? NaN
      expect(ly).toBeGreaterThan(ay)
      expect(ly).toBeLessThan(dy)
    }))

  it.effect("gives the same placement stepped in slices as run at once", () =>
    Effect.gen(function*() {
      // A slice of no time at all: the run yields after every batch of steps.
      const ids = Array.makeBy(60, (i) => `n${i}`)
      const wide: Layout.Graph = {
        direction: "TB",
        nodes: Array.map(ids, (id) => node(id)),
        edges: Array.flatMap(ids, (id, i) => Array.map([2 * i + 1, 3 * i + 2], (j) => edge(id, `n${j % 60}`))),
        groups: [],
        rules: []
      }
      const recorder = yield* Observe.make({ mask: Observe.KERNEL, capacity: 10_000 })
      const placed = yield* Layout.layered.run(wide, SPACING).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.limits(), sliceMs: 0 }),
        Observe.withSink(recorder)
      )
      expect(Array.filter(recorder.snapshot(), ({ event }) => isKernelSlice(event)).length).toBeGreaterThan(3)
      expect(placed).toEqual(yield* place(Layout.layered, wide))
    }))
})
