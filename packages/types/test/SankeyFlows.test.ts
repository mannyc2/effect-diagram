/**
 * A Sankey diagram's flows: how Mermaid writes them, and where they go in a drawing. The chart is 400 px tall and its
 * tallest column fills it, so how tall a bar is for its flow is worked out by hand; places are compared with each other.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Sankey } from "@effect-diagram/types/types/sankey"
import { mermaid } from "@effect-diagram/types/types/sankey/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import { isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sankey, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: Sankey, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, lines } = TestDiagram.Asserts

type Flow = readonly [source: string, target: string, value: number]
/** A model of its flows, its nodes in the order the flows name them. */
const of = (flows: ReadonlyArray<Flow>, more: Omit<Sankey, "nodes" | "links"> = {}): Sankey => ({
  ...more,
  nodes: Array.map(Array.dedupe(Array.flatMap(flows, ([a, b]) => [a, b])), (name) => ({ name })),
  links: Array.map(flows, ([source, target, value]) => ({ source, target, value }))
})

describe("a flow in Mermaid's sankey", () => {
  const cases: ReadonlyArray<readonly [line: string, flow: Flow]> = [
    ["Coal,Power,40", ["Coal", "Power", 40]],
    ["Coal , Power plant ,  40.5 ", ["Coal", "Power plant", 40.5]],
    ["\"Coal, black\",Power,0", ["Coal, black", "Power", 0]],
    ["\"Coal \"\"black\"\"\",Power,.5", ["Coal \"black\"", "Power", 0.5]],
    ["Coal,Power,1e2", ["Coal", "Power", 100]]
  ]
  for (const [line, flow] of cases) {
    it(`reads ${line}`, () => {
      expect(read(`sankey\n${line}`)).toEqual({ model: of([flow]), problems: [] })
    })
  }

  it("makes each node once, in the order the lines name them, and keeps a flow said twice", () => {
    const { model } = read("sankey-beta\n%% energy\nB,A,1\n\nA,C,2\nB,A,1")
    expect(model).toEqual({
      nodes: [{ name: "B" }, { name: "A" }, { name: "C" }],
      links: of([["B", "A", 1], ["A", "C", 2], ["B", "A", 1]]).links
    })
  })

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["A,B,-0.1", "a flow's value is 0 or more, not -0.1"],
    ["A,B,", "a flow's value is 0 or more, not nothing"],
    ["A,B,much", "a flow's value is 0 or more, not much"],
    ["A,B", "does not read: A,B; expected a flow"]
  ]
  for (const [line, says] of wrong) {
    it(`says what is wrong with ${line} at its place`, () => {
      const { model, problems } = read(`sankey\nA,B,1\n${line}\nB,C,2`)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span])).toEqual([
        ["syntax", "error", { line: 3, column: 1, endLine: 3, endColumn: 1 + line.length }]
      ])
      expect(problems[0]?.message).toContain(says)
      expect(model).toBe(undefined)
    })
  }
})

