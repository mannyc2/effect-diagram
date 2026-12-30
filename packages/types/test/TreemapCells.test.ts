/**
 * A treemap's nodes and their sizes: what each Mermaid line says of one, how a value is written, and how much of the
 * chart each cell takes. A cell's area is its value's share, so shares are worked out by hand from the values.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Treemap } from "@effect-diagram/types/types/treemap"
import { mermaid } from "@effect-diagram/types/types/treemap/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isRect } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Treemap, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts
type Node = Treemap["nodes"][number]

describe("a node in Mermaid's treemap", () => {
  const cases: ReadonlyArray<readonly [line: string, node: Node, written?: string]> = [
    ["\"Rent\": 1200", { id: "Rent", value: 1200 }],
    ["\"Rent\": 1,200", { id: "Rent", value: 1200 }, "\"Rent\": 1200"],
    ["\"Rent\", 12.5", { id: "Rent", value: 12.5 }, "\"Rent\": 12.5"],
    ["'Rent': 0", { id: "Rent", value: 0 }, "\"Rent\": 0"],
    ["\"Rent a car\": 5", { id: "Rent_a_car", name: "Rent a car", value: 5 }],
    ["'a \"b\"': 5", { id: "a_b_", name: "a \"b\"", value: 5 }],
    ["\"Rent\": 5:::big", { id: "Rent", value: 5, class: "big" }],
    ["\"Rent\"", { id: "Rent" }],
    ["\"Rent\":::big", { id: "Rent", class: "big" }]
  ]
  for (const [line, node, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Treemap = { nodes: [node] }
      expect(read(`treemap\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["treemap-beta", written], []])
    })
  }

  it("is in the section above it that is indented less, and a section's own size is not written", () => {
    const { model } = read("treemap-beta\n\"Home\"\n  \"Rent\": 5\n  \"Food\"\n    \"Out\": 1\n\"Fun\": 2")
    expect(Array.map(model?.nodes ?? [], (n) => [n.id, n.parent, n.value])).toEqual([
      ["Home", undefined, undefined],
      ["Rent", "Home", 5],
      ["Food", "Home", undefined],
      ["Out", "Food", 1],
      ["Fun", undefined, 2]
    ])
    const { problems, text } = write({ nodes: [{ id: "Home", value: 9 }, { id: "Rent", parent: "Home", value: 5 }] })
    expect(lines(text)).toEqual(["treemap-beta", "\"Home\"", "\"Rent\": 5"])
    expect(Array.map(problems, (p) => p.code)).toEqual(["lossy"])
  })

  it("whose size is no number is an error at its line", () => {
    const { model, problems } = read("treemap\n\"A\": 1\n\"B\": .")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.span?.line, p.message])).toEqual([[
      "syntax",
      3,
      "line 3: . is not a number"
    ]])
  })

  const keys: ReadonlyArray<readonly [key: string, more: Partial<Treemap>]> = [
    ["valueFormat: \"$,\"", { valueFormat: "$," }],
    ["showValues: false", { showValues: false }],
    // Mermaid gives the chart's size in tens of px.
    ["nodeWidth: 50", { width: 500 }],
    ["nodeHeight: 30", { height: 300 }]
  ]
  for (const [key, more] of keys) {
    it(`the config's ${key} is read, and written again`, () => {
      const model: Treemap = { nodes: [{ id: "A", value: 1 }], ...more }
      const text = `---\nconfig:\n  treemap:\n    ${key}\n---\ntreemap-beta\n"A": 1`
      expect(read(text)).toEqual({ model, problems: [] })
      expect(read(write(model).text)).toEqual({ model, problems: [] })
    })
  }
})

describe("a treemap's alt text", () => {
  /** How one value is said in a format. */
  const said = (value: number, valueFormat?: string) => {
    const text = Diagram.describe(Treemap, {
      nodes: [{ id: "A", value }],
      ...(valueFormat !== undefined && { valueFormat })
    })
    return /- A: (.*) \(100%\)$/.exec(text)?.[1]
  }
  // As d3's format writes them.
  const formats: ReadonlyArray<readonly [format: string | undefined, value: number, text: string]> = [
    [undefined, 1234567, "1,234,567"],
    [undefined, 999, "999"],
    [undefined, 1234.5, "1,234.5"],
    [",", 1000, "1,000"],
    ["$,", 1234, "$1,234"],
    ["$0,0", 1234, "$1,234"],
    ["$,.2f", 1234.5, "$1,234.50"],
    [".1f", 1234.56, "1234.6"],
    ["f", 1.5, "1.500000"],
    [".1%", 0.256, "25.6%"],
    [".0%", 0.256, "26%"],
    ["d", 3.6, "4"],
    [",d", 12345.2, "12,345"],
    [".2e", 1234, "1.23e+3"],
    ["+,", 1234, "+1,234"],
    [".3~f", 1.5, "1.5"],
    [".2~f", 3, "3"],
    ["not a format", 1234, "1,234"]
  ]
  for (const [format, value, text] of formats) {
    it(`${value} in ${format ?? "no format"} is ${text}`, () => expect(said(value, format)).toBe(text))
  }

  it("lists each node under its section, a section's size its nodes', each with its share of the whole", () => {
    const nodes: ReadonlyArray<Node> = [
      { id: "home", name: "Home" },
      { id: "rent", parent: "home", value: 60 },
      { id: "food", parent: "home", value: 35 },
      { id: "fun", value: 5 },
      { id: "none", value: 0 }
    ]
    expect(Diagram.describe(Treemap, { title: "Budget", nodes })).toBe(Array.join([
      "Budget: a treemap of 3 leaves, 100 in all.",
      "- Home: 95 (95%)",
      "  - rent: 60 (60%)",
      "  - food: 35 (35%)",
      "- fun: 5 (5.0%)",
      "- none: 0 (0.0%)"
    ], "\n"))
  })

  it("with nothing to share says 0%", () => {
    expect(Diagram.describe(Treemap, { nodes: [{ id: "a", value: 0 }] })).toBe(
      "A treemap of 0 leaves, 0 in all.\n- a: 0 (0%)"
    )
  })
})

