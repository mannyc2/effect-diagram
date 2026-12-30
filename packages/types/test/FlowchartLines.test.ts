/**
 * A flowchart's statements: what each Mermaid line leaves in the model (nodes, lines, subgraphs, clicks and styles),
 * what is said of one it cannot keep, and how each is written back.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Flowchart } from "@effect-diagram/types/types/flowchart"
import { mermaid } from "@effect-diagram/types/types/flowchart/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Flowchart, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Edge = Flowchart["edges"][number]
const ab = [{ id: "a" }, { id: "b" }]
/** A model of nodes a and b and one line between them. */
const joined = (more: Omit<Edge, "from" | "to"> = {}): Flowchart => ({
  nodes: ab,
  edges: [{ from: "a", to: "b", ...more }]
})
const said = (text: string) => Array.map(read(text).problems, (p) => [p.code, p.severity, p.message])

describe("a line in Mermaid's flowchart", () => {
  const cases: ReadonlyArray<readonly [line: string, edge: Omit<Edge, "from" | "to">]> = [
    ["a --> b", {}],
    ["a --- b", { head: "none" }],
    ["a --o b", { head: "circle" }],
    ["a --x b", { head: "cross" }],
    ["a <--> b", { tail: "arrow" }],
    ["a o--o b", { tail: "circle", head: "circle" }],
    ["a x--x b", { tail: "cross", head: "cross" }],
    ["a ---> b", { length: 2 }],
    ["a ----> b", { length: 3 }],
    ["a ---- b", { head: "none", length: 2 }],
    ["a ==> b", { line: "thick" }],
    ["a === b", { line: "thick", head: "none" }],
    ["a ====> b", { line: "thick", length: 3 }],
    ["a <==> b", { line: "thick", tail: "arrow" }],
    ["a -.-> b", { line: "dotted" }],
    ["a -.- b", { line: "dotted", head: "none" }],
    ["a -...-> b", { line: "dotted", length: 3 }],
    ["a <-.-> b", { line: "dotted", tail: "arrow" }],
    ["a ~~~ b", { line: "invisible", head: "none" }],
    ["a ~~~~~ b", { line: "invisible", head: "none", length: 3 }],
    ["a -->|\"yes\"| b", { label: "yes" }],
    ["a -.->|\"a | b\"| b", { line: "dotted", label: "a | b" }],
    ["a e1@--> b", { id: "e1" }],
    ["a e1@<==x b", { id: "e1", line: "thick", tail: "arrow", head: "cross" }]
  ]
  for (const [line, edge] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      expect(read(`flowchart\n${line}`)).toEqual({ model: joined(edge), problems: [] })
      const { problems, text } = write(joined(edge))
      expect([lines(text).at(-1), problems]).toEqual([line, []])
    })
  }

  const labels: ReadonlyArray<readonly [line: string, edge: Omit<Edge, "from" | "to">]> = [
    ["a -- yes --> b", { label: "yes" }],
    ["a -- yes or no ---> b", { label: "yes or no", length: 2 }],
    ["a -- yes --- b", { label: "yes", head: "none" }],
    ["a == yes ==> b", { label: "yes", line: "thick" }],
    ["a -. yes .-> b", { label: "yes", line: "dotted" }],
    ["a -. yes ..-> b", { label: "yes", line: "dotted", length: 2 }],
    ["a -->|yes<br>no| b", { label: "yes\nno" }],
    ["a --> |yes| b", { label: "yes" }]
  ]
  for (const [line, edge] of labels) {
    it(`${line} is read with its words`, () => {
      expect(read(`flowchart\n${line}`)).toEqual({ model: joined(edge), problems: [] })
    })
  }

  it("joins each of the nodes before it to each after it, and a chain's one after another", () => {
    const pairs = (text: string) => Array.map(read(`flowchart\n${text}`).model?.edges ?? [], (e) => `${e.from}${e.to}`)
    expect(pairs("a & b --> c & d")).toEqual(["ac", "ad", "bc", "bd"])
    expect(pairs("a --> b --> c & d --> e")).toEqual(["ab", "bc", "bd", "ce", "de"])
  })
})

