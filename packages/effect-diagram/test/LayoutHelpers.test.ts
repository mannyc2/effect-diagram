/**
 * Layout beside the freedoms: picking an engine (`pick`, its unhonored and unknown-engine problems) and the small
 * helpers (`combiner`, `register` and `provide`, `best`, `quality`), on the graph fixtures Layout.test.ts places.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Rules from "../../core/src/internal/kits/rules.ts"
import * as Place from "../../layout/src/internal/layout/place.ts"
import { at, edge, end, fan, grouped, place, SPACING, W } from "./layout-graphs.ts"
import { Toy } from "./toy.ts"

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

  it.effect("supports builtin tree/radial/stress & provided custom engines in Group.engine, merges provide, exports ReducerSettings", () =>
    Effect.gen(function*() {
      // #5: tree, radial, stress registered as builtins for Group.engine.
      for (const eng of ["tree", "radial", "stress"] as const) {
        const placed = yield* place(Layout.layered, grouped, [{ _tag: "Group", group: "g", engine: eng }])
        expect(Array.some(placed.problems ?? [], (p) => p.code === "unknown-engine")).toBe(false)
      }
      // Nested Layout.register merges outer engines; ReducerSettings combines with initialValue {}.
      const merged = yield* Effect.provide(
        Layout.Engines,
        Layout.register([Layout.grid]).pipe(Layer.provide(Layout.register([Layout.rail])))
      )
      expect(Record.keys(merged.engines).sort()).toEqual(["grid", "rail"])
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
      const drawn = yield* Diagram.draw(
        {
          ...Toy,
          drawing: (_, ctx) => {
            const picked = Layout.pick(ctx.engines, ctx.settings, Layout.layered)
            const graph = { ...grouped, rules: ctx.settings.rules ?? [] }
            const run = picked.engine.resumable?.(graph, SPACING, { engines: ctx.engines })
            return run === undefined ? Kernel.done(Scene.empty(0, 0)) : Kernel.map(
              run,
              (p) => ({ ...Scene.empty(p.width, p.height), layout: [...picked.problems, ...(p.problems ?? [])] })
            )
          }
        },
        { nodes: [], edges: [] },
        { width: 900, layout: { rules: [{ _tag: "Group", group: "g", engine: "custom-group" }] } }
      ).pipe(Effect.provide(Layer.merge(Text.layerBuiltin, Layout.register([custom]))))
      expect(used).toBe(true)
      expect(Array.some(drawn.problems, (p) => p.code === "unknown-engine")).toBe(false)
      // #7: narrowed rule pointers refer to the original rule index, not narrowed slice index.
      const pinClash = yield* place(Layout.layered, grouped, [
        { _tag: "Pin", part: "s", x: 10 },
        { _tag: "Pin", part: "z", y: 0 }
      ])
      expect(
        Option.getOrUndefined(Array.findFirst(pinClash.problems ?? [], (p) => p.code === "pin-against-flow"))?.at
      ).toBe("/layout/rules/1")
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
      const gridPlaced = yield* place(Layout.grid, grouped, [
        { _tag: "Group", group: "g", direction: "LR" },
        { _tag: "Port", lines: ["xy"], end: "from", side: "after" }
      ])
      const [xx] = at(grouped, gridPlaced, "x")
      expect(end(gridPlaced, grouped, "xy")[0]).toBeCloseTo(xx + W / 2)
      // Layout.engine forwards spacing and does not falsely flag Group as unhonored.
      let gotSpacing: Layout.Spacing | undefined
      const eff = Layout.engine({
        name: "eff-sp",
        honors: ["Group"],
        run: (g, sp) => {
          gotSpacing = sp
          return place(Layout.grid, g)
        }
      })
      const sp: Layout.Spacing = { node: 33, rank: 66, edge: 11 }
      const effOut = yield* eff.run({ ...grouped, rules: [{ _tag: "Group", group: "g", direction: "LR" }] }, sp)
      expect(gotSpacing).toEqual(sp)
      expect(Array.some(effOut.problems ?? [], (p) => p.code === "unhonored")).toBe(false)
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
        outline: Scene.cubicOutline([{ points: [10, 10, 100, 10], closed: false }])
      }
      const ctx = {
        look: Look.standard,
        settings: {
          rules: [
            { _tag: "Nudge", targets: ["a"], dx: 5 },
            { _tag: "Pin", part: "a", x: 0 }
          ]
        }
      } as unknown as Diagram.DrawEnv
      const nudged = Rules.nudge(
        "test",
        ctx,
        { marks: [rect, edgeMark], points: { "nodes/a": { x: 10, y: 10 } } },
        {
          parts: [["nodes", "a", {}, "nodes/a"]],
          fixed: (m) => m.id === "n/a",
          ends: (m) => (m.id === "e/ab" ? ["nodes/a", "nodes/b"] : undefined)
        }
      )
      expect((nudged.marks[1] as Scene.Path).outline.contours[0]?.points ?? []).toEqual([10, 10, 100, 10])
      expect(nudged.points["nodes/a"]).toEqual({ x: 10, y: 10 })
      expect(Option.getOrUndefined(Array.findFirst(nudged.problems, (p) => p.code === "unmet"))?.at).toBe(
        "/layout/rules/0"
      )
      expect(Option.getOrUndefined(Array.findFirst(nudged.problems, (p) => p.code === "unhonored"))?.fix).toEqual([{
        op: "remove",
        path: "/layout/rules/1"
      }])
      expect(Rules.honorsNone("test", [{ _tag: "Pin", part: "a", x: 0 }])[0]?.fix).toEqual([
        { op: "remove", path: "/layout/rules/0" }
      ])
    }))
})
