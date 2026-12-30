/**
 * A C4 diagram's calls: what each Mermaid call and its arguments leave in the model, what is said of an argument that is
 * not kept, and how each is written back; and the words a card and a relation are drawn with.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { C4Diagram } from "@effect-diagram/types/types/c4"
import { mermaid } from "@effect-diagram/types/types/c4/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(C4Diagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Element = C4Diagram["elements"][number]
type Boundary = NonNullable<C4Diagram["boundaries"]>[number]
type Relation = C4Diagram["relations"][number]
/** A call as it is written: nothing in quotes is a space there, which Mermaid needs. */
const asWritten = (call: string) => String.replace(call, /""/g, "\" \"")
const said = (text: string) => Array.map(read(`C4Context\n${text}`).problems, (p) => [p.code, p.severity, p.message])

describe("an element's call in Mermaid's C4", () => {
  const cases: ReadonlyArray<readonly [call: string, element: Omit<Element, "id">]> = [
    ["Person(a, \"A\")", { kind: "person", label: "A" }],
    ["Person_Ext(a, \"A\", \"Pays\")", { kind: "person", external: true, label: "A", description: "Pays" }],
    ["System(a, \"A\")", { kind: "system", label: "A" }],
    ["SystemDb(a, \"A\", \"Keeps\")", { kind: "system", variant: "database", label: "A", description: "Keeps" }],
    ["SystemQueue_Ext(a, \"A\")", { kind: "system", variant: "queue", external: true, label: "A" }],
    ["Container(a, \"A\", \"Java\", \"Serves\")", {
      kind: "container",
      label: "A",
      technology: "Java",
      description: "Serves"
    }],
    ["ContainerDb_Ext(a, \"A\", \"SQL\")", {
      kind: "container",
      variant: "database",
      external: true,
      label: "A",
      technology: "SQL"
    }],
    ["ContainerQueue(a, \"A\")", { kind: "container", variant: "queue", label: "A" }],
    ["Component(a, \"A\", \"\", \"Checks\")", { kind: "component", label: "A", description: "Checks" }],
    ["ComponentDb(a, \"A\")", { kind: "component", variant: "database", label: "A" }],
    ["Component_Ext(a, \"A\")", { kind: "component", external: true, label: "A" }],
    ["Person(a, \"A\", $tags=\"v1\", $link=\"/a\")", { kind: "person", label: "A", tags: "v1", link: "/a" }],
    ["Person(a, \"A\", $techn=\"Java\")", { kind: "person", label: "A", technology: "Java" }],
    ["Container(a, \"A\", \"Java\", $tags=\"v1, v2\")", {
      kind: "container",
      label: "A",
      technology: "Java",
      tags: "v1, v2"
    }],
    ["Person(a, \"\")", { kind: "person" }]
  ]
  for (const [call, element] of cases) {
    it(`${call} is read as it says, and written the same`, () => {
      const model: C4Diagram = { elements: [{ id: "a", ...element }], relations: [] }
      expect(read(`C4Context\n${call}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), Array.filter(problems, (p) => p.code !== "lossy")]).toEqual([
        ["C4Context", asWritten(call)],
        []
      ])
    })
  }

  it("takes an argument by its name for the one at a place", () => {
    const element = (call: string) => read(`C4Context\n${call}`).model?.elements[0]
    expect(element("Container(a, $label=\"A\", $techn=\"Java\", $descr=\"Serves\")")).toEqual({
      id: "a",
      kind: "container",
      label: "A",
      technology: "Java",
      description: "Serves"
    })
    expect(element("Person(a, \"A\", \"Pays\", \"\", \"v1\", \"/a\")")).toEqual({
      id: "a",
      kind: "person",
      label: "A",
      description: "Pays",
      tags: "v1",
      link: "/a"
    })
  })

  it("says each argument that no field keeps", () => {
    expect(said("Person(a, \"A\", $sprite=\"face\", $size=\"3\")")).toEqual([
      ["lossy", "info", "the sprite \"face\" is not kept"],
      ["lossy", "info", "the size \"3\" is not kept"]
    ])
    expect(said("Person(a, \"A\", \"\", \"face\", \"\", \"\", \"more\")")).toEqual([
      ["lossy", "info", "the sprite \"face\" is not kept"],
      ["lossy", "info", "the extra argument \"more\" is not kept"]
    ])
  })
})

describe("a boundary's call in Mermaid's C4", () => {
  const cases: ReadonlyArray<readonly [call: string, boundary: Omit<Boundary, "id">]> = [
    ["Boundary(b, \"B\")", { label: "B" }],
    ["Boundary(b, \"B\", \"team\")", { label: "B", technology: "team" }],
    ["Enterprise_Boundary(b, \"B\")", { kind: "enterprise", label: "B" }],
    ["System_Boundary(b, \"B\", \"v1\")", { kind: "system", label: "B", tags: "v1" }],
    ["Container_Boundary(b, \"B\")", { kind: "container", label: "B" }],
    ["Deployment_Node(b, \"B\", \"Linux\", \"Runs it\")", {
      kind: "node",
      label: "B",
      technology: "Linux",
      description: "Runs it"
    }],
    ["Node_L(b, \"B\")", { kind: "node-left", label: "B" }],
    ["Node_R(b, \"B\", \"Linux\")", { kind: "node-right", label: "B", technology: "Linux" }]
  ]
  for (const [call, boundary] of cases) {
    it(`${call} is read as it says, and written the same round what it holds`, () => {
      const model: C4Diagram = {
        elements: [{ id: "a", kind: "person", label: "A", boundary: "b" }],
        boundaries: [{ id: "b", ...boundary }],
        relations: []
      }
      const text = ["C4Context", `${call} {`, "Person(a, \"A\")", "}"]
      expect(read(Array.join(text, "\n"))).toEqual({ model, problems: [] })
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([text, []])
    })
  }

  it("holds what stands between its braces, one on its own line too, and other boundaries", () => {
    const { model } = read(
      "C4Context\nBoundary(b, \"B\")\n{\nPerson(a, \"A\")\nNode(n, \"N\") {\nPerson(c, \"C\")\n}\n}\nPerson(d, \"D\")"
    )
    expect(Array.map(model?.elements ?? [], (e) => [e.id, e.boundary])).toEqual([["a", "b"], ["c", "n"], [
      "d",
      undefined
    ]])
    expect(model?.boundaries).toEqual([{ id: "b", label: "B" }, { id: "n", label: "N", kind: "node", boundary: "b" }])
  })
})

describe("a relation's call in Mermaid's C4", () => {
  const people = "Person(a, \"A\")\nPerson(b, \"B\")"
  const cases: ReadonlyArray<readonly [call: string, relation: Omit<Relation, "from" | "to">]> = [
    ["Rel(a, b, \"Pays\")", { label: "Pays" }],
    ["BiRel(a, b, \"Pays\", \"HTTPS\")", { way: "both", label: "Pays", technology: "HTTPS" }],
    ["Rel_U(a, b, \"Pays\", \"HTTPS\", \"Monthly\")", {
      way: "up",
      label: "Pays",
      technology: "HTTPS",
      description: "Monthly"
    }],
    ["Rel_D(a, b, \"Pays\", \"\", \"Monthly\")", { way: "down", label: "Pays", description: "Monthly" }],
    ["Rel_L(a, b, \"Pays\")", { way: "left", label: "Pays" }],
    ["Rel_R(a, b, \"Pays\")", { way: "right", label: "Pays" }],
    ["Rel_Back(a, b, \"Pays\")", { way: "back", label: "Pays" }]
  ]
  for (const [call, relation] of cases) {
    it(`${call} is read as it says, and written the same`, () => {
      const model: C4Diagram = {
        elements: [{ id: "a", kind: "person", label: "A" }, { id: "b", kind: "person", label: "B" }],
        relations: [{ from: "a", to: "b", ...relation }]
      }
      expect(read(`C4Context\n${people}\n${call}`)).toEqual({ model, problems: [] })
      const got = write(model)
      expect([lines(got.text).at(-1), got.problems]).toEqual([asWritten(call), []])
    })
  }

  it("has its long names, and RelIndex its number first", () => {
    const relation = (call: string) => read(`C4Context\n${people}\n${call}`).model?.relations
    expect(relation("Rel_Up(a, b, \"x\")")).toEqual([{ from: "a", to: "b", way: "up", label: "x" }])
    expect(relation("Rel_Right(a, b, \"x\")")).toEqual([{ from: "a", to: "b", way: "right", label: "x" }])
    expect(relation("RelIndex(3, a, b, \"x\")")).toEqual([{ from: "a", to: "b", label: "x" }])
  })

  it("changes the one before it between the same ends, and not the one the other way", () => {
    expect(read(`C4Context\n${people}\nRel(a, b, "x", "T")\nRel(b, a, "y")\nBiRel(a, b, "z")`).model?.relations)
      .toEqual([
        { from: "a", to: "b", label: "z", technology: "T", way: "both" },
        { from: "b", to: "a", label: "y" }
      ])
  })

  it("is lost without words or without an end, and says so", () => {
    for (const call of ["Rel(a, b)", "Rel(a, , \"x\")"]) {
      const { model, problems } = read(`C4Context\n${people}\n${call}`)
      expect(model?.relations, call).toEqual([])
      expect(Array.map(problems, (p) => [p.code, p.message]), call).toEqual([
        ["lossy", "a Rel without its two ends and words is not kept"]
      ])
    }
  })
})

describe("the levels and the rows of Mermaid's C4", () => {
  // A context diagram is the one with no level in its model: it says `context` only where a caller gave it.
  const levels: ReadonlyArray<readonly [header: string, level: NonNullable<C4Diagram["level"]>]> = [
    ["C4Container", "container"],
    ["C4Component", "component"],
    ["C4Dynamic", "dynamic"],
    ["C4Deployment", "deployment"]
  ]
  for (const [header, level] of levels) {
    it(`${header} is the level ${level}`, () => {
      const model: C4Diagram = { level, title: "T", elements: [{ id: "a", kind: "person", label: "A" }], relations: [] }
      const text = [header, "title T", "Person(a, \"A\")"]
      expect(read(Array.join(text, "\n"))).toEqual({ model, problems: [] })
      expect(lines(write(model).text)).toEqual(text)
      expect(Diagram.describe(C4Diagram, model)).toBe(
        `T: a C4 ${level} diagram of 1 element, 0 boundaries and 0 relations: A.`
      )
    })
  }

  it("C4Context is the level a model leaves out, and one that says it is written so too", () => {
    const model: C4Diagram = { elements: [{ id: "a", kind: "person", label: "A" }], relations: [] }
    expect(read("C4Context\nPerson(a, \"A\")")).toEqual({ model, problems: [] })
    expect(lines(write({ ...model, level: "context" }).text)[0]).toBe("C4Context")
    expect(Diagram.describe(C4Diagram, model)).toMatch(/^A C4 context diagram of 1 element/)
  })

  const rows: ReadonlyArray<readonly [call: string, rows: Pick<C4Diagram, "elementsInRow" | "boundariesInRow">]> = [
    ["UpdateLayoutConfig($c4ShapeInRow=\"3\", $c4BoundaryInRow=\"1\")", { elementsInRow: 3, boundariesInRow: 1 }],
    ["UpdateLayoutConfig(\"3\", \"1\")", { elementsInRow: 3, boundariesInRow: 1 }],
    ["UpdateLayoutConfig(\"2\")", { elementsInRow: 2 }],
    ["UpdateLayoutConfig(\"0\", \"5000\")", { boundariesInRow: 1000 }],
    ["UpdateLayoutConfig(\"many\", \"2\")", { boundariesInRow: 2 }]
  ]
  for (const [call, held] of rows) {
    it(`${call} is how many a row holds, from 1 to 1000`, () => {
      expect(read(`C4Context\n${call}`).model).toEqual({ ...held, elements: [], relations: [] })
    })
  }

  it("the rows are written by their names, the first empty where only the second is known", () => {
    const row = (rows: Pick<C4Diagram, "elementsInRow" | "boundariesInRow">) => {
      const model: C4Diagram = { ...rows, elements: [], relations: [] }
      const { text } = write(model)
      expect(read(text).model).toEqual(model)
      return lines(text).slice(1)
    }
    expect(row({ elementsInRow: 3, boundariesInRow: 1 })).toEqual([
      "UpdateLayoutConfig($c4ShapeInRow=\"3\", $c4BoundaryInRow=\"1\")"
    ])
    expect(row({ elementsInRow: 3 })).toEqual(["UpdateLayoutConfig($c4ShapeInRow=\"3\")"])
    expect(row({ boundariesInRow: 1 })).toEqual(["UpdateLayoutConfig(\"\", $c4BoundaryInRow=\"1\")"])
    expect(row({})).toEqual([])
  })
})

describe("a style's call in Mermaid's C4", () => {
  const parts = "Person(a, \"A\")\nPerson(b, \"B\")\nBoundary(c, \"C\") {\nPerson(d, \"D\")\n}\nRel(a, b, \"x\")"
  const rules = (call: string) => read(`C4Context\n${parts}\n${call}`).model?.look?.rules
  const styles: ReadonlyArray<readonly [call: string, id: string, set: Record<string, string>]> = [
    ["UpdateElementStyle(a, $bgColor=\"red\", $fontColor=\"white\", $borderColor=\"blue\")", "elements/a", {
      fill: "red",
      color: "white",
      stroke: "blue"
    }],
    ["UpdateElementStyle(a, $borderColor=\"blue\")", "elements/a", { stroke: "blue" }],
    ["UpdateElementStyle(c, $bgColor=\"red\")", "boundaries/c", { fill: "red" }],
    ["UpdateRelStyle(a, b, $textColor=\"white\", $lineColor=\"blue\")", "relations/a->b", {
      color: "white",
      stroke: "blue"
    }]
  ]
  for (const [call, id, set] of styles) {
    it(`${call} is a rule of the look for ${id}, and is written the same`, () => {
      expect(rules(call)).toEqual([{ when: { ids: [id] }, set }])
      const { model } = read(`C4Context\n${parts}\n${call}`)
      if (model === undefined) return expect.fail("a model")
      const got = write(model)
      expect([lines(got.text).at(-1), got.problems]).toEqual([call, []])
    })
  }

  it("takes its colours by their places too", () => {
    expect(rules("UpdateElementStyle(a, \"red\", \"white\", \"blue\")")).toEqual([
      { when: { ids: ["elements/a"] }, set: { fill: "red", color: "white", stroke: "blue" } }
    ])
    expect(rules("UpdateRelStyle(a, b, \"white\", \"blue\")")).toEqual([
      { when: { ids: ["relations/a->b"] }, set: { color: "white", stroke: "blue" } }
    ])
  })

  it("gives an element its technology, and is no rule where it sets no colour", () => {
    const { model, problems } = read(`C4Context\n${parts}\nUpdateElementStyle(a, $techn="Java")`)
    expect([model?.elements[0], model?.look, problems]).toEqual([
      { id: "a", kind: "person", label: "A", technology: "Java" },
      undefined,
      []
    ])
  })

  it("says a part not yet named, and an argument it does not keep", () => {
    expect(said(`${parts}\nUpdateElementStyle(z, $bgColor="red")`)).toEqual([
      ["lossy", "info", expect.stringMatching(/z, not yet named, is not kept$/)]
    ])
    expect(said(`${parts}\nUpdateRelStyle(b, a, $lineColor="red")`)).toEqual([
      ["lossy", "info", "the style for relations/b->a, not yet named, is not kept"]
    ])
    expect(said(`${parts}\nUpdateRelStyle(a, b, $lineColor="red", $offsetX="5")`)).toEqual([
      ["lossy", "info", "UpdateRelStyle's offsetX \"5\" is not kept"]
    ])
  })

  it("is not written for a rule it cannot say, which is kept beside the text", () => {
    const { model } = read(`C4Context\n${parts}`)
    if (model === undefined) return expect.fail("a model")
    const kept = [
      { when: { ids: ["relations/a->b"] }, set: { fill: "red" } },
      { when: { ids: ["elements/a"] }, set: { fill: "red", strokeWidth: 3 } },
      { when: { ids: ["elements/a", "elements/b"] }, set: { fill: "red" } }
    ]
    const { problems, text } = write({ ...model, look: { rules: kept } })
    expect(problems).toEqual([])
    expect(Array.filter(lines(text), (l) => /^Update\w+Style/.test(l))).toEqual([])
    expect(read(text).model?.look?.rules).toEqual(kept)
  })
})

layer(Testing.TestTextMetrics.layer())("a C4 diagram's drawing", (it) => {
  const drawn = (model: C4Diagram) =>
    Effect.map(td.drawing().succeedEffect(model, { width: 1440 }), ({ scene }) => ({
      scene,
      words: (part: string) => {
        const own = Array.filter(Array.filter(scene.marks, isText), (m) => m.part === part)
        const down = Array.sortWith(own, (m) => m.y, Order.Number)
        return Array.flatMap(down, (m) => m.lines)
      },
      ends: (part: string) => {
        const own = Array.map(Array.filter(scene.marks, isPath), (m) => m.id)
        return [own.includes(`${part}#tail0`), own.includes(`${part}#head0`)]
      }
    }))

  it.effect("has an element's kind over its name, its technology in brackets and what it does", () =>
    Effect.gen(function*() {
      const { words } = yield* drawn({
        elements: [
          { id: "a", kind: "system", label: "Shop", technology: "Java", description: "Sells" },
          { id: "b", kind: "container", variant: "database", external: true, technology: "SQL" },
          { id: "c", kind: "person", external: true, label: "Bank" }
        ],
        boundaries: [{ id: "g", label: "Team", technology: "ours" }],
        relations: []
      })
      expect(words("elements/a")).toEqual(["«software system»", "Shop", "[Java]", "Sells"])
      // Its kind is too long for one line.
      expect(Array.join(words("elements/b"), " ")).toBe("«external container database» b [SQL]")
      expect(words("elements/c")).toEqual(["«external person»", "Bank"])
    }))

  it.effect("has a relation's words with its technology, and a head at the end it goes to", () =>
    Effect.gen(function*() {
      const { ends, words } = yield* drawn({
        elements: Array.map(["a", "b", "c", "d"], (id) => ({ id, kind: "person" as const })),
        relations: [
          { from: "a", to: "b", label: "Pays", technology: "HTTPS" },
          { from: "b", to: "c", technology: "HTTPS", way: "both" },
          { from: "c", to: "d", label: "Asks" }
        ]
      })
      expect([words("relations/a->b"), words("relations/b->c"), words("relations/c->d")]).toEqual([
        ["Pays [HTTPS]"],
        ["[HTTPS]"],
        ["Asks"]
      ])
      expect([ends("relations/a->b"), ends("relations/b->c")]).toEqual([[false, true], [true, true]])
    }))

  it.effect("runs a relation back from its end to its start", () =>
    Effect.gen(function*() {
      const start = (way?: "back") =>
        Effect.map(
          drawn({
            elements: [{ id: "a", kind: "person" }, { id: "b", kind: "person" }],
            relations: [{ from: "a", to: "b", ...(way && { way }) }]
          }),
          ({ scene }) => {
            const line = Array.filter(Array.filter(scene.marks, isPath), (m) => m.id === "relations/a->b")[0]
            const p = line?.outline.contours[0]?.points ?? []
            return (p[0] ?? NaN) < (p.at(-2) ?? NaN)
          }
        )
      // a stands at the left of b: a line on runs to the right, and one back to the left.
      expect([yield* start(), yield* start("back")]).toEqual([true, false])
    }))
})
