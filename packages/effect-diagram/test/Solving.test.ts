/**
 * A drawing under a solver: the solver is handed the graph the engine would be, and an engine it stands in for keeps its
 * name's meaning (the layered engine's needs before layout). One over the built-in engines draws what they draw, asked
 * through its `solve` or passed over for the engines themselves.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { BlockDiagram } from "effect-diagram/types/block"
import { ClassDiagram } from "effect-diagram/types/class"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Swimlane from "effect-diagram/types/swimlane"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"

/** A solver that answers as another does, the built-in engines if none is given, and keeps each request it is asked. */
const spying = (seen: Array<Solver.Request>, on: Layer.Layer<Solver.Solver> = Layout.layerBuiltins) =>
  Layer.effect(
    Solver.Solver,
    Effect.map(Effect.service(Solver.Solver), (inner) =>
      Solver.Solver.of({
        capabilities: inner.capabilities,
        solve: (request) => Effect.andThen(Effect.sync(() => seen.push(request)), inner.solve(request))
      }))
  ).pipe(Layer.provide(on))

describe("Solving", () => {
  it.effect("a solver is handed the graph the engine would be, with every rule and where the parts were", () =>
    Effect.gen(function*() {
      const model: Flowchart.Flowchart = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B", group: "g" }],
        edges: [{ from: "a", to: "b" }],
        groups: [{ id: "g", label: "A caption" }],
        layout: {
          rules: [
            { _tag: "Port", lines: ["edges/a->b"], end: "from", side: "start", order: 1 },
            { _tag: "Rank", targets: ["a"], rank: "first" }
          ]
        }
      }
      const seen: Array<Solver.Request> = []
      const draw = (options: Diagram.DrawOptions) =>
        Diagram.draw(Flowchart.Flowchart, model, options).pipe(Effect.provide([Layers.headless, spying(seen)]))
      const last = yield* draw({ width: 900 })
      yield* draw({ width: 900, previous: last.scene })
      const [first, again] = seen
      expect(first?.kind).toBe("layered")
      expect(Array.map(first?.rules ?? [], (r) => [r._tag, r.pointer])).toEqual([
        ["Port", "/layout/rules/0"],
        ["Rank", "/layout/rules/1"]
      ])
      expect(first?.groups[0]?.label?.width).toBeGreaterThan(0)
      expect(first?.previous).toBeUndefined()
      expect([...(again?.previous?.keys() ?? [])]).toEqual(["nodes/a", "nodes/b", "groups/g"])
    }))

  it.effect("under a solver, a form that cannot fit is still left out before layout, as the layered engine's", () =>
    Effect.gen(function*() {
      // Eight boxes in a row, side by side, are wider than 320 px: at least 8 × 40 + 7 × 32 = 544 px of boxes and gaps.
      const model: Flowchart.Flowchart = {
        nodes: Array.makeBy(8, (i) => ({ id: `n${i}`, label: `n${i}` })),
        edges: Array.makeBy(7, (i) => ({ from: `n${i}`, to: `n${i + 1}` }))
      }
      const seen: Array<Solver.Request> = []
      yield* Diagram.draw(Flowchart.Flowchart, model, { width: 320 }).pipe(
        Effect.provide([Layers.headless, spying(seen)])
      )
      // The wide form (LR) needs more than the room, so the solver is never asked for it; the tall one (TB) is.
      expect(Array.dedupe(Array.map(seen, (r) => r.direction))).toEqual(["TB"])
    }))

  it.effect("a solver places a swimlane's flow, and the lanes are the ones drawn without it", () =>
    Effect.gen(function*() {
      const { example } = Swimlane.Swimlane.guide
      const seen: Array<Solver.Request> = []
      const draw = (layer: Layer.Layer<Solver.Solver>) =>
        Effect.map(
          Diagram.draw(Swimlane.Swimlane, example, { width: 900 }).pipe(Effect.provide([Layers.headless, layer])),
          (d) => d.scene
        )
      expect(yield* draw(spying(seen))).toEqual(yield* draw(Layout.layerBuiltins))
      // It is asked for the flow, never for the lanes: no request holds one.
      expect(seen.length).toBeGreaterThan(0)
      expect(Array.flatMap(seen, (r) => r.groups)).toEqual([])
    }))

  it.effect("a solver that keeps no pins is not asked for a drawing made of them: a free layout's, or a grid's cells", () =>
    Effect.gen(function*() {
      const blind = Layer.succeed(
        Solver.Solver,
        Solver.Solver.of({
          capabilities: { honours: new Set(["Port"]), interactive: false, incremental: false, deterministic: true },
          solve: (request) => Effect.die(`asked for ${request.kind}`)
        })
      )
      const free = { ...Flowchart.Flowchart.guide.example, layout: { engine: "manual" } }
      for (const layer of [blind, Layout.layerBuiltins]) {
        const { scene } = yield* Diagram.draw(Flowchart.Flowchart, free).pipe(Effect.provide([Layers.headless, layer]))
        expect(scene.engine).toBe("manual")
        const cells = yield* Diagram.draw(BlockDiagram, BlockDiagram.guide.example).pipe(
          Effect.provide([Layers.headless, layer])
        )
        expect(Array.filter(cells.problems, (p) => p.code === "overlap" || p.code === "unhonored")).toEqual([])
      }
      // A route asks the one of its solvers that keeps them, though another does not.
      const seen: Array<Solver.Request> = []
      const keeping = Layout.route(
        [{ when: () => false, layer: blind }],
        spying(seen, Layout.layerEngine(Layout.manual))
      )
      yield* Diagram.draw(Flowchart.Flowchart, free).pipe(Effect.provide([Layers.headless, keeping]))
      expect(Array.dedupe(Array.map(seen, (r) => r.kind))).toEqual(["manual"])
    }))

  it.effect("a built-in solver wrapped by singlePass or route keeps the native path", () =>
    Effect.gen(function*() {
      const built = (layer: Layer.Layer<Solver.Solver>) => Effect.provide(Effect.service(Solver.Solver), layer)
      const native = (layer: Layer.Layer<Solver.Solver>) => Effect.map(built(layer), Layout.isBuiltins)
      const never = () => false
      expect(yield* native(Layout.layerBuiltins)).toBe(true)
      expect(yield* native(Layout.singlePass(Layout.layerBuiltins))).toBe(true)
      expect(
        yield* native(
          Layout.route([{ when: never, layer: Layout.layerBuiltins }], Layout.singlePass(Layout.layerBuiltins))
        )
      )
        .toBe(true)
      // A route that can reach another solver, and a solver over one engine, are not the built-in engines.
      expect(
        yield* native(Layout.route([{ when: never, layer: Layout.layerEngine(Layout.stress) }], Layout.layerBuiltins))
      )
        .toBe(false)
      expect(yield* native(Layout.layerEngine(Layout.layered))).toBe(false)
      // Drawn under a wrapped built-in solver, a flowchart is the one drawn with none: its own engines, curved routes.
      const { example } = Flowchart.Flowchart.guide
      const draw = (layer: Layer.Layer<Solver.Solver>) =>
        Effect.map(
          Diagram.draw(Flowchart.Flowchart, example).pipe(Effect.provide([Layers.headless, layer])),
          (d) => d.scene
        )
      const own = yield* Effect.map(
        Diagram.draw(Flowchart.Flowchart, example).pipe(Effect.provide(Layers.headless)),
        (d) => d.scene
      )
      expect(yield* draw(Layout.singlePass(Layout.layerBuiltins))).toEqual(own)
      expect(yield* draw(Layout.route([{ when: never, layer: Layout.layerBuiltins }], Layout.layerBuiltins))).toEqual(
        own
      )
      // A copy of it is the built-in engines too. One of one's own spread from it, with its own `solve`, does not inherit
      // the mark: it is asked, and answers as they do.
      const made = (of: (s: Solver.Solver["Service"]) => Solver.Solver["Service"]) =>
        Layer.effect(Solver.Solver, Effect.map(built(Layout.layerBuiltins), (s) => Solver.Solver.of(of(s))))
      const copied = made((s) => ({ ...s }))
      expect(Layout.isBuiltins(yield* built(copied))).toBe(true)
      expect(yield* draw(copied)).toEqual(own)
      const mine = made((s) => ({ ...s, solve: (request) => s.solve(request) }))
      expect(Layout.isBuiltins(yield* built(mine))).toBe(false)
      expect(yield* draw(mine)).toEqual(own)
    }))

  it.effect("hybrid Layout.route keeps small graphs on the native built-in path while routing large graphs to the foreign solver", () =>
    Effect.gen(function*() {
      const seen: Array<Solver.Request> = []
      const foreign = spying(seen)
      const hybrid = Layout.route([{ when: (r) => r.nodes.length > 40, layer: foreign }], Layout.layerBuiltins)
      const cachedHybrid = Layout.singlePass(hybrid)
      const built = (layer: Layer.Layer<Solver.Solver>) => Effect.provide(Effect.service(Solver.Solver), layer)
      const makeReq = (n: number): Solver.Request => ({
        kind: "layered",
        spacing: { node: 32, rank: 48, edge: 16 },
        direction: "TB",
        nodes: Array.makeBy(n, (i) => ({ id: `n${i}`, width: 40, height: 20 })),
        edges: [],
        groups: [],
        rules: []
      })
      for (const layer of [hybrid, cachedHybrid]) {
        const s = yield* built(layer)
        expect(Layout.isBuiltins(s)).toBe(false)
        expect(Layout.isBuiltins(s, makeReq(5))).toBe(true)
        expect(Layout.isBuiltins(s, makeReq(41))).toBe(false)
      }
      // Small flowchart (with rules foreign might drop): stays on native built-in path, never hits foreign.
      const smallModel: Flowchart.Flowchart = {
        ...Flowchart.Flowchart.guide.example,
        layout: { rules: [{ _tag: "Align", targets: ["nodes/start", "nodes/end"], axis: "x" }] }
      }
      const own = yield* Diagram.draw(Flowchart.Flowchart, smallModel).pipe(Effect.provide(Layers.headless))
      const viaHybrid = yield* Diagram.draw(Flowchart.Flowchart, smallModel).pipe(
        Effect.provide([Layers.headless, cachedHybrid])
      )
      expect(seen).toEqual([])
      expect(viaHybrid.scene).toEqual(own.scene)
      expect(viaHybrid.problems).toEqual(own.problems)
      // Large flowchart (> 40 nodes): routes through the foreign solver.
      const largeModel: Flowchart.Flowchart = {
        nodes: Array.makeBy(45, (i) => ({ id: `n${i}`, label: `N${i}` })),
        edges: Array.makeBy(44, (i) => ({ from: `n${i}`, to: `n${i + 1}` }))
      }
      yield* Diagram.draw(Flowchart.Flowchart, largeModel).pipe(Effect.provide([Layers.headless, hybrid]))
      expect(seen.length).toBeGreaterThan(0)
      expect(Array.every(seen, (r) => r.nodes.length > 40)).toBe(true)
    }))

  it.effect("says a rule of the author's that a solver could not meet, and none the library asks for itself", () =>
    Effect.gen(function*() {
      // A stacked form asks for an Order along the flow and an Align of its own. A request carries neither, nor the
      // author's Align, so the solver behind the route meets none of the three.
      const seen: Array<Solver.Request> = []
      const hybrid = Layout.route([{ when: (r) => r.kind === "layered", layer: spying(seen) }], Layout.layerBuiltins)
      const said = (rules: ReadonlyArray<Layout.Rule>) =>
        Effect.gen(function*() {
          const { scene } = yield* Diagram.draw(ClassDiagram, {
            classes: [{ id: "a" }, { id: "b" }, { id: "c" }],
            relations: [{ from: "a", to: "b" }, { from: "a", to: "c" }],
            layout: { forms: ["stacked"], rules }
          })
          expect(scene.fit.form).toBe("stacked")
          return Array.map(scene.layout, (p) => [p.code, p.at])
        }).pipe(Effect.provide([Layers.headless, hybrid]))
      expect(yield* said([])).toEqual([])
      expect(yield* said([{ _tag: "Align", targets: ["b", "c"], axis: "y" }])).toEqual([["unmet", "/layout/rules/0"]])
      expect(seen.length).toBeGreaterThan(0)
    }))
})

