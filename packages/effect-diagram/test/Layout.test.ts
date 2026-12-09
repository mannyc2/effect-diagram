/**
 * Layout: the four freedoms on graph fixtures, run through `Layout` (pins on one axis, both and per form; ports
 * before, after, start and end; per-group direction and engine; a custom engine), the layered engine's Align and
 * Rank, picking an engine, and the small helpers (`combiner`, `provide`, `best`, `quality`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Unhonored from "../src/internal/kits/unhonored.ts"
import * as Place from "../src/internal/layout/place.ts"
import { Toy } from "./toy.ts"

const SPACING: Layout.Spacing = { node: 24, rank: 48, edge: 12 }
const W = 60
const H = 30

const node = (id: string, group?: string) => ({ id, width: W, height: H, ...(group === undefined ? {} : { group }) })
const edge = (from: string, to: string) => ({ id: `${from}${to}`, from, to })

/** a→b, b→c, a→d. */
const fan: Layout.Graph = {
  direction: "TB",
  nodes: ["a", "b", "c", "d"].map((id) => node(id)),
  edges: [edge("a", "b"), edge("b", "c"), edge("a", "d")],
  groups: [],
  rules: []
}

/** s, then x, y and z in group g, then t. */
const grouped: Layout.Graph = {
  direction: "TB",
  nodes: [node("s"), node("x", "g"), node("y", "g"), node("z", "g"), node("t")],
  edges: [edge("s", "x"), edge("x", "y"), edge("y", "z"), edge("z", "t")],
  groups: [{ id: "g", padding: 16, label: { width: 40, height: 14 } }],
  rules: []
}

const place = (engine: Layout.Engine, graph: Layout.Graph, rules: ReadonlyArray<Layout.Rule> = graph.rules) =>
  Effect.runSync(Kernel.run(engine.run({ ...graph, rules }, SPACING), engine.name))

/** A node's centre in a placement. */
const at = (graph: Layout.Graph, placed: Layout.Placed, id: string): readonly [number, number] => {
  const i = graph.nodes.findIndex((n) => n.id === id)
  return [placed.x[i] ?? NaN, placed.y[i] ?? NaN]
}

/** A route's first or last point. */
const end = (placed: Layout.Placed, graph: Layout.Graph, id: string, last = false): readonly [number, number] => {
  const r = placed.routes[graph.edges.findIndex((e) => e.id === id)] ?? new Float64Array(0)
  return last ? [r[r.length - 2] ?? NaN, r[r.length - 1] ?? NaN] : [r[0] ?? NaN, r[1] ?? NaN]
}