describe("a Mermaid sankey's config", () => {
  const with_ = (config: string) => read(`---\nconfig:\n  sankey:\n    ${config}\n---\nsankey\nA,B,1`)
  const cases: ReadonlyArray<readonly [config: string, model: Omit<Sankey, "nodes" | "links">]> = [
    ["width: 500", { width: 500 }],
    ["height: 250", { height: 250 }],
    ["nodeWidth: 7", { nodeWidth: 7 }],
    ["nodePadding: 3", { nodePadding: 3 }],
    ["showValues: false", { showValues: false }],
    ["showValues: true", {}],
    ["nodeAlignment: right", { alignment: "right" }],
    ["nodeAlignment: justify", {}],
    ["prefix: $", { prefix: "$" }],
    ["prefix: 5", { prefix: "5" }],
    ["suffix: ''", {}],
    ["suffix: kg", { suffix: "kg" }],
    ["labelStyle: outlined", { outlined: true }],
    ["labelStyle: default", {}],
    ["linkColor: source", {}],
    ["linkColor: '#abc'", { linkColor: "#abc" }]
  ]
  for (const [config, model] of cases) {
    it(`reads ${config}`, () => {
      expect(with_(config)).toEqual({ model: of([["A", "B", 1]], model), problems: [] })
    })
  }

  it("colours the nodes it names, and says a name of none", () => {
    const { model, problems } = with_("nodeColors:\n      B: red\n      Z: blue")
    expect(model?.nodes).toEqual([{ name: "A" }, { name: "B", color: "red" }])
    expect(Array.map(problems, (p) => p.code)).toEqual(["lossy"])
  })

  it("says what a key does not take, and keeps none of it", () => {
    for (const config of ["linkColor: 5", "prefix: true", "labelStyle: bold", "nodeAlignment: middle"]) {
      const { model, problems } = with_(config)
      expect([model, problems.length], config).toEqual([of([["A", "B", 1]]), 1])
    }
  })
})

describe("a Sankey diagram written as Mermaid", () => {
  it("is a flow a line, quoted where it needs it, under the config of what it says besides", () => {
    const model: Sankey = {
      ...of([["Coal, black", "Power", 40], ["Power", "a \"b\"", 1e-7]], {
        width: 500,
        height: 250,
        nodeWidth: 7,
        nodePadding: 3,
        showValues: false,
        prefix: "$",
        suffix: "kg",
        outlined: true,
        alignment: "center",
        linkColor: "target"
      })
    }
    const { problems, text } = write({ ...model, nodes: Array.map(model.nodes, (n, i) => (i === 1 ? { ...n, color: "red" } : n)) })
    expect([lines(text), problems]).toEqual([[
      "config:",
      "sankey:",
      "width: 500",
      "height: 250",
      "nodeWidth: 7",
      "nodePadding: 3",
      "showValues: false",
      "nodeAlignment: center",
      "prefix: $",
      "suffix: kg",
      "labelStyle: outlined",
      "linkColor: target",
      "nodeColors:",
      "Power: red",
      "sankey",
      "\"Coal, black\",Power,40",
      "Power,\"a \"\"b\"\"\",0.0000001"
    ], []])
  })

  it("says what Mermaid cannot read: nodes with no flow, and a name past ASCII", () => {
    const errors = (model: Sankey) =>
      Array.map(Array.filter(write(model).problems, (p) => p.severity === "error"), (p) => p.message)
    expect(errors({ nodes: [{ name: "A" }], links: [] })).toEqual(["Mermaid reads no sankey of nodes with no flow"])
    expect(errors({ nodes: [], links: [] })).toEqual([])
    expect(errors(of([["Café", "B", 1]]))).toEqual(["Mermaid reads no name \"Café\" in nodes"])
  })
})

describe("what checking a Sankey diagram says", () => {
  const codes = (model: Sankey) => Array.map(Diagram.problems(Sankey, model), (p) => [p.code, p.severity, p.at])
  const cases: ReadonlyArray<readonly [name: string, model: Sankey, said: ReadonlyArray<readonly [string, string]>]> = [
    ["flows of which one is 0", of([["a", "b", 0], ["b", "c", 1]]), []],
    ["flows that part and meet again", of([["a", "b", 1], ["a", "c", 1], ["b", "d", 1], ["c", "d", 1]]), []],
    ["a loop past the first node", of([["a", "b", 1], ["b", "c", 1], ["c", "b", 1]]), [["sankey/cycle", "/links"]]],
    ["a loop, and a node into itself", of([["a", "b", 1], ["b", "a", 1], ["b", "b", 1]]), [["sankey/self", "/links/b->b"]]],
    ["a node into itself twice", of([["a", "a", 1], ["a", "a", 2]]), [
      ["sankey/self", "/links/a->a"],
      ["sankey/self", "/links/a->a#2"]
    ]],
    ["the words for a link's colour", of([["a", "b", 1]], { linkColor: "gradient" }), []],
    ["a link's colour by its name", of([["a", "b", 1]], { linkColor: "red" }), []],
    ["a link's colour that is none", of([["a", "b", 1]], { linkColor: "sauce" }), [["sankey/color", "/linkColor"]]]
  ]
  for (const [name, model, said] of cases) {
    it(`says ${said.length === 0 ? "nothing" : said[0]?.[0]} of ${name}`, () => {
      expect(codes(model)).toEqual(Array.map(said, ([code, at]) => [code, "warning", at]))
    })
  }
})