/**
 * A solver of one's own that puts the parts one under another, or side by side where `down` says no. It honours the
 * rules named, and says of the others what `unmet` gives.
 */
const lining = (
  honours: ReadonlyArray<Layout.Tag>,
  { down = () => true, unmet = () => [] }: {
    readonly down?: (request: Solver.Request) => boolean
    readonly unmet?: (request: Solver.Request) => ReadonlyArray<Layout.Asked>
  } = {}
): Layer.Layer<Solver.Solver> =>
  Layer.succeed(
    Solver.Solver,
    Solver.Solver.of({
      capabilities: { honours: new Set(honours), interactive: false, incremental: false, deterministic: true },
      solve: (request) =>
        Effect.sync(() => {
          const column = down(request)
          const x: Array<number> = []
          const y: Array<number> = []
          let along = 0
          let across = 0
          for (const { height, width } of request.nodes) {
            x.push((column ? 0 : along) + width / 2)
            y.push((column ? along : 0) + height / 2)
            along += (column ? height : width) + request.spacing.node
            across = Math.max(across, column ? width : height)
          }
          return {
            width: column ? across : along,
            height: column ? along : across,
            x: Float64Array.from(x),
            y: Float64Array.from(y),
            routes: Array.map(request.edges, () => new Float64Array(0)),
            groups: new Float64Array(request.groups.length * 4),
            unmet: unmet(request)
          }
        })
    })
  )

