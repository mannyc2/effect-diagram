/**
 * Which of a look's rules reach a part and which of them wins, by the order the selector's docs give (id, class, where,
 * collection, role, type); how looks are put together; and what work a change of look asks for.
 */
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

type When = Look.Rule["when"]
const fill = (when: When, color: string): Look.Rule => Look.rule(when, { fill: color })
const withRules = (...rules: ReadonlyArray<Look.Rule>) => Look.merge(Look.standard, { rules })

/** One node of a toy diagram, and what the rules of a look give its box. */
const NODE = { id: "a", class: "hot big", kind: "job", size: 3 }
const boxOf = (look: Look.Look, type = "toy"): Look.Style => Look.styler(look, type)("nodes", "a", NODE, "node")

describe("two rules for one part", () => {
  const pairs: ReadonlyArray<readonly [name: string, more: When, less: When]> = [
    ["its id over its class", { ids: ["a"] }, { class: "hot", collection: "nodes", role: "node", type: "toy" }],
    ["its class over its fields", { class: "hot" }, { where: { kind: { is: "job" }, size: { from: 1 } } }],
    ["two fields over one", { where: { kind: { is: "job" }, size: { from: 1 } } }, { where: { size: { is: 3 } } }],
    ["a field over its collection", { where: { size: { is: 3 } } }, { collection: "nodes", role: "node", type: "toy" }],
    ["its collection over its role", { collection: "nodes" }, { role: "node", type: "toy" }],
    ["its role over its diagram's type", { role: "node" }, { type: "toy" }],
    ["its diagram's type over nothing", { type: "toy" }, {}]
  ]
  for (const [name, more, less] of pairs) {
    it(`go by ${name}, in either order`, () => {
      expect(boxOf(withRules(fill(more, "more"), fill(less, "less")))).toEqual({ fill: "more" })
      expect(boxOf(withRules(fill(less, "less"), fill(more, "more")))).toEqual({ fill: "more" })
    })
  }

  it("go by the later one where they name as much, and each keeps what only it sets", () => {
    const look = withRules(
      Look.rule({ role: "node" }, { fill: "first", stroke: "edge" }),
      Look.rule({ role: "node" }, { fill: "second", opacity: 0.5 })
    )
    expect(boxOf(look)).toEqual({ fill: "second", stroke: "edge", opacity: 0.5 })
  })
})

describe("the styles of a model", () => {
  const keyings = [{ key: "nodes", id: "id" }, { key: "links", id: "id" }]
  const model = { nodes: [NODE, { id: "b/c", kind: "gate" }], links: [{ id: "a", kind: "job" }] }
  const stylesOf = (
    look: Look.Look,
    own?: ReadonlyArray<readonly [string, Look.Style]>
  ) => Look.stylesOf(look, "toy", keyings, model, own)

  it("find each part's element by its key, so a rule tests the part's own fields", () => {
    const styles = stylesOf(withRules(
      fill({ where: { kind: { is: "job" } }, collection: "nodes" }, "job"),
      fill({ where: { kind: { is: "gate" } } }, "gate")
    ))
    expect(styles("nodes/a", "node")).toEqual({ fill: "job" })
    // A key may hold a slash of its own: the collection ends at the first.
    expect(styles("nodes/b/c", "node")).toEqual({ fill: "gate" })
    expect(styles("links/a", "edge")).toEqual({})
    expect(styles("nodes/none", "node")).toEqual({})
  })

  it("put the rules over the type's own style for a part", () => {
    const own = [["nodes/a", { fill: "own", stroke: "own" }]] as const
    expect(stylesOf(withRules(fill({ role: "node" }, "ruled")), own)("nodes/a", "node")).toEqual({
      fill: "ruled",
      stroke: "own"
    })
    expect(stylesOf(Look.standard, own)("nodes/a", "node")).toEqual({ fill: "own", stroke: "own" })
    expect(stylesOf(Look.standard, own)("links/a", "edge")).toEqual({})
  })

  const chrome: ReadonlyArray<readonly [name: string, when: When, reaches: boolean]> = [
    ["reached by a rule for their role", { role: "title" }, true],
    ["reached by a rule for their role in this type", { role: "title", type: "toy" }, true],
    ["not reached by a rule for another type", { role: "title", type: "pie" }, false],
    ["not reached by a rule for another role", { role: "axis" }, false],
    ["not reached by a rule for everything", {}, false],
    ["not reached by a rule that names an id", { role: "title", ids: ["a"] }, false],
    ["not reached by a rule that names a class", { role: "title", class: "hot" }, false],
    ["not reached by a rule that tests a field", { role: "title", where: { kind: { is: "job" } } }, false],
    ["not reached by a rule that names a collection", { role: "title", collection: "nodes" }, false]
  ]
  for (const [name, when, reaches] of chrome) {
    it(`leave marks that draw no part ${name}`, () => {
      expect(stylesOf(withRules(fill(when, "ruled")))(undefined, "title")).toEqual(reaches ? { fill: "ruled" } : {})
    })
  }
})

