/**
 * Layout beside the freedoms: picking an engine (`pick`, its unhonored and unknown-engine problems) and the small
 * helpers (`combiner`, `register` and `provide`, `best`, `quality`), on the graph fixtures Layout.test.ts places.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { at, edge, end, fan, grouped, node, place, W } from "./fixtures.ts"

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

  it.effect("offers engines by name through a layer", () =>
    Effect.gen(function*() {
      const offered = yield* Effect.provide(Layout.Engines, Layout.register([Layout.grid]))
      expect(Record.keys(offered.engines)).toEqual(["grid"])
      expect((yield* Layout.Engines).engines).toEqual({})
    }))

  it.effect("registers as PAT-14 asks: empty by default, merged over the outer offer, the inner name winning", () =>
    Effect.gen(function*() {
      const outer: Layout.Engine = { ...Layout.grid, name: "mine" }
      const inner: Layout.Engine = { ...Layout.rail, name: "mine" }
      const nested = Layout.register([inner]).pipe(
        Layer.provide(Layout.register([outer, Layout.grid]))
      )
      const { engines } = yield* Effect.provide(Layout.Engines, nested)
      expect(Record.keys(engines).sort()).toEqual(["grid", "mine"])
      expect(engines["mine"]).toBe(inner)
      expect((yield* Layout.Engines).engines).toEqual({})
      expect(Layout.provide).toBe(Layout.register)
    }))

  it.effect("scores placements and keeps the best", () =>
    Effect.gen(function*() {
      // a→c and b→d crossing, or not.
      const graph: Layout.Graph = { ...fan, edges: [edge("a", "c"), edge("b", "d")] }
      const crossed = (graph_: Layout.Graph): Layout.Placed => ({
        width: 200,
        height: 100,
        x: Float64Array.of(0, 100, 100, 0),
        y: Float64Array.of(0, 0, 100, 100),
        routes: Array.map(graph_.edges, (e) =>
          e.id === "ac"
            ? Float64Array.of(0, 0, 33, 33, 66, 66, 100, 100)
            : Float64Array.of(100, 0, 66, 33, 33, 66, 0, 100)),
        groups: new Float64Array(0),
        unmet: []
      })
      expect(Layout.quality(graph, crossed(graph)).crossings).toBe(1)
      const fixed = (placed: Layout.Placed): Layout.Engine => ({
        name: "fixed",
        honors: [],
        run: () => Effect.succeed(placed)
      })
      const best = Layout.best([fixed(crossed(graph)), Layout.layered])
      expect(Layout.quality(graph, yield* place(best, graph)).crossings).toBe(0)
    }))

  for (const engine of ["tree", "radial", "stress"]) {
    it.effect(`knows the built-in ${engine} engine by name in a Group rule`, () =>
      Effect.gen(function*() {
        const placed = yield* place(Layout.layered, grouped, [{ _tag: "Group", group: "g", engine }])
        expect(Array.some(placed.problems ?? [], (p) => p.code === "unknown-engine")).toBe(false)
      }))
  }

  it.effect("puts a part new to a drawing between those its lines come from, and one that hangs on it too", () =>
    Effect.gen(function*() {
      // p and q over x, n and y, each of them joined to both, so that no order has fewer lines cross; and n over v, m
      // and u. n is new: half way between p's 100 and q's 300. m hangs on n alone, and is new too.
      const graph: Layout.Graph = {
        ...fan,
        nodes: Array.map(["p", "q", "x", "n", "y", "v", "m", "u"], (id) => node(id)),
        edges: [
          ...Array.flatMap(["x", "n", "y"], (to) => [edge("p", to), edge("q", to)]),
          ...Array.map(["v", "m", "u"], (to) => edge("n", to))
        ],
        previous: new Map(
          Array.map(
            [["p", 100], ["q", 300], ["x", 300], ["y", 100], ["v", 300], ["u", 100]] as const,
            ([id, x]) => [id, { x, y: 0 }]
          )
        )
      }
      const placed = yield* place(Layout.layered, graph)
      const across = (ids: ReadonlyArray<string>) => Array.sortWith(ids, (id) => at(graph, placed, id)[0], Order.Number)
      expect(across(["x", "n", "y"])).toEqual(["y", "n", "x"])
      expect(across(["v", "m", "u"])).toEqual(["u", "m", "v"])
    }))

  it("folds settings from none", () => {
    expect(Layout.ReducerSettings.initialValue).toEqual({})
    expect(Layout.ReducerSettings.combineAll([{ direction: "TB" }, { engine: "grid" }])).toEqual({
      direction: "TB",
      engine: "grid"
    })
  })

  it.effect("points at a rule by its place among all the rules, not among those of its group", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.layered, grouped, [
        { _tag: "Pin", part: "s", x: 10 },
        { _tag: "Pin", part: "x", y: 0 },
        { _tag: "Pin", part: "z", y: 0 }
      ])
      const against = Array.findFirst(placed.problems ?? [], (p) => p.code === "pin-against-flow")
      expect(Option.getOrUndefined(against)?.at).toBe("/layout/rules/2")
    }))

  it.effect("starts a line it routes for an engine at the edge of a part whose size a rule changed", () =>
    Effect.gen(function*() {
      // b is to the right of a, which is 120 wide by its rule: the line leaves a 60 px from its middle.
      const unrouted = Layout.engine({
        name: "unrouted",
        honors: [],
        run: () =>
          Effect.succeed({
            width: 300,
            height: 300,
            x: Float64Array.of(60, 240, 240, 240),
            y: Float64Array.of(60, 60, 160, 260),
            routes: [],
            groups: new Float64Array(0),
            unmet: []
          })
      })
      const placed = yield* place(unrouted, fan, [{ _tag: "Size", targets: ["a"], width: 120, height: 60 }])
      expect(end(placed, fan, "ab")[0] - at(fan, placed, "a")[0]).toBeCloseTo(60)
    }))

  it.effect("turns a line's side with the direction a rule gives its group, under grid too", () =>
    Effect.gen(function*() {
      const placed = yield* place(Layout.grid, grouped, [
        { _tag: "Group", group: "g", direction: "LR" },
        { _tag: "Port", lines: ["xy"], end: "from", side: "after" }
      ])
      const [x] = at(grouped, placed, "x")
      expect(end(placed, grouped, "xy")[0]).toBeCloseTo(x + W / 2)
    }))

  it.effect("hands an engine of one's own its spacing, and takes its word that it honours Group", () =>
    Effect.gen(function*() {
      let got: Layout.Spacing | undefined
      const own = Layout.engine({
        name: "own",
        honors: ["Group"],
        run: (graph, spacing) => {
          got = spacing
          return place(Layout.grid, graph)
        }
      })
      const spacing: Layout.Spacing = { node: 33, rank: 66, edge: 11 }
      const placed = yield* own.run({ ...grouped, rules: [{ _tag: "Group", group: "g", direction: "LR" }] }, spacing)
      expect(got).toEqual(spacing)
      expect(Array.some(placed.problems ?? [], (p) => p.code === "unhonored")).toBe(false)
    }))
})