describe("a node in Mermaid's flowchart", () => {
  const brackets: ReadonlyArray<readonly [open: string, close: string, shape: Flowchart["nodes"][number]["shape"]]> = [
    ["[", "]", undefined],
    ["(", ")", "round"],
    ["([", "])", "stadium"],
    ["[[", "]]", "subroutine"],
    ["[(", ")]", "cylinder"],
    ["((", "))", "circle"],
    ["(((", ")))", "dbl-circ"],
    [">", "]", "odd"],
    ["{", "}", "diamond"],
    ["{{", "}}", "hexagon"],
    ["[/", "/]", "parallelogram"],
    ["[\\", "\\]", "lean-l"],
    ["[/", "\\]", "trap-b"],
    ["[\\", "/]", "trap-t"]
  ]
  for (const [open, close, shape] of brackets) {
    it(`in ${open} ${close} is ${shape ?? "a box"}, with its words plain or quoted`, () => {
      const model: Flowchart = { nodes: [{ id: "a", label: "One two", ...(shape && { shape }) }], edges: [] }
      expect(read(`flowchart\na${open}One two${close}`)).toEqual({ model, problems: [] })
      expect(read(`flowchart\na${open}"One two"${close}`)).toEqual({ model, problems: [] })
      expect(lines(write(model).text)).toEqual(["flowchart", `a${open}"One two"${close}`])
    })
  }

  it("takes its shape and its words from its properties, and says each it does not keep", () => {
    expect(read("flowchart\na@{ shape: diam, label: \"Is it, so?\", icon: \"x\" }")).toEqual({
      model: { nodes: [{ id: "a", shape: "diamond", label: "Is it, so?" }], edges: [] },
      problems: [expect.objectContaining({ code: "lossy", message: "node a's icon is not kept" })]
    })
    expect(read("flowchart\na[One]@{ shape: rounded }").model?.nodes).toEqual([{
      id: "a",
      label: "One",
      shape: "round"
    }])
    expect(read("flowchart\na(One)@{ shape: rect }").model?.nodes).toEqual([{ id: "a", label: "One" }])
  })

  it("with no brackets of its shape is written with its properties", () => {
    const written = (node: Flowchart["nodes"][number]) => lines(write({ nodes: [node], edges: [] }).text)[1]
    expect(written({ id: "a", shape: "tri" })).toBe("a@{ shape: tri }")
    expect(written({ id: "a", shape: "tri", label: "x" })).toBe("a@{ shape: tri, label: \"x\" }")
    expect(written({ id: "a", shape: "diamond" })).toBe("a@{ shape: diam }")
    expect(written({ id: "a" })).toBe("a")
  })

  const names: ReadonlyArray<readonly [id: string, reads: boolean]> = [
    ["ending", true],
    ["a-b", true],
    ["a.b_1", true],
    ["end", false],
    ["graph", false],
    ["a--b", false]
  ]
  for (const [id, reads] of names) {
    it(`${reads ? "can" : "cannot"} be written by the name ${id}`, () => {
      const { problems } = write({ nodes: [{ id }], edges: [] })
      expect(Array.some(problems, (p) => p.severity === "error")).toBe(!reads)
    })
  }
})

describe("a flowchart's header", () => {
  const cases: ReadonlyArray<readonly [header: string, direction: string | undefined]> = [
    ["flowchart", undefined],
    ["flowchart LR", "LR"],
    ["graph TD", "TB"],
    ["graph RL;", "RL"]
  ]
  for (const [header, direction] of cases) {
    it(`${header} runs ${direction ?? "as its room allows"}`, () => {
      const { model, problems } = read(`${header}\na --> b`)
      expect([model, problems]).toEqual([
        direction === undefined ? joined() : { ...joined(), layout: { direction } },
        []
      ])
    })
  }

  it("holds a statement after a semicolon, whose place is told by its own column", () => {
    expect(read("graph LR; a --> b").model).toEqual({ ...joined(), layout: { direction: "LR" } })
    expect(Array.map(read("graph LR; a --> b ???").problems, (p) => [p.code, p.span?.line, p.span?.column])).toEqual([
      ["syntax", 1, 11]
    ])
  })

  it("of the elk renderer is drawn with the layered engine, and says so", () => {
    expect(said("flowchart-elk LR\na --> b")).toEqual([
      ["lossy", "info", "flowchart-elk is drawn with the layered engine"]
    ])
  })
})