describe("Look.merge", () => {
  it("puts fields over the look's own one level deep, and lists and deeper fields whole", () => {
    const { metrics } = Look.merge(Look.standard, {
      metrics: { space: { grid: 8, margin: { wide: 1, narrow: 2 } }, maxWidth: { pie: 500 }, density: "airy" }
    })
    expect(metrics.space).toEqual({ ...Look.standard.metrics.space, grid: 8, margin: { wide: 1, narrow: 2 } })
    expect(metrics.maxWidth).toEqual({ gantt: 1200, xychart: 960, pie: 500 })
    expect(metrics).toMatchObject({ density: "airy", stroke: Look.standard.metrics.stroke })
    const { light } = Look.merge(Look.standard, { light: { categorical: ["red"] } })
    expect(light).toEqual({ ...Look.standard.light, categorical: ["red"] })
  })

  it("puts a dark palette for a look that has none over its light one", () => {
    const night = Look.merge(Look.print, { light: { text: "#010101" }, dark: { canvas: "#000000" } })
    expect(night.dark).toEqual({ ...Look.print.light, text: "#010101", canvas: "#000000" })
    expect(Look.merge(Look.print, { light: { text: "#010101" } }).dark).toBeUndefined()
  })

  it("adds shapes, line ends, defs and types by name, each type's refinements merged in turn", () => {
    const box = { path: "M0 0L1 0L1 1Z" }
    const glow = { _tag: "Glow", blur: 1, color: "accent" } as const
    const pie = fill({ role: "node" }, "pie")
    const look = Look.merge(
      Look.standard,
      { shapes: { box }, defs: { effects: { glow } }, types: { pie: { name: "p", rules: [pie] } } },
      { types: { pie: { light: { text: "red" }, rules: [pie] }, gantt: { name: "g" } } }
    )
    expect(look.shapes).toEqual({ ...Look.standard.shapes, box })
    expect(look.defs?.effects).toEqual({ ...Look.standard.defs?.effects, glow })
    expect(look.types).toEqual({ pie: { name: "p", light: { text: "red" }, rules: [pie, pie] }, gantt: { name: "g" } })
  })
})

describe("the look one type draws in", () => {
  const look = Look.merge(withRules(fill({ role: "node" }, "all")), {
    types: { pie: { light: { text: "red" }, rules: [fill({ role: "node" }, "pie")] } }
  })

  it("is the look with that type's refinements over it, and nobody's refinements left", () => {
    const pie = Look.forType(look, "pie")
    expect(pie.light).toEqual({ ...look.light, text: "red" })
    expect(pie.rules).toEqual([fill({ role: "node" }, "all"), fill({ role: "node" }, "pie")])
    expect(pie.types).toBeUndefined()
    expect(Look.forType(look, "gantt")).toEqual({ ...look, types: undefined })
    expect(Look.forType(Look.standard, "pie")).toBe(Look.standard)
  })

  it("is the one its styles come from", () => {
    expect(boxOf(look, "pie")).toEqual({ fill: "pie" })
    expect(boxOf(look, "gantt")).toEqual({ fill: "all" })
  })
})