/** The drawing, its bars by node and its bands by flow: each band's top and thickness at its source and its target. */
const placed = (model: Sankey, width?: number) =>
  Effect.map(draw(model, width), ({ scene }) => ({
    bar: (name: string) => box(scene, `nodes/${name}`),
    bands: Array.map(Array.filter(Array.filter(scene.marks, isPath), (k) => k.role === "edge"), (k) => {
      const p = k.outline.contours[0]?.points ?? []
      const n = (i: number) => p[i] ?? NaN
      return { x0: n(0), x1: n(6), top0: n(1), top1: n(7), thick0: n(19) - n(1), thick1: n(13) - n(7) }
    }),
    label: (name: string) => box(scene, `nodes/${name}#label`),
    scene
  }))
type Placed = Effect.Success<ReturnType<typeof placed>>
const bottom = (b: Scene.Box) => b.y + b.height
const near = (n: number, digits = 4) => expect.closeTo(n, digits)

layer(Testing.TestTextMetrics.layer())("a Sankey diagram's columns", (it) => {
  // a to d is the longest way; e and s come in late, f ends early.
  const flows: ReadonlyArray<Flow> = [
    ["a", "b", 10],
    ["b", "c", 10],
    ["c", "d", 10],
    ["e", "d", 5],
    ["a", "f", 3],
    ["s", "d", 2],
    ["s", "c", 1]
  ]
  const nodes = ["a", "b", "c", "d", "e", "f", "s"]
  const cases: ReadonlyArray<readonly [alignment: Sankey["alignment"], how: string, columns: ReadonlyArray<number>]> = [
    [undefined, "from the left, the last nodes at the right", [0, 1, 2, 3, 0, 3, 0]],
    ["justify", "from the left, the last nodes at the right", [0, 1, 2, 3, 0, 3, 0]],
    ["left", "from the left", [0, 1, 2, 3, 0, 1, 0]],
    ["right", "from the right", [0, 1, 2, 3, 2, 3, 1]],
    ["center", "from the left, a first node beside its nearest target", [0, 1, 2, 3, 2, 1, 1]]
  ]
  for (const [alignment, how, columns] of cases) {
    it.effect(`stand ${how}, for ${alignment ?? "no"} alignment, evenly across the chart's width`, () =>
      Effect.gen(function*() {
        const { bar } = yield* placed(of(flows, { width: 500, nodeWidth: 20, ...(alignment && { alignment }) }))
        // Four columns: three steps from the first bar's left to the last's, which ends at the width.
        const step = (500 - 20) / 3
        const left = bar("a").x
        expect(Array.map(nodes, (n) => (bar(n).x - left) / step)).toEqual(Array.map(columns, (c) => near(c)))
        expect(bar("d").width).toBe(20)
      }))
  }

  it.effect("are one where no node flows into another", () =>
    Effect.gen(function*() {
      const { bar } = yield* placed({ nodes: [{ name: "a" }, { name: "b" }], links: [] })
      expect(bar("b").x).toBe(bar("a").x)
      expect(bar("b").y).toBeGreaterThan(bottom(bar("a")))
    }))
})