describe("a subgraph", () => {
  const cases: ReadonlyArray<readonly [line: string, group: NonNullable<Flowchart["groups"]>[number]]> = [
    ["subgraph one", { id: "one" }],
    ["subgraph one [The first]", { id: "one", label: "The first" }],
    ["subgraph one[\"The [first]\"]", { id: "one", label: "The [first]" }],
    ["subgraph \"The first\"", { id: "The-first", label: "The first" }],
    ["subgraph The first", { id: "The-first", label: "The first" }],
    ["subgraph \"**The** first\"", { id: "The-first", label: "**The** first" }]
  ]
  for (const [line, group] of cases) {
    it(`${line} is ${group.id}${group.label === undefined ? "" : ` by the name ${group.label}`}`, () => {
      expect(read(`flowchart\n${line}\na\nend\nb`)).toEqual({
        model: { nodes: [{ id: "a", group: group.id }, { id: "b" }], edges: [], groups: [group] },
        problems: []
      })
    })
  }

  it("holds another, and its direction is a rule of the layout", () => {
    const { model } = read("flowchart TB\nsubgraph one\ndirection LR\na\nsubgraph two\nb\nend\nend\na --> two")
    expect(model).toEqual({
      nodes: [{ id: "a", group: "one" }, { id: "b", group: "two" }],
      edges: [{ from: "a", to: "two" }],
      groups: [{ id: "one" }, { id: "two", parent: "one" }],
      layout: { direction: "TB", rules: [{ _tag: "Group", group: "one", direction: "LR" }] }
    })
  })

  it("is written with what it holds between it and its end, and reads back the same", () => {
    const model: Flowchart = {
      nodes: [{ id: "a", group: "one" }, { id: "b" }],
      edges: [{ from: "a", to: "b" }],
      groups: [{ id: "one", label: "The \"first\"" }]
    }
    const { problems, text } = write(model)
    expect(problems).toEqual([])
    expect(lines(text)).toContain("subgraph one [\"The #quot;first#quot;\"]")
    expect(read(text).model).toEqual(model)
  })
})

describe("a click on a node", () => {
  const links: ReadonlyArray<readonly [line: string, link: string, says?: readonly [code: string, message: string]]> = [
    ["click a \"https://x.org/?q=1\"", "https://x.org/?q=1"],
    ["click a href \"mailto:me@x.org\"", "mailto:me@x.org"],
    ["click a href \"/there\"", "/there"],
    ["click a \"TEL:123\"", "TEL:123"],
    ["click a \"javascript:run()\"", "javascript:run()", ["unsupported", "a drawing does not open javascript:run()"]],
    ["click a \"https://x.org\" \"A tip\" _blank", "https://x.org", [
      "lossy",
      "the click's \"A tip\" _blank (tooltip or target) is not kept"
    ]]
  ]
  for (const [line, link, says] of links) {
    it(`${line} is its link${says === undefined ? "" : `, and is said: ${says[1]}`}`, () => {
      const { model, problems } = read(`flowchart\na --> b\n${line}`)
      expect(model).toEqual({ ...joined(), nodes: [{ id: "a", link }, { id: "b" }] })
      expect(Array.map(problems, (p) => [p.code, p.message])).toEqual(says === undefined ? [] : [says])
    })
  }

  it("may name several, is lost where it calls a function, and is wrong where it names none", () => {
    expect(read("flowchart\na --> b\nclick a,b \"/x\"").model?.nodes).toEqual([{ id: "a", link: "/x" }, {
      id: "b",
      link: "/x"
    }])
    expect(said("flowchart\na\nclick a call run()")).toEqual([
      ["lossy", "info", "the click on a calls a function, which is not kept"]
    ])
    expect(said("flowchart\na\nclick z \"/x\"")).toEqual([
      ["syntax", "error", expect.stringContaining("click names no node z")]
    ])
  })

  it("is written once for each node with a link", () => {
    const { problems, text } = write({
      nodes: [{ id: "a", link: "/x" }, { id: "b" }, { id: "c", link: "/y" }],
      edges: []
    })
    expect(problems).toEqual([])
    expect(Array.filter(lines(text), (l) => String.startsWith("click")(l))).toEqual([
      "click a href \"/x\"",
      "click c href \"/y\""
    ])
  })
})