describe("Look.affects", () => {
  const { standard } = Look
  const change = (override: Look.Override) => Look.affects(standard, Look.merge(standard, override))
  const ruled = (set: Look.Style): Look.Override => ({ rules: [Look.rule({ role: "node" }, set)] })
  const measured: ReadonlyArray<Look.Style> = [
    { size: "title" },
    { weight: 700 },
    { font: "mono" },
    { shape: "box" },
    { icon: "a:b" },
    { hidden: false }
  ]
  const read: ReadonlyArray<Look.Style> = [
    { fill: "red" },
    { stroke: "red" },
    { strokeWidth: 2 },
    { dash: [1] },
    { opacity: 0 },
    { color: "red" },
    { head: "none" },
    { tail: "none" },
    { effect: "sticker" },
    { blend: "multiply" }
  ]

  it("asks for a new layout when a rule sets what is measured, and for a redraw when it sets anything else", () => {
    for (const set of measured) expect(change(ruled(set)), JSON.stringify(set)).toBe("layout")
    for (const set of read) expect(change(ruled(set)), JSON.stringify(set)).toBe("redraw")
  })

  it("asks for a new layout when such a rule picks other parts", () => {
    const boxes = (when: When) => withRules(Look.rule(when, { shape: "box" }))
    expect(Look.affects(boxes({ ids: ["a"] }), boxes({ ids: ["b"] }))).toBe("layout")
  })

  it("asks for a new layout for metrics, but for a redraw for a face's file", () => {
    expect(change({ metrics: { space: { grid: 8 } } })).toBe("layout")
    expect(change({ metrics: { font: { family: "Inter" } } })).toBe("layout")
    expect(change({ metrics: { font: { src: "data:font/woff2;base64,AA" } } })).toBe("redraw")
    expect(change({ markers: { dot: { path: "M0 0L1 0.5" } } })).toBe("redraw")
  })

  it("asks as much of what one type refines", () => {
    expect(change({ types: { pie: { metrics: { space: { grid: 8 } } } } })).toBe("layout")
    expect(change({ types: { pie: ruled({ shape: "box" }) } })).toBe("layout")
    expect(change({ types: { pie: { light: { text: "red" } } } })).toBe("redraw")
    // A type that refines nothing a drawing reads is as good as none.
    expect(change({ types: { pie: { name: "ours" } } })).toBe("paint")
  })
})

describe("names of colours", () => {
  it("are none when they are not one colour of the palette", () => {
    const names = [
      "accent.0",
      "categorical",
      "categorical.03",
      "categorical.-1",
      "categorical.1.5",
      "dash",
      "dash.reply"
    ]
    // What every object inherits is no colour either, nor is a step past the last.
    for (const name of [...names, "constructor", "toString", "", "sequential.7", "categorical.1x"]) {
      expect(Look.colorOf(Look.standard.light, name), name).toEqual(Option.none())
    }
    const { categorical, sequential } = Look.standard.light
    expect(Look.colorOf(Look.standard.light, "categorical.0")).toEqual(Array.head(categorical))
    expect(Look.colorOf(Look.standard.light, "sequential.6")).toEqual(Array.last(sequential))
  })

  it("and widths are a token's stroke or px as they are", () => {
    const { metrics } = Look.standard
    expect(Look.widthOf(metrics, "emphasis")).toEqual(Option.some(metrics.stroke.emphasis))
    for (const px of [0, 3.5]) expect(Look.widthOf(metrics, px)).toEqual(Option.some(px))
    expect(Look.widthOf(metrics, undefined)).toEqual(Option.none())
  })
})