/** What a drawing says of layout rules it does not keep. */
const missed = (problems: ReadonlyArray<{ readonly code: string; readonly at: string }>) =>
  Array.flatMap(problems, ({ at, code }) => (code === "unhonored" || code === "unmet" ? [[code, at]] : []))

describe("A solver's answer that is not whole", () => {
  const model: Flowchart.Flowchart = {
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B", group: "g" }],
    edges: [{ from: "a", to: "b", label: "to b" }],
    groups: [{ id: "g", label: "G" }]
  }
  type Spoil = (placed: Solver.Placed) => Partial<Solver.Placed>
  /** The drawing under a solver that answers as the built-in engines do, with one field spoilt. */
  const draw = (spoil: Spoil) =>
    Diagram.draw(Flowchart.Flowchart, model, { width: 900 }).pipe(Effect.provide([
      Layers.headless,
      Layer.effect(
        Solver.Solver,
        Effect.map(Effect.service(Solver.Solver), (inner) =>
          Solver.Solver.of({
            capabilities: inner.capabilities,
            solve: (request) => Effect.map(inner.solve(request), (placed) => ({ ...placed, ...spoil(placed) }))
          }))
      ).pipe(Layer.provide(Layout.layerBuiltins))
    ]))

  it.effect("fails the draw by the name of the part or line it gives no place, or a place that is no number", () =>
    Effect.gen(function*() {
      const place = "the solver gave it no place"
      const size = "the solver gave the drawing no size"
      const curves = "six numbers for each curve"
      const spoils: ReadonlyArray<readonly [node: string, why: string, Spoil]> = [
        ["nodes/b", place, ({ x }) => ({ x: x.slice(0, 1) })],
        ["nodes/a", place, ({ y }) => ({ y: y.map(() => NaN) })],
        ["nodes/b", place, ({ x }) => ({ x: x.map((at, i) => (i === 1 ? Infinity : at)) })],
        ["groups/g", place, ({ groups }) => ({ groups: groups.slice(0, 3) })],
        ["edges/a->b", place, ({ routes }) => ({ routes: Array.map(routes, (r) => r.map(() => NaN)) })],
        // A line written as the two points it joins, one a number short, and one that says not where it starts.
        ["edges/a->b", curves, () => ({ routes: [Float64Array.of(0, 0, 0, 40)] })],
        ["edges/a->b", curves, ({ routes }) => ({ routes: Array.map(routes, (r) => r.slice(0, -1)) })],
        ["edges/a->b", curves, ({ routes }) => ({ routes: Array.map(routes, (r) => r.slice(2)) })],
        ["layered", size, () => ({ width: NaN })],
        ["layered", size, () => ({ height: Infinity })],
        ["layered", size, () => JSON.parse(`{ "width": "100" }`)],
        // A service's answer, as JSON has it: without one of its lists, and with none for a line.
        ...Array.map(
          ["x", "y", "routes", "groups", "unmet"],
          (name) => ["layered", `no list \`${name}\``, () => JSON.parse(`{ "${name}": null }`)] as const
        ),
        ["edges/a->b", "no list of numbers", () => JSON.parse(`{ "routes": [null] }`)]
      ]
      for (const [node, why, spoil] of spoils) {
        const error = yield* Effect.flip(draw(spoil))
        expect(error).toMatchObject({ _tag: "LayoutError", reason: "Unresolved", node })
        expect(error.message).toContain(why)
      }
      // Left as it is, the same answer draws; a line with an empty route is left out, and said to be.
      expect((yield* draw(() => ({}))).problems).toEqual([])
      // JSON has `null` for a size that is no number, which a draw works out itself, and for what is left out.
      expect((yield* draw(() => JSON.parse(`{ "width": null, "problems": null, "labels": null }`))).problems).toEqual(
        []
      )
      const { problems } = yield* draw(() => ({ routes: [new Float64Array(0)] }))
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["omitted", "/edges/a->b"]])
    }))

  it.effect("puts a label at its line when half its place is missing, as one that is given none", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(() => ({ labels: undefined }))
      expect(Array.some(scene.marks, (m) => Scene.isText(m) && m.part === "edges/a->b")).toBe(true)
      for (const labels of [[40, NaN], [NaN, 40], [40], [Infinity, 40]]) {
        expect((yield* draw(() => ({ labels: Float64Array.from(labels) }))).scene).toEqual(scene)
      }
    }))
})