layer(Testing.TestTextMetrics.layer())("a Sankey diagram's bars", (it) => {
  const flows: ReadonlyArray<Flow> = [["a", "c", 30], ["b", "c", 10], ["c", "d", 20]]
  // The first column holds 40 and one gap, so a unit is (height - gap) / 40.
  const cases: ReadonlyArray<readonly [name: string, more: Omit<Sankey, "nodes" | "links">, unit: number]> = [
    ["400 px and a gap of 12 unless the chart says", {}, 388 / 40],
    ["the chart's height", { height: 200 }, 188 / 40],
    ["the chart's gap", { nodePadding: 40 }, 360 / 40]
  ]
  for (const [name, more, unit] of cases) {
    it.effect(`are as tall as what passes through them, by ${name}`, () =>
      Effect.gen(function*() {
        const { bar } = yield* placed(of(flows, more))
        // More flows into c than out of it: the more counts.
        expect(Array.map(["a", "b", "c", "d"], (n) => bar(n).height / unit)).toEqual(Array.map([30, 10, 40, 20], (v) => near(v)))
        expect(bar("b").y - bottom(bar("a"))).toBeCloseTo(more.nodePadding ?? 12, 4)
      }))
  }

  it.effect("count what flows out where it is more than what flows in", () =>
    Effect.gen(function*() {
      const { bar } = yield* placed(of([["a", "b", 10], ["b", "c", 25], ["b", "d", 15]]))
      expect(bar("b").height / bar("a").height).toBeCloseTo(4, 4)
    }))

  it.effect("keep their label's height where the column can afford it, the tall ones giving it", () =>
    Effect.gen(function*() {
      const { bar, label } = yield* placed(of([["a", "t", 1000], ["b", "t", 1], ["c", "t", 1]], { nodePadding: 2 }))
      const line = label("b").height
      const middle = (n: string) => bar(n).y + bar(n).height / 2
      expect(middle("c") - middle("b")).toBeGreaterThanOrEqual(line - 0.01)
      // b and c take a line each, less their two gaps' share: a has the rest.
      expect(bar("a").height).toBeCloseTo(400 - 2 * line, 1)
      expect(bar("a").height / bar("t").height).toBeCloseTo(1000 / 1002, 4)
    }))

  it.effect("give up their label's height where forty of them have no room for it", () =>
    Effect.gen(function*() {
      const flows = Array.makeBy(40, (i): Flow => [`n${i}`, "t", 1])
      const { bar } = yield* placed(of(flows, { nodePadding: 2 }))
      // 39 gaps of 2 leave 322 px for 40 bars.
      expect(bar("n0").height).toBeCloseTo(322 / 40, 4)
      expect(bar("n1").y - bottom(bar("n0"))).toBeCloseTo(2, 4)
    }))

  it.effect("share the height as gaps where the gaps alone would pass it", () =>
    Effect.gen(function*() {
      const flows = Array.makeBy(60, (i): Flow => [`n${i}`, "t", 1])
      const { bar } = yield* placed(of(flows))
      expect(bar("n1").y - bar("n0").y).toBeCloseTo(400 / 59, 4)
      expect(bar("n59").y - bar("n0").y).toBeCloseTo(400, 4)
    }))

  it.effect("are a line, and their bands too, where nothing flows", () =>
    Effect.gen(function*() {
      const { bands, bar } = yield* placed(of([["a", "b", 0], ["b", "c", 0]]))
      expect([bar("a").height, bar("b").height, ...Array.map(bands, (b) => b.thick0)]).toEqual([1, 1, near(1), near(1)])
    }))

  it.effect("are no wider than 200 px", () =>
    Effect.gen(function*() {
      const { bar } = yield* placed(of([["a", "b", 1]], { nodeWidth: 300 }))
      expect([bar("a").width, bar("b").x - bar("a").x]).toEqual([200, near(400)])
    }))
})

