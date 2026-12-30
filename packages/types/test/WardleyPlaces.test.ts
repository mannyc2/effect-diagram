/**
 * A Wardley map's statements: where each line puts a component, what it says of a link, a pipeline and what goes over
 * the map, and how each is written back. The model counts from 0 to 100; Mermaid from 0 to 1, or in percent.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Wardley } from "@effect-diagram/types/types/wardley"
import { mermaid } from "@effect-diagram/types/types/wardley/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Wardley, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts
type Node = Wardley["nodes"][number]
type Link = Wardley["links"][number]
const at = { visibility: 50, evolution: 25 }

describe("a component in Mermaid's wardley-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, node: Node, written?: string]> = [
    ["component Tea [0.79, 0.61]", { id: "Tea", visibility: 79, evolution: 61 }],
    ["component Tea [79, 61.5]", { id: "Tea", visibility: 79, evolution: 61.5 }, "component Tea [0.79, 0.615]"],
    ["component Tea [1, 0]", { id: "Tea", visibility: 100, evolution: 0 }, "component Tea [1.0, 0.0]"],
    ["component Tea [100, 1.5]", { id: "Tea", visibility: 100, evolution: 1.5 }, "component Tea [1.0, 0.015]"],
    ["component Cup of Tea [0.5, 0.25]", { id: "Cup_of_Tea", label: "Cup of Tea", ...at }],
    ["component \"Tea, hot\" [0.5, 0.25]", { id: "Tea_hot", label: "Tea, hot", ...at }],
    ["anchor Business [0.5, 0.25]", { id: "Business", kind: "anchor", ...at }],
    ["component Tea [0.5, 0.25] label [10, -5]", { id: "Tea", ...at, labelOffset: { x: 10, y: -5 } }],
    ["component Tea [0.5, 0.25] (build)", { id: "Tea", ...at, sourcing: "build" }],
    ["component Tea [0.5, 0.25] (inertia)", { id: "Tea", ...at, inertia: true }],
    [
      "component Tea [0.5, 0.25] label [1, 2] (inertia) (market)",
      { id: "Tea", ...at, labelOffset: { x: 1, y: 2 }, sourcing: "market", inertia: true },
      "component Tea [0.5, 0.25] label [1, 2] (market) (inertia)"
    ]
  ]
  for (const [line, node, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Wardley = { nodes: [node], links: [] }
      expect(read(`wardley-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["wardley-beta", written], []])
    })
  }

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["component Tea [101, 50]", "visibility must be from 0 to 1, or a percentage to 100, and is 101"],
    ["component Tea [0.5, -0.1]", "evolution must be from 0 to 1, or a percentage to 100, and is -0.1"],
    ["component Tea [0.5]", "Tea needs two values: [visibility, evolution]"],
    ["pipeline Pot {", "pipeline Pot names no component written before it"]
  ]
  for (const [line, says] of wrong) {
    it(`${line} is an error at its line`, () => {
      const { model, problems } = read(`wardley-beta\ncomponent A [0.5, 0.5]\n${line}`)
      expect(model).toBe(undefined)
      expect([problems[0]?.code, problems[0]?.span?.line]).toEqual(["syntax", 3])
      expect(problems[0]?.message).toContain(says)
    })
  }
})

describe("a pipeline in Mermaid's wardley-beta", () => {
  const kettle: Node = { id: "Kettle", visibility: 45, evolution: 30 }
  const model: Wardley = {
    nodes: [
      kettle,
      { id: "Kettle_Gas", label: "Gas", pipeline: "Kettle", visibility: 45, evolution: 20 },
      { id: "Kettle_Electric", label: "Electric", pipeline: "Kettle", visibility: 45, evolution: 70 },
      { id: "Tea", ...at }
    ],
    links: []
  }
  const text = [
    "wardley-beta",
    "component Kettle [0.45, 0.3]",
    "pipeline Kettle {",
    "component Gas [0.2]",
    "component Electric [0.7]",
    "}",
    "component Tea [0.5, 0.25]"
  ]

  it("holds the components to its brace, each as visible as its own, and is written where the first is", () => {
    expect(read(Array.join(text, "\n"))).toEqual({ model, problems: [] })
    const written = write(model)
    expect([lines(written.text), written.problems]).toEqual([text, []])
  })

  it("has parts of one value", () => {
    const { problems } = read(
      "wardley-beta\ncomponent Kettle [0.45, 0.3]\npipeline Kettle {\ncomponent Gas [0.2, 0.3]\n}"
    )
    expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 4]])
    expect(problems[0]?.message).toContain("a part of a pipeline has one value, its evolution: Gas [e]")
  })
})

describe("a link in Mermaid's wardley-beta", () => {
  const nodes: ReadonlyArray<Node> = [{ id: "A", ...at }, { id: "B_c", label: "B c", ...at }]
  const before = ["component A [0.5, 0.25]", "component B c [0.5, 0.25]"]
  const cases: ReadonlyArray<readonly [line: string, more: Omit<Link, "from" | "to">, written?: string]> = [
    ["A -> B c", {}],
    ["A --> B c", {}, "A -> B c"],
    ["A -.-> B c", { dashed: true }],
    ["A +> B c", { flow: "forward" }],
    ["A +< B c", { flow: "backward" }],
    ["A +<> B c", { flow: "bidirectional" }],
    ["A +'heat'> B c", { flow: "forward", label: "heat" }, "A +> B c ; heat"],
    ["A +> -.-> B c", { flow: "forward", dashed: true }],
    ["A -> B c ; needs it", { label: "needs it" }],
    ["A -> B_c", {}, "A -> B c"],
    ["\"A\" -> \"B c\"", {}, "A -> B c"]
  ]
  for (const [line, more, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Wardley = { nodes, links: [{ from: "A", to: "B_c", ...more }] }
      expect(read(`wardley-beta\n${Array.join([...before, line], "\n")}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["wardley-beta", ...before, written], []])
    })
  }

  it("may come before its components, and to no component is left out, and said", () => {
    const early = read(`wardley-beta\nA -> B c\n${Array.join(before, "\n")}`)
    expect([early.model?.links, early.problems]).toEqual([[{ from: "A", to: "B_c" }], []])
    const lost = read(`wardley-beta\n${Array.join(before, "\n")}\nA -> Z\nY -> A\nA -> B c`)
    expect(lost.model?.links).toEqual([{ from: "A", to: "B_c" }])
    expect(Array.map(lost.problems, (p) => [p.code, p.message])).toEqual([
      ["omitted", "the link A -> Z names no node"],
      ["omitted", "the link Y -> A names no node"]
    ])
  })
})

describe("what goes over a map in Mermaid's wardley-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, more: Partial<Wardley>, written?: string]> = [
    ["note \"mind this\" [0.5, 0.25]", { notes: [{ text: "mind this", ...at }] }],
    ["note [0.5, 0.25] \"mind this\"", { notes: [{ text: "mind this", ...at }] }, "note \"mind this\" [0.5, 0.25]"],
    ["annotation 2,[0.5, 0.25] \"why\"", { annotations: [{ number: 2, text: "why", ...at }] }],
    ["annotations [0.5, 0.25]", { annotationsAt: at }],
    ["accelerator Law [0.5, 0.25]", { forces: [{ name: "Law", ...at }] }],
    ["deaccelerator Law [0.5, 0.25]", { forces: [{ name: "Law", slows: true, ...at }] }],
    ["size [1100, 800]", { size: { width: 1100, height: 800 } }],
    ["evolution Genesis -> Custom Built", { stages: [{ name: "Genesis" }, { name: "Custom Built" }] }],
    ["evolution Genesis@0.25 -> Product@0.7 / Rental -> Commodity@1.0", {
      stages: [{ name: "Genesis", boundary: 0.25 }, { name: "Product / Rental", boundary: 0.7 }, {
        name: "Commodity",
        boundary: 1
      }]
    }]
  ]
  for (const [line, more, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Wardley = { nodes: [], links: [], ...more }
      expect(read(`wardley-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["wardley-beta", written], []])
    })
  }

  it("a size past what a map may have is held to it, and that is said", () => {
    const { model, problems } = read("wardley-beta\nsize [100, 20000]")
    expect(model?.size).toEqual({ width: 200, height: 10000 })
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["lossy", "/size"]])
  })

  it("a second line of stages stands in place of the first", () => {
    expect(read("wardley-beta\nevolution A -> B\nevolution C").model?.stages).toEqual([{ name: "C" }])
  })

  it("where a component is heading is a line after it, by its name; of no component it is said", () => {
    const { model, problems } = read("wardley-beta\nevolve Tea 0.9\ncomponent Tea [0.5, 0.25]\nevolve Pot 0.9")
    expect(model?.nodes).toEqual([{ id: "Tea", ...at, evolve: 90 }])
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([["omitted", "evolve Pot names no node"]])
    expect(model && lines(write(model).text)).toEqual(["wardley-beta", "component Tea [0.5, 0.25]", "evolve Tea 0.9"])
  })
})

describe("a Wardley map's alt text", () => {
  it("says where each component is and where it is heading, and what anchors them", () => {
    const nodes: ReadonlyArray<Node> = [
      { id: "Public", kind: "anchor", visibility: 95, evolution: 60 },
      { id: "Tea", visibility: 79.4, evolution: 61.5, evolve: 80 },
      { id: "Pot", label: "A pot", kind: "component", visibility: 40, evolution: 10 }
    ]
    expect(Diagram.describe(Wardley, { title: "Tea shop", nodes, links: [{ from: "Public", to: "Tea" }] })).toBe(
      "Tea shop: a Wardley map of 2 components and 1 link, anchored by Public.\n" +
        "- Tea (visibility 79, evolution 62, heading to 80)\n- A pot (visibility 40, evolution 10)"
    )
  })
})