const draw = (model: Treemap, engine?: string) =>
  Effect.map(
    td.drawing().succeedEffect(model, { width: 1440, layout: engine === undefined ? {} : { engine } }),
    ({ scene }) => scene
  )
const cell = (scene: Scene.Scene, id: string) => {
  const rects = Array.filter(scene.marks, (m) => isRect(m) && m.part === `nodes/${id}`)
  return box(scene, rects[0]?.id ?? id)
}
const leaves = (values: ReadonlyArray<number>): Treemap => ({
  width: 400,
  height: 400,
  nodes: Array.map(values, (value, i) => ({ id: "abcdef"[i] ?? "", value }))
})

layer(Testing.TestTextMetrics.layer())("a treemap's cells", (it) => {
  for (const engine of [undefined, "ordered"]) {
    it.effect(`tile the chart by their values, ${engine ?? "squarified"}`, () =>
      Effect.gen(function*() {
        const values = [40, 30, 20, 10]
        const scene = yield* draw(leaves(values), engine)
        const cells = Array.map(["a", "b", "c", "d"], (id) => cell(scene, id))
        // The gaps between cells and whole pixels take a little from each: 2 % of the chart at most.
        Array.forEach(cells, ({ height, width }, i) =>
          expect(Math.abs(width * height / 160_000 - (values[i] ?? 0) / 100), `${i}`).toBeLessThan(0.02))
        for (const [i, a] of cells.entries()) {
          for (const b of cells.slice(i + 1)) {
            const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
            expect(apart).toBe(true)
          }
        }
      }))
  }

  it.effect("go largest first however they are listed, but ordered they go as they are listed, in one strip", () =>
    Effect.gen(function*() {
      const model = { ...leaves([10, 60, 30]), width: 600 }
      const square = yield* draw(model)
      const small = cell(square, "a")
      const large = cell(square, "b")
      expect([large.x < small.x, large.height > small.height]).toEqual([true, true])
      const ordered = yield* draw(model, "ordered")
      const [a, b, c] = Array.map(["a", "b", "c"], (id) => cell(ordered, id))
      expect(a && b && c && a.x < b.x && b.x < c.x).toBe(true)
      expect([a?.height, b?.height]).toEqual([c?.height, c?.height])
    }))

  it.effect("ordered, a strip runs down a section that is taller than wide", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ ...leaves([1, 1]), width: 200 }, "ordered")
      const a = cell(scene, "a")
      const b = cell(scene, "b")
      expect([a.x, a.width]).toEqual([b.x, b.width])
      expect(a.y + a.height).toBeLessThanOrEqual(b.y)
    }))

  it.effect("a section's nodes are in it, under its name; one of no size is not drawn, and said", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* td.drawing().succeedEffect({
        nodes: [{ id: "s" }, { id: "a", parent: "s", value: 3 }, { id: "b", parent: "s", value: 1 }, {
          id: "z",
          value: 0
        }]
      }, { width: 1440 })
      const s = cell(scene, "s")
      for (const id of ["a", "b"]) {
        const n = cell(scene, id)
        expect([n.x > s.x, n.y > s.y, n.x + n.width < s.x + s.width, n.y + n.height < s.y + s.height], id).toEqual([
          true,
          true,
          true,
          true
        ])
      }
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["omitted", "/nodes/z"]])
    }))
})