describe("layout freedom: pins", () => {
  it("pins one axis and leaves the other to the engine", () => {
    const free = place(Layout.layered, fan)
    const pinned = place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300 }])
    expect(at(fan, pinned, "c")[0]).toBeCloseTo(300)
    expect(at(fan, pinned, "c")[1]).toBeCloseTo(at(fan, free, "c")[1])
    expect(pinned.unmet).toEqual([])
    const along = place(Layout.layered, fan, [{ _tag: "Pin", part: "c", y: 260 }])
    expect(at(fan, along, "c")[1]).toBeCloseTo(260)
  })

  it("pins both axes", () => {
    const placed = place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300, y: 260 }])
    expect(at(fan, placed, "c")).toEqual([300, 260])
    expect(placed.unmet).toEqual([])
    const manual = place(Layout.manual, fan, [{ _tag: "Pin", part: "a", x: 100, y: 50 }, {
      _tag: "Pin",
      part: "b",
      y: 200
    }])
    expect(at(fan, manual, "a")).toEqual([100, 50])
    expect(at(fan, manual, "b")[1]).toBe(200)
  })

  it("reports a pin against the flow as pin-against-flow instead of breaking the ranks", () => {
    const rule: Layout.Rule = { _tag: "Pin", part: "c", y: 0 }
    const placed = place(Layout.layered, fan, [rule])
    expect(placed.unmet).toEqual([])
    expect(placed.problems?.map((p) => [p.code, p.at])).toEqual([["pin-against-flow", "/layout/rules/0"]])
    expect(at(fan, placed, "c")[1]).toBeGreaterThan(at(fan, placed, "b")[1])
  })

  it("meets a pin and an align over its part together, and says which wins where they clash", () => {
    // One pin on the align's line: both hold.
    const one = place(Layout.layered, fan, [{ _tag: "Pin", part: "c", x: 300 }, {
      _tag: "Align",
      targets: ["a", "c"],
      axis: "x"
    }])
    expect([at(fan, one, "a")[0], at(fan, one, "c")[0]]).toEqual([300, 300])
    expect([one.unmet, one.problems]).toEqual([[], undefined])
    // Two pins apart: the later align moves the earlier pin's part to the later pin's line.
    const apart: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "a", x: 100 }, { _tag: "Pin", part: "c", x: 300 }]
    const align: Layout.Rule = { _tag: "Align", targets: ["a", "c"], axis: "x" }
    const later = place(Layout.layered, fan, [...apart, align])
    expect([at(fan, later, "a")[0], at(fan, later, "c")[0]]).toEqual([300, 300])
    expect(later.unmet).toEqual([])
    expect(later.problems?.map((p) => [p.code, p.at, p.related])).toEqual([
      ["clash", "/layout/rules/0", ["/layout/rules/2"]]
    ])
    // The pins after the align: they keep their parts, and the align is the one that loses.
    const first = place(Layout.layered, fan, [align, ...apart])
    expect([at(fan, first, "a")[0], at(fan, first, "c")[0]]).toEqual([100, 300])
    expect(first.problems?.map((p) => [p.code, p.at, p.related])).toEqual([
      ["clash", "/layout/rules/0", ["/layout/rules/1"]]
    ])
  })

  it("applies a pin with a form only in that form", () => {
    const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "c", x: 300, form: "wide" }]
    const free = place(Layout.layered, fan)
    expect(at(fan, place(Layout.layered, { ...fan, form: "wide" }, rules), "c")[0]).toBeCloseTo(300)
    expect(at(fan, place(Layout.layered, { ...fan, form: "narrow" }, rules), "c")).toEqual(at(fan, free, "c"))
    expect(at(fan, place(Layout.layered, fan, rules), "c")).toEqual(at(fan, free, "c"))
  })
})

describe("layout freedom: ports", () => {
  // a→b, a→c, a→d: the ports asked for on a's end of a→b.
  const out: Layout.Graph = { ...fan, edges: [edge("a", "b"), edge("a", "c"), edge("a", "d")] }
  const side = (direction: Layout.Direction, side: Layout.Side) => {
    const graph = { ...out, direction }
    const placed = place(Layout.layered, graph, [{ _tag: "Port", lines: ["ab"], end: "from", side }])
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
  }

  it("puts a line's end on the flow-relative side, and turns it with the direction", () => {
    const flow: ReadonlyArray<Layout.Side> = ["after", "before", "start", "end"]
    expect(flow.map((s) => side("TB", s))).toEqual(["bottom", "top", "left", "right"])
    expect(flow.map((s) => side("LR", s))).toEqual(["right", "left", "top", "bottom"])
    expect(flow.map((s) => side("BT", s))).toEqual(["top", "bottom", "left", "right"])
  })

  it("keeps fixed sides fixed", () => {
    expect(side("LR", "left")).toBe("left")
    expect(side("TB", "right")).toBe("right")
    expect(side("BT", "bottom")).toBe("bottom")
  })

  it("orders the ends on one side", () => {
    const rules = (first: number, second: number): ReadonlyArray<Layout.Rule> => [
      { _tag: "Port", lines: ["ab"], end: "from", side: "end", order: first },
      { _tag: "Port", lines: ["ac"], end: "from", side: "end", order: second }
    ]
    const ys = (first: number, second: number) => {
      const placed = place(Layout.layered, out, rules(first, second))
      return [end(placed, out, "ab")[1], end(placed, out, "ac")[1]]
    }
    const [ab, ac] = ys(0, 1)
    expect(ab).toBeLessThan(ac ?? NaN)
    const [ab2, ac2] = ys(1, 0)
    expect(ab2).toBeGreaterThan(ac2 ?? NaN)
  })

  it("routes the other end of a ported line to its own side", () => {
    const placed = place(Layout.layered, out, [{ _tag: "Port", lines: ["ab"], end: "to", side: "start" }])
    const [bx] = at(out, placed, "b")
    expect(end(placed, out, "ab", true)[0]).toBeCloseTo(bx - W / 2)
  })
})