describe("Rules under a solver of one's own", () => {
  it.effect("a rule the solver does not honour is said to the author, once, though the solver says nothing", () =>
    Effect.gen(function*() {
      const model: Flowchart.Flowchart = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
        edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
        layout: {
          rules: [
            { _tag: "Rank", targets: ["c"], rank: "first" },
            { _tag: "Order", targets: ["c", "a"] },
            { _tag: "Size", targets: ["a"], minWidth: 120 }
          ]
        }
      }
      const under = (solver: Layer.Layer<Solver.Solver>) =>
        Effect.map(
          Diagram.draw(Flowchart.Flowchart, model, { width: 900 }).pipe(Effect.provide([Layers.headless, solver])),
          (d) => missed(d.problems)
        )
      // The size is in the boxes the solver is handed, so there is nothing of it to honour.
      expect(yield* under(lining([]))).toEqual([["unhonored", "/layout/rules/0"], ["unhonored", "/layout/rules/1"]])
      expect(yield* under(lining(["Rank"]))).toEqual([["unhonored", "/layout/rules/1"]])
      // One that says itself what it missed is taken at its word, and the rest is said for it.
      const saying = lining([], { unmet: ({ rules }) => Array.filter(rules, (r) => r.pointer === "/layout/rules/0") })
      expect(yield* under(saying)).toEqual([["unhonored", "/layout/rules/1"], ["unmet", "/layout/rules/0"]])
      const all = lining([], { unmet: ({ rules }) => rules })
      expect(yield* under(all)).toEqual([["unmet", "/layout/rules/0"], ["unmet", "/layout/rules/1"]])
      // Under a route the word that counts is that of the solver the drawing goes to, whatever the others honour.
      const ranking = (otherwise: Layer.Layer<Solver.Solver>) =>
        Layout.route([{ when: () => true, layer: lining(["Rank"]) }], otherwise)
      for (const otherwise of [Layout.layerBuiltins, lining([]), lining(["Rank", "Order"])]) {
        const route = ranking(otherwise)
        const outer = Layout.route([{ when: () => false, layer: lining([]) }], route)
        for (const layer of [route, Layout.singlePass(route), outer]) {
          expect(yield* under(layer)).toEqual([["unhonored", "/layout/rules/1"]])
        }
      }
    }))

  it.effect("whoever places a drawing is the one that honours a rule or not, and no other engine is offered for it", () =>
    Effect.gen(function*() {
      const gap: Layout.Rule = { _tag: "Gap", from: "a", to: "b", axis: "x", min: 40 }
      const said = (solver: Layer.Layer<Solver.Solver>, engine: string, rule: Layout.Rule) =>
        Effect.map(
          Diagram.draw(Flowchart.Flowchart, {
            nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
            edges: [{ from: "a", to: "b" }],
            layout: { engine, rules: [rule] }
          }, { width: 900 }).pipe(Effect.provide([Layers.headless, solver])),
          ({ scene }) => Array.map(scene.layout, ({ fix = [], message }) => [message, fix[0]?.path])
        )
      // The layered engine keeps no Gap, and stress does. A solver in the stead of both keeps it or not, whichever is named.
      expect(yield* said(Layout.layerBuiltins, "layered", gap)).toEqual([
        ["the layered engine does not honour Gap", "/layout/engine"]
      ])
      expect(yield* said(lining(["Gap"]), "layered", gap)).toEqual([])
      expect(yield* said(lining([]), "layered", gap)).toEqual([
        ["the solver does not honour Gap", "/layout/rules/0"]
      ])
      // A free layout is not for a solver that keeps no pins: its own engine draws it, and answers for itself.
      expect(yield* said(lining(["Gap"]), "manual", gap)).toEqual([
        ["the manual engine does not honour Gap", "/layout/engine"]
      ])
    }))

  it.effect("a rule that is not honoured is said to be that alone, though a swimlane's lanes leave it unmet as well", () =>
    Effect.gen(function*() {
      // Parts of two lanes are never level across them, and a rule on lanes names no part of the flow.
      const model: Swimlane.Swimlane = {
        nodes: [{ id: "a", group: "l1" }, { id: "b", group: "l2" }],
        edges: [{ from: "a", to: "b" }],
        groups: [{ id: "l1" }, { id: "l2" }],
        layout: {
          rules: [
            { _tag: "Align", targets: ["a", "b"], axis: "y" },
            { _tag: "Order", targets: ["l2", "l1"] }
          ]
        }
      }
      const under = (solver: Layer.Layer<Solver.Solver>) =>
        Effect.map(
          Diagram.draw(Swimlane.Swimlane, model, { width: 900 }).pipe(Effect.provide([Layers.headless, solver])),
          (d) => Array.sortWith(missed(d.problems), ([, at = ""]) => at, Order.String)
        )
      expect(yield* under(Layout.layerBuiltins)).toEqual([["unmet", "/layout/rules/0"], ["unmet", "/layout/rules/1"]])
      expect(yield* under(lining([]))).toEqual([["unhonored", "/layout/rules/0"], ["unhonored", "/layout/rules/1"]])
    }))

  it.effect("a rule the author did not write is not said to be missed: the library's own, or one of the type's", () =>
    Effect.gen(function*() {
      // Eight classes side by side pass 390 px, so the form that stacks them is drawn, by two rules of the library.
      const names = Array.map(
        ["Account", "Ledger", "Journal", "Posting", "Customer", "Statement", "Transfer", "Standing"],
        (name) => `${name}OfTheHolder`
      )
      const seen: Array<Layout.Asked> = []
      const stacking = lining([], {
        down: ({ rules }) => Array.some(rules, (r) => r.pointer === Layout.OWN),
        unmet: (request) => {
          seen.push(...request.rules)
          return request.rules
        }
      })
      const classes = yield* Diagram.draw(ClassDiagram, {
        classes: Array.map(names, (id) => ({ id })),
        relations: Array.map(Array.drop(names, 1), (to) => ({ from: names[0] ?? "", to }))
      }, { width: 390 }).pipe(Effect.provide([Layers.headless, stacking]))
      expect(classes.scene.fit.form).toBe("stacked")
      expect(Array.dedupe(Array.map(seen, (r) => r.pointer))).toEqual([Layout.OWN])
      expect(missed(classes.problems)).toEqual([])
      // An architecture diagram's sides are `Port` rules that its type writes from the model's lines.
      const sided = { ...ArchitectureDiagram.guide.example, layout: { engine: "layered" } }
      const services = yield* Diagram.draw(ArchitectureDiagram, sided, { width: 900 }).pipe(
        Effect.provide([Layers.headless, lining([], { unmet: ({ rules }) => rules })])
      )
      expect(missed(services.problems)).toEqual([])
    }))
})
