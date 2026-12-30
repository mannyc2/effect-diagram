/**
 * A block diagram's statements: what each Mermaid line leaves in the model (blocks, spaces, groups and edges), what is
 * wrong with one that is no block, and how each is written back; and how the cells of a grid are filled.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { BlockDiagram } from "@effect-diagram/types/types/block"
import { mermaid } from "@effect-diagram/types/types/block/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(BlockDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts

type Block = BlockDiagram["blocks"][number]
type Edge = BlockDiagram["edges"][number]
const ab = [{ id: "a" }, { id: "b" }]

describe("an edge in Mermaid's block diagram", () => {
  const cases: ReadonlyArray<readonly [line: string, edge: Omit<Edge, "from" | "to">]> = [
    ["a --> b", {}],
    ["a --- b", { head: "none" }],
    ["a <--> b", { tail: "arrow" }],
    ["a ==> b", { line: "thick" }],
    ["a === b", { line: "thick", head: "none" }],
    ["a <==> b", { line: "thick", tail: "arrow" }],
    ["a -.-> b", { line: "dotted" }],
    ["a -.- b", { line: "dotted", head: "none" }],
    ["a <-.-> b", { line: "dotted", tail: "arrow" }],
    ["a -- \"to it\" --> b", { label: "to it" }],
    ["a == \"to it\" ==> b", { line: "thick", label: "to it" }],
    ["a -. \"to it\" .-> b", { line: "dotted", label: "to it" }],
    ["a -. \"to it\" .- b", { line: "dotted", head: "none", label: "to it" }]
  ]
  for (const [line, edge] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      const model: BlockDiagram = { blocks: ab, edges: [{ from: "a", to: "b", ...edge }] }
      expect(read(`block\na b\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["block", "a", "b", line], []])
    })
  }

  it("may have its words bare or in bars, and may follow another", () => {
    const edges = (line: string) => read(`block\n${line}`).model?.edges
    expect(edges("a -- to it --> b")).toEqual([{ from: "a", to: "b", label: "to it" }])
    expect(edges("a -->|to it| b")).toEqual([{ from: "a", to: "b", label: "to it" }])
    const two = [{ from: "a", to: "b" }, { from: "b", to: "c" }]
    expect([edges("a --> b --> c"), edges("a ----> b --> c")]).toEqual([two, two])
    expect(Array.map(edges("a --x b --> c") ?? [], ({ from, to }) => ({ from, to }))).toEqual(two)
    expect(edges("a -->|to it| b ==> c")).toEqual([
      { from: "a", to: "b", label: "to it" },
      { from: "b", to: "c", line: "thick" }
    ])
    expect(edges("a ===> b ==> c")).toEqual(Array.map(two, (e) => ({ ...e, line: "thick" })))
    expect(edges("a --> b -.-> c")).toEqual([{ from: "a", to: "b" }, { from: "b", to: "c", line: "dotted" }])
  })
})

describe("a line of blocks in Mermaid's block diagram", () => {
  const cases: ReadonlyArray<readonly [line: string, blocks: ReadonlyArray<Block>]> = [
    ["a b", ab],
    ["a[\"One\"] b(\"Two\")", [{ id: "a", label: "One" }, { id: "b", label: "Two", shape: "round" }]],
    ["a[\"a\"]", [{ id: "a" }]],
    ["a[One]", [{ id: "a", label: "One" }]],
    ["a{{\"One\"}}:3", [{ id: "a", label: "One", shape: "hexagon", span: 3 }]],
    ["a:2 b:1", [{ id: "a", span: 2 }, { id: "b" }]],
    ["a:1000", [{ id: "a", span: 1000 }]],
    ["a space b", [{ id: "a" }, { kind: "space" }, { id: "b" }]],
    ["space:3 a", [{ kind: "space", span: 3 }, { id: "a" }]],
    ["spaces a", [{ id: "spaces" }, { id: "a" }]],
    ["a<[\"Go\"]>(right)", [{ id: "a", label: "Go", points: ["right"] }]],
    ["a<[\"Go\"]>(x, up):2", [{ id: "a", label: "Go", points: ["x", "up"], span: 2 }]],
    ["a<[\"Go\"]>(sideways)", [{ id: "a", label: "Go", points: [] }]],
    ["a(\"One\")\na[\"Two\"]", [{ id: "a", label: "Two" }]]
  ]
  for (const [line, blocks] of cases) {
    it(`${JSON.stringify(line)} is read as it says`, () => {
      expect(read(`block\n${line}`)).toEqual({ model: { blocks, edges: [] }, problems: [] })
    })
  }

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["a:0", "expected a span of 1 to 1000, found \":0\""],
    ["a:1001", "expected a span of 1 to 1000, found \":1001\""],
    ["a:two", "expected a span of 1 to 1000, found \":two\""],
    ["space:0", "expected a span of 1 to 1000, found \":0\""],
    ["columns none", "expected a span of 1 to 1000, found \":none\""],
    ["a -->", "expected a block after the edge"],
    ["a ???", "expected a block, found \"???\""]
  ]
  for (const [line, says] of wrong) {
    it(`${line} is wrong: ${says}`, () => {
      const { model, problems } = read(`block\n  b\n  ${line}`)
      expect(model).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span?.line])).toEqual([["syntax", "error", 3]])
      expect(problems[0]?.message).toContain(says)
    })
  }

  it("has as many columns as it says, all in one row for auto, in the grid it stands in", () => {
    const { model } = read("block\ncolumns 3\nblock:g\ncolumns 1\na\nend\nblock:h\ncolumns 2\ncolumns auto\nb\nend")
    expect(model).toEqual({
      columns: 3,
      blocks: [
        { id: "g", kind: "group", columns: 1 },
        { id: "a", parent: "g" },
        { id: "h", kind: "group" },
        { id: "b", parent: "h" }
      ],
      edges: []
    })
  })
})

describe("a block diagram written as Mermaid", () => {
  const texts: ReadonlyArray<readonly [name: string, text: ReadonlyArray<string>]> = [
    ["blocks, spaces and what they span", ["columns 3", "a[\"One\"]:2", "b", "space", "space:2", "c((\"Two\"))"]],
    ["arrows and where they point", ["a<[\"Go\"]>(right, down)", "b<[\"Both\"]>(x):2"]],
    ["groups in groups", ["block:g[\"The g\"]:2", "columns 1", "a", "block:h", "b", "end", "end", "c"]]
  ]
  for (const [name, text] of texts) {
    it(`writes ${name} as they are read`, () => {
      const all = ["block", ...text]
      const { model, problems } = read(Array.join(all, "\n"))
      expect(problems).toEqual([])
      if (model === undefined) return expect.fail("a model")
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([all, []])
    })
  }

  const names: ReadonlyArray<readonly [id: string, reads: boolean]> = [
    ["ending", true],
    ["spaces", true],
    ["end", false],
    ["space", false],
    ["a-b", false]
  ]
  for (const [id, reads] of names) {
    it(`${reads ? "can" : "cannot"} name a block ${id}`, () => {
      const { problems } = write({ blocks: [{ id }], edges: [] })
      expect(Array.some(problems, (p) => p.severity === "error")).toBe(!reads)
    })
  }
})

layer(Testing.TestTextMetrics.layer())("a block diagram's grid", (it) => {
  const right = (b: Scene.Box) => b.x + b.width
  const bottom = (b: Scene.Box) => b.y + b.height
  const placed = (model: BlockDiagram) =>
    Effect.map(
      td.drawing().succeedEffect(model, { width: 1440 }),
      ({ scene }) => (id: string) => box(scene, `blocks/${id}`)
    )
  const blocks = (...ids: ReadonlyArray<string>) => Array.map(ids, (id) => ({ id }))

  it.effect("is one row where it has no columns", () =>
    Effect.gen(function*() {
      const at = yield* placed({ blocks: blocks("a", "b", "c"), edges: [] })
      expect([at("b").y, at("c").y]).toEqual([at("a").y, at("a").y])
      expect([right(at("a")) < at("b").x, right(at("b")) < at("c").x]).toEqual([true, true])
    }))

  it.effect("goes on to the next row where its columns are full, or a block spans more than are left", () =>
    Effect.gen(function*() {
      const at = yield* placed({
        columns: 3,
        blocks: [...blocks("a", "b"), { id: "wide", span: 2 }, { id: "c" }, { id: "all", span: 3 }],
        edges: []
      })
      // a b _ / wide wide c / all all all
      expect([at("b").y, at("c").y]).toEqual([at("a").y, at("wide").y])
      expect([bottom(at("a")) < at("wide").y, bottom(at("wide")) < at("all").y]).toEqual([true, true])
      expect([at("wide").x, right(at("wide"))]).toEqual([at("a").x, expect.closeTo(right(at("b")), 4)])
      expect([at("all").x, right(at("all"))]).toEqual([at("a").x, expect.closeTo(right(at("c")), 4)])
    }))

  it.effect("leaves the cells of a space empty", () =>
    Effect.gen(function*() {
      const at = yield* placed({
        columns: 3,
        blocks: [{ id: "a" }, { kind: "space" }, { id: "b" }, { kind: "space", span: 2 }, { id: "c" }],
        edges: []
      })
      const cell = at("a").width
      const gap = (at("b").x - right(at("a")) - cell) / 2
      expect(gap).toBeGreaterThan(0)
      expect([at("c").x, at("c").y > bottom(at("b"))]).toEqual([expect.closeTo(at("b").x, 4), true])
    }))

  it.effect("holds a group's blocks in the group, in the group's own columns", () =>
    Effect.gen(function*() {
      const at = yield* placed({
        blocks: [
          { id: "g", kind: "group", columns: 1 },
          { id: "a", parent: "g" },
          { id: "b", parent: "g" },
          { id: "c" }
        ],
        edges: []
      })
      expect([at("b").x, at("b").y > bottom(at("a"))]).toEqual([at("a").x, true])
      const g = at("g")
      expect([g.x < at("a").x, g.y < at("a").y, right(g) > right(at("a")), bottom(g) > bottom(at("b"))]).toEqual(
        [true, true, true, true]
      )
      expect(at("c").x).toBeGreaterThan(right(g))
    }))
})

it("a block diagram read aloud counts its blocks and edges, a space being none", () => {
  expect(Diagram.describe(BlockDiagram, {
    title: "Tea",
    blocks: [{ id: "a", label: "Boil" }, { kind: "space" }, { id: "b" }],
    edges: [{ from: "a", to: "b" }]
  })).toBe("Tea: a block diagram of 2 blocks and 1 edge: Boil; b.")
})