describe("layout freedom: groups", () => {
  const inside = (placed: Layout.Placed, graph: Layout.Graph, id: string) => {
    const [x, y] = at(graph, placed, id)
    const [gx, gy, gw, gh] = placed.groups
    return x - W / 2 >= (gx ?? NaN) && x + W / 2 <= (gx ?? 0) + (gw ?? 0) && y - H / 2 >= (gy ?? NaN) &&
      y + H / 2 <= (gy ?? 0) + (gh ?? 0)
  }

  it("lays a group out in its own direction", () => {
    const placed = place(Layout.layered, grouped, [{ _tag: "Group", group: "g", direction: "LR" }])
    const [x, y, z] = ["x", "y", "z"].map((id) => at(grouped, placed, id))
    expect(x?.[1]).toBeCloseTo(y?.[1] ?? NaN)
    expect(y?.[1]).toBeCloseTo(z?.[1] ?? NaN)
    expect(x?.[0]).toBeLessThan(y?.[0] ?? NaN)
    expect(y?.[0]).toBeLessThan(z?.[0] ?? NaN)
    expect(["x", "y", "z"].every((id) => inside(placed, grouped, id))).toBe(true)
    expect(at(grouped, placed, "s")[1]).toBeLessThan(placed.groups[1] ?? NaN)
  })

  it("lays a group out with its own engine", () => {
    const placed = place(Layout.layered, grouped, [{ _tag: "Group", group: "g", engine: "grid" }])
    const [x, y, z] = ["x", "y", "z"].map((id) => at(grouped, placed, id))
    // Two columns: z wraps under x.
    expect(x?.[1]).toBeCloseTo(y?.[1] ?? NaN)
    expect(z?.[0]).toBeCloseTo(x?.[0] ?? NaN)
    expect(z?.[1]).toBeGreaterThan(x?.[1] ?? NaN)
    expect(["x", "y", "z"].every((id) => inside(placed, grouped, id))).toBe(true)
  })

  it("boxes groups round their members when the engine lays out flat", () => {
    const placed = place(Layout.manual, grouped)
    expect(placed.groups[2]).toBeGreaterThan(0)
    expect(["x", "y", "z"].every((id) => inside(placed, grouped, id))).toBe(true)
  })

  it("comes back unmet for a rule over parts in and out of a group: each level meets only its share", () => {
    const across: Layout.Rule = { _tag: "Align", targets: ["s", "y"], axis: "y" }
    const within: Layout.Rule = { _tag: "Align", targets: ["x", "z"], axis: "x" }
    expect(place(Layout.layered, grouped, [across]).unmet).toEqual([across])
    expect(place(Layout.layered, grouped, [within]).unmet).toEqual([])
  })

  it("routes lines that cross into a group to the part inside", () => {
    const placed = place(Layout.layered, grouped, [{ _tag: "Group", group: "g", direction: "LR" }])
    const [xx, xy] = at(grouped, placed, "x")
    const [px, py] = end(placed, grouped, "sx", true)
    expect(Math.abs(px - xx) <= W / 2 + 0.5 && Math.abs(py - xy) <= H / 2 + 0.5).toBe(true)
  })
})