layer(Testing.TestTextMetrics.layer())("a Sankey diagram's bands", (it) => {
  const flows: ReadonlyArray<Flow> = [
    ["a", "x", 5],
    ["a", "y", 3],
    ["a", "z", 2],
    ["b", "y", 4],
    ["b", "x", 1],
    ["y", "t", 7],
    ["x", "t", 6],
    ["z", "t", 2],
    ["b", "t", 3]
  ]
  /** The bands at one side of a node, from the top, each with the middle of the bar at its other end. */
  const side = ({ bands, bar }: Placed, name: string, out: boolean) =>
    Array.sortWith(
      Array.flatMap(flows, ([source, target], i) => {
        const b = bands[i]
        if (b === undefined || (out ? source : target) !== name) return []
        const other = bar(out ? target : source)
        return [{ top: out ? b.top0 : b.top1, thick: out ? b.thick0 : b.thick1, other: other.y + other.height / 2 }]
      }),
      (b) => b.top,
      Order.Number
    )

  it.effect("are as thick as their flow at both ends, from one bar's side to the next's", () =>
    Effect.gen(function*() {
      const { bands, bar } = yield* placed(of(flows))
      // y takes 7 in and gives 7 out, so its bar is 7 units tall.
      const unit = bar("y").height / 7
      expect(Array.map(bands, (b) => [b.thick0, b.thick1, b.x0, b.x1])).toEqual(
        Array.map(flows, ([source, target, value]) => [
          near(value * unit),
          near(value * unit),
          near(bar(source).x + bar(source).width),
          near(bar(target).x)
        ])
      )
    }))

  it.effect("fill each bar's side from its top with no room between, in the order of their other ends", () =>
    Effect.gen(function*() {
      const p = yield* placed(of(flows))
      for (const [name, out] of [["a", true], ["b", true], ["x", false], ["y", false], ["t", false]] as const) {
        const all = side(p, name, out)
        const tops = Array.map(all, (_, i) => p.bar(name).y + Number.sumAll(Array.map(all.slice(0, i), (b) => b.thick)))
        expect(Array.map(all, (b) => b.top), name).toEqual(Array.map(tops, (y) => near(y)))
        expect(Array.map(all, (b) => b.other), name).toEqual(Array.sort(Array.map(all, (b) => b.other), Order.Number))
        expect(Number.sumAll(Array.map(all, (b) => b.thick)), name).toBeCloseTo(p.bar(name).height, 4)
      }
    }))

  it.effect("between the same two bars keep the flows' order", () =>
    Effect.gen(function*() {
      const { bands: [first, second] } = yield* placed(of([["a", "b", 1], ["a", "b", 3]]))
      expect([second?.top0, second?.top1]).toEqual([
        near((first?.top0 ?? NaN) + (first?.thick0 ?? NaN)),
        near((first?.top1 ?? NaN) + (first?.thick1 ?? NaN))
      ])
    }))

  it.effect("do not cross where the bars can stand another way", () =>
    Effect.gen(function*() {
      for (const crossed of [[["a", "d", 3], ["b", "c", 5]], [["b", "c", 5], ["a", "d", 3]]] satisfies ReadonlyArray<ReadonlyArray<Flow>>) {
        const { bar } = yield* placed({ ...of(crossed), nodes: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }] })
        expect(bar("a").y < bar("b").y).toBe(bar("d").y < bar("c").y)
      }
    }))

  it.effect("on a loop are thin, and the others as thick as they flow", () =>
    Effect.gen(function*() {
      const { bands, bar } = yield* placed(of([["a", "b", 4], ["b", "c", 4], ["c", "b", 2], ["d", "e", 3]]))
      expect(Array.map(bands, (b) => b.thick0)).toEqual([near(1), near(1), near(1), near(bar("d").height)])
      expect(bar("d").height).toBeGreaterThan(100)
    }))

  it.effect("and bars stay in a chart whose flows are close to the largest number or the least", () =>
    Effect.gen(function*() {
      for (const by of [1e308, 1e-300]) {
        const { bar } = yield* placed(of([["a", "c", 0.75 * by], ["b", "c", 0.25 * by]]))
        expect([bar("a").height, bar("b").height], `${by}`).toEqual([near(291), near(97)])
      }
    }))
})