describe("a flowchart's linkStyle", () => {
  const three = "flowchart\na --> b\na --> b\nb --> a\n"
  const rules = (text: string) => read(three + text).model?.look?.rules
  const red = { stroke: "red" }

  it("names a line by its place, several, or every one", () => {
    expect(rules("linkStyle 1 stroke:red")).toEqual([{ when: { ids: ["edges/a->b#2"] }, set: red }])
    expect(rules("linkStyle 0,2 stroke:red")).toEqual([
      { when: { ids: ["edges/a->b"] }, set: red },
      { when: { ids: ["edges/b->a"] }, set: red }
    ])
    expect(rules("linkStyle default stroke:red")).toEqual([{ when: { collection: "edges" }, set: red }])
  })

  it("is wrong where it names no line, and an own curve is lost", () => {
    expect(said(`${three}linkStyle 3 stroke:red`)).toEqual([
      ["syntax", "error", expect.stringContaining("linkStyle 3 names no line")]
    ])
    expect(said(`${three}linkStyle 0 interpolate basis stroke:red`)).toEqual([
      ["lossy", "info", "the curve basis of line 0 is not kept"]
    ])
  })

  it("is written by the place of the line it is of, and no other rule is", () => {
    const text = (when: { readonly ids?: ReadonlyArray<string>; readonly collection?: string }) => {
      const model: Flowchart = {
        nodes: ab,
        edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }],
        look: { rules: [{ when, set: red }] }
      }
      const got = write(model)
      expect(got.problems).toEqual([])
      expect(read(got.text).model).toEqual(model)
      return Array.filter(lines(got.text), (l) => String.startsWith("linkStyle")(l))
    }
    expect(text({ ids: ["edges/b->a"] })).toEqual(["linkStyle 1 stroke:red"])
    expect(text({ ids: ["edges/a->b"] })).toEqual(["linkStyle 0 stroke:red"])
    expect(text({ collection: "edges" })).toEqual(["linkStyle default stroke:red"])
    expect(text({ ids: ["edges/a->b", "edges/b->a"] })).toEqual([])
    expect(text({ ids: ["nodes/a"] })).toEqual([])
  })
})

describe("a flowchart's curve", () => {
  const curves: ReadonlyArray<readonly [curve: string, routes: "straight" | "orthogonal" | "curved", kept: boolean]> = [
    ["linear", "straight", true],
    ["step", "orthogonal", true],
    ["stepBefore", "orthogonal", true],
    ["basis", "curved", false],
    ["natural", "curved", false]
  ]
  for (const [curve, routes, kept] of curves) {
    it(`${curve} is lines drawn ${routes}, by the config or by linkStyle`, () => {
      const model = { ...joined(), layout: { routes } }
      const config = read(`---\nconfig:\n  flowchart:\n    curve: ${curve}\n---\nflowchart\na --> b`)
      expect(config.model).toEqual(model)
      expect(Array.map(config.problems, (p) => [p.code, p.message])).toEqual(
        kept ? [] : [["lossy", `the curve ${curve} is drawn curved`]]
      )
      expect(read(`flowchart\na --> b\nlinkStyle default interpolate ${curve}`)).toEqual({ model, problems: [] })
    })
  }

  it("is written as config by the way the lines are drawn", () => {
    const curve = (routes?: "straight" | "orthogonal" | "curved") =>
      Array.filter(
        lines(write({ ...joined(), ...(routes && { layout: { routes } }) }).text),
        (l) => String.startsWith("curve")(l)
      )
    expect([curve("straight"), curve("orthogonal"), curve("curved"), curve()]).toEqual([
      ["curve: linear"],
      ["curve: step"],
      ["curve: basis"],
      []
    ])
  })
})

it("a flowchart says which property of a line or a subgraph it does not keep", () => {
  expect(said("flowchart\nsubgraph one\na e1@--> b\nend\ne1@{ animate: true, curve: basis }\none@{ view: collapsed }"))
    .toEqual([
      ["lossy", "info", "line e1's animate is not kept"],
      ["lossy", "info", "line e1's curve is not kept"],
      ["lossy", "info", "group one's view is not kept"]
    ])
})

it("a flowchart read aloud counts its steps, its lines and its groups, and names the steps", () => {
  expect(Diagram.describe(Flowchart, {
    title: "Tea",
    nodes: [{ id: "a", label: "Boil", group: "g" }, { id: "b" }],
    edges: [{ from: "a", to: "b" }],
    groups: [{ id: "g" }]
  })).toBe("Tea: a flowchart of 2 steps and 1 line in 1 group: Boil; b.")
})