describe("layout freedom: a custom engine", () => {
  /** Nodes on a diagonal; it routes nothing and honours Pin without meeting it. */
  const diagonal = Layout.engine({
    name: "diagonal",
    honors: ["Pin"],
    run: (graph) =>
      Kernel.done({
        width: graph.nodes.length * 100,
        height: graph.nodes.length * 100,
        x: Float64Array.from(graph.nodes, (_, i) => i * 100 + W / 2),
        y: Float64Array.from(graph.nodes, (_, i) => i * 100 + H / 2),
        routes: [],
        groups: new Float64Array(0),
        unmet: []
      })
  })

  it("places parts its way, and the composer routes the lines it leaves out", () => {
    const placed = place(diagonal, fan)
    expect(at(fan, placed, "c")).toEqual([200 + W / 2, 200 + H / 2])
    expect(placed.routes.every((r) => r.length >= 8)).toBe(true)
    const [ax, ay] = at(fan, placed, "a")
    const [px, py] = end(placed, fan, "ab")
    expect(Math.abs(px - ax) === W / 2 || Math.abs(py - ay) === H / 2).toBe(true)
  })

  it("comes back unmet for a rule it says it honours but missed", () => {
    const rule: Layout.Rule = { _tag: "Pin", part: "c", x: 10 }
    expect(place(diagonal, fan, [rule]).unmet).toEqual([rule])
  })

  it("reads an Align by the parts' centres, starts or ends, at the sizes the rules give", () => {
    // Every part's left edge at 0, c 120 wide by its Size rule: the starts line up, the centres and ends do not.
    const lefts = Layout.engine({
      name: "lefts",
      honors: ["Align", "Size"],
      run: (graph) =>
        Kernel.done({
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
    const unmet = (rule: Layout.Rule) => place(lefts, fan, [sized, rule]).unmet
    expect([unmet(align("start")), unmet(align()), unmet(align("end"))]).toEqual([[], [align()], [align("end")]])
  })

  it("boxes groups round their members, since it does not honour Group", () => {
    const placed = place(diagonal, grouped)
    expect(placed.groups[2]).toBeGreaterThan(0)
  })

  it("runs an engine that waits through its effect, finished the same way", () => {
    const waiting = Layout.engine({
      name: "waiting",
      honors: [],
      effect: (graph) => Effect.succeed(place(Layout.grid, graph))
    })
    const placed = Effect.runSync(waiting.effect({ ...fan }, SPACING))
    expect(placed.routes.length).toBe(fan.edges.length)
    expect(placed.routes.every((r) => r.length >= 8)).toBe(true)
  })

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
    nodes: ["a", "b", "c", "d", "e"].map((id) => node(id)),
    edges: [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "e")],
    groups: [],
    rules: []
  }

  it("aligns across the flow: a shared centre, start or end", () => {
    const centre = place(Layout.layered, tree, [{ _tag: "Align", targets: ["a", "d"], axis: "x" }])
    expect(at(tree, centre, "a")[0]).toBeCloseTo(at(tree, centre, "d")[0])
    expect(centre.unmet).toEqual([])
    const wide: Layout.Graph = { ...tree, nodes: tree.nodes.map((n) => (n.id === "d" ? { ...n, width: 120 } : n)) }
    const start = place(Layout.layered, wide, [{ _tag: "Align", targets: ["a", "d"], axis: "x", at: "start" }])
    expect(at(wide, start, "a")[0] - W / 2).toBeCloseTo(at(wide, start, "d")[0] - 60)
    const finish = place(Layout.layered, wide, [{ _tag: "Align", targets: ["a", "d"], axis: "x", at: "end" }])
    expect(at(wide, finish, "a")[0] + W / 2).toBeCloseTo(at(wide, finish, "d")[0] + 60)
  })

  it("aligns along the flow as a shared rank", () => {
    const placed = place(Layout.layered, tree, [{ _tag: "Align", targets: ["b", "e"], axis: "y" }])
    expect(at(tree, placed, "b")[1]).toBeCloseTo(at(tree, placed, "e")[1])
  })

  it("ranks parts together, first and last", () => {
    const same = place(Layout.layered, tree, [{ _tag: "Rank", targets: ["b", "e"], rank: "same" }])
    expect(at(tree, same, "b")[1]).toBeCloseTo(at(tree, same, "e")[1])
    const loose: Layout.Graph = {
      ...tree,
      nodes: [...tree.nodes, node("f"), node("g")],
      edges: [...tree.edges, edge("f", "g")]
    }
    const first = place(Layout.layered, loose, [{ _tag: "Rank", targets: ["g"], rank: "last" }])
    const lowest = Math.max(...["a", "b", "c", "d", "e"].map((id) => at(loose, first, id)[1]))
    expect(at(loose, first, "g")[1]).toBeGreaterThan(lowest)
    const top = place(Layout.layered, loose, [{ _tag: "Rank", targets: ["f"], rank: "first" }])
    expect(at(loose, top, "f")[1]).toBeCloseTo(at(loose, top, "a")[1])
  })

  it("reports a rank it cannot give as unmet", () => {
    const rule: Layout.Rule = { _tag: "Rank", targets: ["d"], rank: "first" }
    expect(place(Layout.layered, tree, [rule]).unmet).toEqual([rule])
  })

  it("keeps parts in order across a rank", () => {
    const placed = place(Layout.layered, tree, [{ _tag: "Order", targets: ["c", "b"], axis: "across" }])
    expect(at(tree, placed, "c")[0]).toBeLessThan(at(tree, placed, "b")[0])
  })

  it("spans the ranks an edge's minlen asks for", () => {
    const short = place(Layout.layered, fan)
    const long = place(Layout.layered, {
      ...fan,
      edges: fan.edges.map((e) => (e.id === "ad" ? { ...e, minlen: 3 } : e))
    })
    expect(at(fan, long, "d")[1]).toBeGreaterThan(at(fan, short, "d")[1])
  })

  it("places a label at its line's half rank", () => {
    const graph: Layout.Graph = {
      ...fan,
      edges: fan.edges.map((e) => (e.id === "ad" ? { ...e, label: { width: 30, height: 14 } } : e))
    }
    const placed = place(Layout.layered, graph)
    const [, ay] = at(graph, placed, "a")
    const [, dy] = at(graph, placed, "d")
    const ly = placed.labels?.[2 * 2 + 1] ?? NaN
    expect(ly).toBeGreaterThan(ay)
    expect(ly).toBeLessThan(dy)
  })

  it("gives the same placement stepped in slices as run at once", () => {
    const run = Layout.layered.run(grouped, SPACING)
    let placed: Layout.Placed | undefined
    for (let i = 0; i < 10_000 && placed === undefined; i++) placed = run.step(5)
    expect(placed).toEqual(place(Layout.layered, grouped))
  })
})

describe("Layout.pick", () => {
  it("returns a rule the engine does not honour as unhonored, with a fix naming one that does", () => {
    const { problems } = Layout.pick([Layout.layered, Layout.grid], {
      engine: "grid",
      rules: [{ _tag: "Rank", targets: ["a"], rank: "first" }]
    }, Layout.layered)
    expect(problems).toMatchObject([{
      code: "unhonored",
      at: "/layout/rules/0",
      expected: "layered",
      fix: [{ op: "add", path: "/layout/engine", value: "layered" }]
    }])
  })

  it("reports Near unhonored: no engine takes it yet", () => {
    const { problems } = Layout.pick([Layout.layered, Layout.grid, Layout.manual, Layout.rail], {
      rules: [{ _tag: "Near", targets: ["a", "b"] }]
    }, Layout.layered)
    expect(problems).toEqual([{
      code: "unhonored",
      severity: "warning",
      at: "/layout/rules/0",
      message: "the layered engine does not honour Near",
      fix: [{ op: "remove", path: "/layout/rules/0" }]
    }])
  })

  it("never reports Size or Nudge, which every engine honours", () => {
    const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Size", targets: ["a"], width: 90 }, {
      _tag: "Nudge",
      targets: ["a"],
      dx: 1
    }]
    expect(Layout.pick([Layout.rail], { rules }, Layout.rail).problems).toEqual([])
  })

  it("answers an unknown engine name with the engine that drew it so applying the fix keeps the drawing as drawn", () => {
    const { engine, problems } = Layout.pick([Layout.layered, Layout.grid], { engine: "elk" }, Layout.layered)
    expect(engine).toBe(Layout.layered)
    expect(problems).toMatchObject([{
      code: "unknown-engine",
      at: "/layout/engine",
      message: "no engine named elk is available; drawn with layered",
      fix: [{ op: "replace", path: "/layout/engine", value: "layered" }]
    }])
    const typo = Layout.pick([Layout.layered, Layout.grid], { engine: "gird" }, Layout.layered)
    expect(typo.engine).toBe(Layout.layered)
    expect(typo.problems[0]?.fix).toEqual([{ op: "replace", path: "/layout/engine", value: "layered" }])
  })

  it("chooses a group's engine the same way, naming the enclosing engine that drew it", () => {
    const { problems } = Layout.pick([Layout.layered, Layout.grid], {
      engine: "grid",
      rules: [{ _tag: "Group", group: "g", engine: "elk" }]
    }, Layout.layered)
    expect(problems).toMatchObject([{
      code: "unknown-engine",
      at: "/layout/rules/0/engine",
      fix: [{ op: "replace", path: "/layout/rules/0/engine", value: "grid" }]
    }])
  })
})

