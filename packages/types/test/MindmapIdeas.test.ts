/**
 * A mind map's ideas: the shape each pair of Mermaid's brackets gives, which idea another branches from, and how each is
 * written back.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Mindmap } from "@effect-diagram/types/types/mindmap"
import { mermaid } from "@effect-diagram/types/types/mindmap/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Mindmap, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts
type Node = Mindmap["nodes"][number]

describe("an idea in Mermaid's mindmap", () => {
  const cases: ReadonlyArray<readonly [line: string, node: Node, written?: string]> = [
    ["Plan", { id: "Plan" }],
    ["Plan the trip", { id: "Plan_the_trip", label: "Plan the trip" }],
    ["a[Plan it]", { id: "a", label: "Plan it", shape: "square" }],
    ["a(Plan it)", { id: "a", label: "Plan it", shape: "rounded" }],
    ["a((Plan it))", { id: "a", label: "Plan it", shape: "circle" }],
    ["a)Plan it(", { id: "a", label: "Plan it", shape: "cloud" }],
    ["a(Plan it(", { id: "a", label: "Plan it", shape: "cloud" }, "a)Plan it("],
    ["a))Plan it((", { id: "a", label: "Plan it", shape: "bang" }],
    ["a{{Plan it}}", { id: "a", label: "Plan it", shape: "hexagon" }],
    ["a(-Plan it-)", { id: "a", label: "Plan it" }, "a(-\"Plan it\"-)"],
    ["[Plan it]", { id: "Plan_it", label: "Plan it", shape: "square" }, "Plan_it[Plan it]"],
    ["a[\"Plan [it]\"]", { id: "a", label: "Plan [it]", shape: "square" }],
    ["a[\"say #quot;hi#quot;\"]", { id: "a", label: "say \"hi\"", shape: "square" }],
    ["a[\"`Plan\nit`\"]", { id: "a", label: "Plan\nit", shape: "square" }],
    ["a[a]", { id: "a", shape: "square" }]
  ]
  for (const [line, node, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Mindmap = { nodes: [node] }
      expect(read(`mindmap\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["mindmap", ...String.split(written, "\n")], []])
    })
  }

  it("has the icon and the class that the lines after it give", () => {
    const text = "mindmap\n  Plan\n  ::icon(fa fa-book)\n  :::urgent now\n    Book"
    const { model, problems } = read(text)
    expect(problems).toEqual([])
    expect(model?.nodes).toEqual([
      { id: "Plan", icon: "fa fa-book", class: "urgent now" },
      { id: "Book", parent: "Plan" }
    ])
    expect(model && read(write(model).text)).toEqual({ model, problems: [] })
  })

  it("branches from the one above it that is indented less", () => {
    const { model } = read("mindmap\nroot\n    a\n        b\n      c\n    d")
    expect(Array.map(model?.nodes ?? [], (n) => [n.id, n.parent])).toEqual([
      ["root", undefined],
      ["a", "root"],
      ["b", "a"],
      ["c", "a"],
      ["d", "root"]
    ])
  })

  it("said twice is two ideas, the second's id its own", () => {
    const { model } = read("mindmap\nroot\n  Book\n  Book")
    expect(Array.map(model?.nodes ?? [], (n) => n.label ?? n.id)).toEqual(["root", "Book", "Book"])
    expect(new Set(Array.map(model?.nodes ?? [], (n) => n.id)).size).toBe(3)
  })

  it("beside the root is an error at its line: Mermaid holds one", () => {
    const { model, problems } = read("mindmap\n  root\n    a\n  other one")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.span?.line, p.message])).toEqual([
      ["syntax", 4, "line 4: there can be only one root, and no node above other one is indented less"]
    ])
  })

  it("wraps where the config says", () => {
    const model: Mindmap = { nodes: [{ id: "a" }], maxNodeWidth: 120 }
    expect(read("---\nconfig:\n  mindmap:\n    maxNodeWidth: 120\n---\nmindmap\na")).toEqual({ model, problems: [] })
    expect(read(write(model).text)).toEqual({ model, problems: [] })
  })
})

describe("a mind map's alt text", () => {
  it("names the root and its branches, not theirs", () => {
    const nodes: ReadonlyArray<Node> = [
      { id: "r", label: "Trip" },
      { id: "a", label: "Book", parent: "r" },
      { id: "b", parent: "a" },
      { id: "c", parent: "r" }
    ]
    expect(Diagram.describe(Mindmap, { title: "Plan", nodes })).toBe(
      "Plan: a mind map of 4 ideas, around Trip: Book; c."
    )
    expect(Diagram.describe(Mindmap, { nodes: [] })).toBe("A mind map of 0 ideas.")
  })
})