// LOADER, for one run only
try { await import("./QuadrantPoints.test.ts") } catch (e) { it("loads QuadrantPoints", () => { throw e }) }
try { await import("./RadarScale.test.ts") } catch (e) { it("loads RadarScale", () => { throw e }) }
try { await import("./PieSlices.test.ts") } catch (e) { it("loads PieSlices", () => { throw e }) }
try { await import("./TimelinePeriods.test.ts") } catch (e) { it("loads TimelinePeriods", () => { throw e }) }
try { await import("./JourneyScores.test.ts") } catch (e) { it("loads JourneyScores", () => { throw e }) }
try { await import("./AgentSteps.test.ts") } catch (e) { it("loads AgentSteps", () => { throw e }) }
try { await import("./ArchitectureSides.test.ts") } catch (e) { it("loads ArchitectureSides", () => { throw e }) }
try { await import("./BlockCells.test.ts") } catch (e) { it("loads BlockCells", () => { throw e }) }
try { await import("./C4Calls.test.ts") } catch (e) { it("loads C4Calls", () => { throw e }) }
try { await import("./ClassMembers.test.ts") } catch (e) { it("loads ClassMembers", () => { throw e }) }
try { await import("./CynefinDomains.test.ts") } catch (e) { it("loads CynefinDomains", () => { throw e }) }
try { await import("./ErRows.test.ts") } catch (e) { it("loads ErRows", () => { throw e }) }
try { await import("./EventFrames.test.ts") } catch (e) { it("loads EventFrames", () => { throw e }) }
try { await import("./FlowchartLines.test.ts") } catch (e) { it("loads FlowchartLines", () => { throw e }) }
try { await import("./GitHistory.test.ts") } catch (e) { it("loads GitHistory", () => { throw e }) }
try { await import("./KanbanCards.test.ts") } catch (e) { it("loads KanbanCards", () => { throw e }) }
try { await import("./MindmapIdeas.test.ts") } catch (e) { it("loads MindmapIdeas", () => { throw e }) }
try { await import("./PacketBits.test.ts") } catch (e) { it("loads PacketBits", () => { throw e }) }
try { await import("./RailroadRules.test.ts") } catch (e) { it("loads RailroadRules", () => { throw e }) }
try { await import("./RequirementFields.test.ts") } catch (e) { it("loads RequirementFields", () => { throw e }) }
try { await import("./SequenceLanes.test.ts") } catch (e) { it("loads SequenceLanes", () => { throw e }) }
try { await import("./SequenceList.test.ts") } catch (e) { it("loads SequenceList", () => { throw e }) }
try { await import("./SequenceSteps.test.ts") } catch (e) { it("loads SequenceSteps", () => { throw e }) }
try { await import("./SequenceText.test.ts") } catch (e) { it("loads SequenceText", () => { throw e }) }
try { await import("./StateScopes.test.ts") } catch (e) { it("loads StateScopes", () => { throw e }) }
try { await import("./SwimlaneBands.test.ts") } catch (e) { it("loads SwimlaneBands", () => { throw e }) }
try { await import("./TreeEntries.test.ts") } catch (e) { it("loads TreeEntries", () => { throw e }) }
try { await import("./TreemapCells.test.ts") } catch (e) { it("loads TreemapCells", () => { throw e }) }
try { await import("./UseCaseLines.test.ts") } catch (e) { it("loads UseCaseLines", () => { throw e }) }
try { await import("./VennRegions.test.ts") } catch (e) { it("loads VennRegions", () => { throw e }) }
try { await import("./WardleyPlaces.test.ts") } catch (e) { it("loads WardleyPlaces", () => { throw e }) }