describe("Layout helpers", () => {
  it("combines settings: later keys win, spacing merges, rules concatenate", () => {
    const a: Layout.Settings = {
      engine: "layered",
      direction: "TB",
      spacing: { node: 10 },
      rules: [{ _tag: "Pin", part: "a", x: 1 }]
    }
    const b: Layout.Settings = { direction: "LR", spacing: { rank: 20 }, rules: [{ _tag: "Pin", part: "a", x: 2 }] }
    expect(Layout.combiner.combine(a, b)).toEqual({
      engine: "layered",
      direction: "LR",
      spacing: { node: 10, rank: 20 },
      rules: [{ _tag: "Pin", part: "a", x: 1 }, { _tag: "Pin", part: "a", x: 2 }]
    })
  })

  it("offers engines by name through a layer", () => {
    const read = Effect.gen(function*() {
      return yield* Layout.Engines
    })
    expect(Object.keys(Effect.runSync(Effect.provide(read, Layout.register([Layout.grid]))).engines)).toEqual(["grid"])
    expect(Effect.runSync(read).engines).toEqual({})
  })

  it("registers as PAT-14 asks: empty by default, merged over the outer offer, the inner name winning", () => {
    const read = Effect.gen(function*() {
      return yield* Layout.Engines
    })
    const [outer, inner]: ReadonlyArray<Layout.Engine> = [{ ...Layout.grid, name: "mine" }, {
      ...Layout.rail,
      name: "mine"
    }]
    const nested = Layout.register([inner ?? Layout.rail]).pipe(
      Layer.provide(Layout.register([outer ?? Layout.grid, Layout.grid]))
    )
    const { engines } = Effect.runSync(Effect.provide(read, nested))
    expect(Object.keys(engines).sort()).toEqual(["grid", "mine"])
    expect(engines["mine"]).toBe(inner)
    expect(Effect.runSync(read).engines).toEqual({})
    expect(Layout.provide).toBe(Layout.register)
  })

  it("scores placements and keeps the best", () => {
    // a→c and b→d crossing, or not.
    const graph: Layout.Graph = { ...fan, edges: [edge("a", "c"), edge("b", "d")] }
    const crossed = (graph_: Layout.Graph): Layout.Placed => ({
      width: 200,
      height: 100,
      x: Float64Array.of(0, 100, 100, 0),
      y: Float64Array.of(0, 0, 100, 100),
      routes: graph_.edges.map((e) =>
        e.id === "ac"
          ? Float64Array.of(0, 0, 33, 33, 66, 66, 100, 100)
          : Float64Array.of(100, 0, 66, 33, 33, 66, 0, 100)
      ),
      groups: new Float64Array(0),
      unmet: []
    })
    expect(Layout.quality(graph, crossed(graph)).crossings).toBe(1)
    const fixed = (placed: Layout.Placed): Layout.Engine => ({
      name: "fixed",
      honors: [],
      run: () => Kernel.done(placed)
    })
    const best = Layout.best([fixed(crossed(graph)), Layout.layered])
    expect(Layout.quality(graph, place(best, graph)).crossings).toBe(0)
  })

  it("supports builtin tree/radial/stress & provided custom engines in Group.engine, merges provide, exports ReducerSettings", () => {
    // #5: tree, radial, stress registered as builtins for Group.engine.
    for (const eng of ["tree", "radial", "stress"] as const) {
      const placed = place(Layout.layered, grouped, [{ _tag: "Group", group: "g", engine: eng }])
      expect(placed.problems?.some((p) => p.code === "unknown-engine") ?? false).toBe(false)
    }
    // Nested Layout.register merges outer engines; ReducerSettings combines with initialValue {}.
    const merged = Effect.runSync(
      Effect.gen(function*() {
        return yield* Layout.Engines
      }).pipe(Effect.provide(Layout.register([Layout.grid]).pipe(Layer.provide(Layout.register([Layout.rail])))))
    )
    expect(Object.keys(merged.engines).sort()).toEqual(["grid", "rail"])
    expect(Layout.ReducerSettings.initialValue).toEqual({})
    expect(Layout.ReducerSettings.combineAll([{ direction: "TB" }, { engine: "grid" }])).toEqual({
      direction: "TB",
      engine: "grid"
    })
    // #6: custom provided engine is picked up inside Group.engine during Diagram.draw.
    let used = false
    const custom = Layout.engine({
      name: "custom-group",
      honors: [],
      run: (g, sp) => {
        used = true
        return Layout.grid.run(g, sp)
      }
    })
    const drawn = Effect.runSync(
      Diagram.draw({
        ...Toy,
        drawing: (_, ctx) => {
          const picked = Layout.pick(ctx.engines, ctx.settings, Layout.layered)
          return Kernel.map(
            picked.engine.run({ ...grouped, rules: ctx.settings.rules ?? [] }, SPACING, { engines: ctx.engines }),
            (p) => ({ ...Scene.empty(p.width, p.height), layout: [...picked.problems, ...(p.problems ?? [])] })
          )
        }
      })(
        { nodes: [], edges: [] },
        { width: 900, layout: { rules: [{ _tag: "Group", group: "g", engine: "custom-group" }] } }
      ).pipe(Effect.provide(Layer.merge(Text.layerBuiltin, Layout.register([custom]))))
    )
    expect(used).toBe(true)
    expect(drawn.problems.some((p) => p.code === "unknown-engine")).toBe(false)
    // #7: narrowed rule pointers refer to the original rule index, not narrowed slice index.
    const pinClash = place(Layout.layered, grouped, [
      { _tag: "Pin", part: "s", x: 10 },
      { _tag: "Pin", part: "z", y: 0 }
    ])
    expect(pinClash.problems?.find((p) => p.code === "pin-against-flow")?.at).toBe("/layout/rules/1")
    // #8: Place.withRoutes respects Size rules when routing fallback edges.
    const sizedGraph: Layout.Graph = { ...fan, rules: [{ _tag: "Size", targets: ["a"], width: 120, height: 60 }] }
    const routed = Place.withRoutes(sizedGraph, {
      width: 300,
      height: 300,
      x: Float64Array.of(60, 240, 240, 240),
      y: Float64Array.of(60, 60, 160, 260),
      routes: [],
      groups: new Float64Array(0),
      unmet: []
    })
    expect(routed.routes[0]?.[0]).toBeCloseTo(120)
    // #12: grid honors nested Group.direction for flow-relative port vectors.
    const gridPlaced = place(Layout.grid, grouped, [
      { _tag: "Group", group: "g", direction: "LR" },
      { _tag: "Port", lines: ["xy"], end: "from", side: "after" }
    ])
    const [xx] = at(grouped, gridPlaced, "x")
    expect(end(gridPlaced, grouped, "xy")[0]).toBeCloseTo(xx + W / 2)
    // Layout.engine(effect) forwards spacing and does not falsely flag Group as unhonored.
    let gotSpacing: Layout.Spacing | undefined
    const eff = Layout.engine({
      name: "eff-sp",
      honors: ["Group"],
      effect: (g, sp) => {
        gotSpacing = sp
        return Effect.succeed(place(Layout.grid, g))
      }
    })
    const sp: Layout.Spacing = { node: 33, rank: 66, edge: 11 }
    const effOut = Effect.runSync(
      eff.effect({ ...grouped, rules: [{ _tag: "Group", group: "g", direction: "LR" }] }, sp)
    )
    expect(gotSpacing).toEqual(sp)
    expect(effOut.problems?.some((p) => p.code === "unhonored") ?? false).toBe(false)
    // unhonored.nudge: fixed node does NOT detach connected edge or move points; non-Nudge rules carry remove fix.
    const rect: Scene.Rect = {
      _tag: "Rect",
      id: "n/a",
      part: "nodes/a",
      role: "node",
      x: 0,
      y: 0,
      width: 20,
      height: 20
    }
    const edgeMark: Scene.Path = {
      _tag: "Path",
      id: "e/ab",
      role: "edge",
      outline: { points: [10, 10, 100, 10], closed: false }
    }
    const ctx = {
      look: Look.standard,
      settings: {
        rules: [
          { _tag: "Nudge", targets: ["a"], dx: 5 },
          { _tag: "Pin", part: "a", x: 0 }
        ]
      }
    } as unknown as Diagram.Context
    const nudged = Unhonored.nudge(
      "test",
      ctx,
      { marks: [rect, edgeMark], points: { "nodes/a": { x: 10, y: 10 } } },
      {
        parts: [["nodes", "a", {}, "nodes/a"]],
        fixed: (m) => m.id === "n/a",
        ends: (m) => (m.id === "e/ab" ? ["nodes/a", "nodes/b"] : undefined)
      }
    )
    expect((nudged.marks[1] as Scene.Path).outline.points).toEqual([10, 10, 100, 10])
    expect(nudged.points["nodes/a"]).toEqual({ x: 10, y: 10 })
    expect(nudged.problems.find((p) => p.code === "unmet")?.at).toBe("/layout/rules/0")
    expect(nudged.problems.find((p) => p.code === "unhonored")?.fix).toEqual([{
      op: "remove",
      path: "/layout/rules/1"
    }])
    expect(Unhonored.honorsNone("test", [{ _tag: "Pin", part: "a", x: 0 }])[0]?.fix).toEqual([
      { op: "remove", path: "/layout/rules/0" }
    ])
  })
})
