/**
 * A requirement diagram's statements: what each Mermaid line leaves in the model (requirements, elements and what they
 * do to each other) and how each is written back; and the rows a card is drawn with.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { RequirementDiagram } from "@effect-diagram/types/types/requirement"
import { mermaid } from "@effect-diagram/types/types/requirement/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(RequirementDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Kind = NonNullable<RequirementDiagram["requirements"][number]["kind"]>
const TYPES = ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"] as const

describe("a requirement in Mermaid's requirementDiagram", () => {
  const kinds: ReadonlyArray<readonly [word: string, kind: Kind | undefined, drawn: string]> = [
    ["requirement", undefined, "Requirement"],
    ["functionalRequirement", "functional", "Functional Requirement"],
    ["interfaceRequirement", "interface", "Interface Requirement"],
    ["performanceRequirement", "performance", "Performance Requirement"],
    ["physicalRequirement", "physical", "Physical Requirement"],
    ["designConstraint", "design-constraint", "Design Constraint"]
  ]
  for (const [word, kind] of kinds) {
    it(`by the word ${word} is ${kind ?? "a plain one"}, and is written so`, () => {
      const model: RequirementDiagram = { requirements: [{ id: "a", ...(kind && { kind }) }], relations: [] }
      const text = ["requirementDiagram", `${word} a {`, "}"]
      expect(read(Array.join(text, "\n"))).toEqual({ model, problems: [] })
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([text, []])
    })
  }

  it("has the fields its lines say, words in quotes or not, and a name past an id's letters as its label", () => {
    expect(read(
      "requirementDiagram\nrequirement \"The limit\" {\nid: 1.2\ntext: \"Under 1 MB, always\"\nrisk: HIGH\nverifymethod: Test\n}\n" +
        "element shop {\ntype: \"web app\"\ndocref: shop.md\n}"
    )).toEqual({
      model: {
        requirements: [{
          id: "The_limit",
          label: "The limit",
          number: "1.2",
          text: "Under 1 MB, always",
          risk: "high",
          verification: "test"
        }],
        elements: [{ id: "shop", type: "web app", reference: "shop.md" }],
        relations: []
      },
      problems: []
    })
  })

  it("says a risk and a way to verify that are none, where they stand", () => {
    for (const [line, what] of [["risk: huge", "a risk"], ["verifymethod: hope", "a way to verify"]] as const) {
      const { model, problems } = read(`requirementDiagram\nrequirement a {\n  ${line}\n}`)
      expect(model, line).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span?.line]), line).toEqual([["syntax", "error", 3]])
      expect(problems[0]?.message).toContain(what)
    }
  })
})

describe("a relation in Mermaid's requirementDiagram", () => {
  const cards = "requirement a {\n}\nelement b {\n}"
  for (const type of TYPES) {
    it(`${type} is read either way round, and written from its start`, () => {
      const model: RequirementDiagram = {
        requirements: [{ id: "a" }],
        elements: [{ id: "b" }],
        relations: [{ from: "b", to: "a", type }]
      }
      expect(read(`requirementDiagram\n${cards}\nb - ${type} -> a`)).toEqual({ model, problems: [] })
      expect(read(`requirementDiagram\n${cards}\na <- ${type} - b`)).toEqual({ model, problems: [] })
      const got = write(model)
      expect([lines(got.text).at(-1), got.problems]).toEqual([`b - ${type} -> a`, []])
    })
  }

  it("may be between names in quotes", () => {
    const { model } = read(
      "requirementDiagram\nrequirement \"The limit\" {\n}\nelement b {\n}\nb - traces -> \"The limit\""
    )
    expect(model?.relations).toEqual([{ from: "b", to: "The_limit", type: "traces" }])
  })
})

it("a class after three colons is of the requirement or of the element it names", () => {
  const { model } = read(
    "requirementDiagram\nrequirement a:::hot {\n}\nelement b {\n}\nrequirement c {\n}\nb:::cold\nc:::warm"
  )
  expect([model?.requirements, model?.elements]).toEqual([
    [{ id: "a", class: "hot" }, { id: "c", class: "warm" }],
    [{ id: "b", class: "cold" }]
  ])
})

it("a requirement diagram is written a field a line, a name of the grammar's own in quotes", () => {
  const model: RequirementDiagram = {
    layout: { direction: "LR" },
    requirements: [{ id: "test", number: "1.2", text: "Under 1 MB", risk: "low", verification: "analysis" }],
    elements: [{ id: "shop", type: "web app", reference: "shop.md" }],
    relations: []
  }
  const { problems, text } = write(model)
  expect(problems).toEqual([])
  expect(lines(text)).toEqual([
    "requirementDiagram",
    "direction LR",
    "requirement \"test\" {",
    "id: \"1.2\"",
    "text: \"Under 1 MB\"",
    "risk: low",
    "verifymethod: analysis",
    "}",
    "element shop {",
    "type: \"web app\"",
    "docref: \"shop.md\"",
    "}"
  ])
  expect(read(text).model).toEqual(model)
})

layer(Testing.TestTextMetrics.layer())("a requirement diagram's drawing", (it) => {
  /** The words of a part, a row each from the top down, the cells of a row from the left. */
  const rows = (model: RequirementDiagram, part: string) =>
    Effect.map(td.drawing().succeedEffect(model, { width: 1440 }), ({ scene }) => {
      const own = Array.filter(Array.filter(scene.marks, isText), (m) => m.part === part)
      const ys = Array.dedupe(Array.sort(Array.map(own, (m) => m.y), Order.Number))
      return Array.map(
        ys,
        (y) => {
          const row = Array.filter(own, (m) => m.y === y)
          const across = Array.sortWith(row, (m) => m.x, Order.Number)
          return Array.flatMap(across, (m) => m.lines)
        }
      )
    })

  it.effect("has a requirement's kind over its name, then a row for each field it has", () =>
    Effect.gen(function*() {
      const model: RequirementDiagram = {
        requirements: [
          {
            id: "a",
            label: "Limit",
            kind: "physical",
            number: "1.2",
            text: "Small",
            risk: "high",
            verification: "test"
          },
          { id: "b", text: "", risk: "low" }
        ],
        elements: [{ id: "c", type: "app", reference: "c.md" }, { id: "d" }],
        relations: []
      }
      expect(yield* rows(model, "requirements/a")).toEqual([
        // Its kind is too long for one line.
        ["«Physical", "Requirement»", "Limit"],
        ["ID", "1.2"],
        ["Text", "Small"],
        ["Risk", "High"],
        ["Verification", "Test"]
      ])
      expect(yield* rows(model, "requirements/b")).toEqual([["«Requirement»", "b"], ["Risk", "Low"]])
      expect(yield* rows(model, "elements/c")).toEqual([["«Element»", "c"], ["Type", "app"], ["Doc Ref", "c.md"]])
      expect(yield* rows(model, "elements/d")).toEqual([["«Element»", "d"]])
    }))

  it.effect("has a relation's type on its line, whole where one contains the other and dotted elsewhere", () =>
    Effect.gen(function*() {
      const { scene } = yield* td.drawing().succeedEffect({
        requirements: [{ id: "a" }, { id: "b" }, { id: "c" }],
        relations: [{ from: "a", to: "b", type: "contains" }, { from: "b", to: "c", type: "refines" }]
      }, { width: 1440 })
      const texts = Array.filter(scene.marks, isText)
      const of = (part: string) => ({
        words: Array.flatMap(texts, (m) => (m.part === part ? m.lines : [])),
        dotted: Array.map(
          Array.filter(Array.filter(scene.marks, isPath), (m) => m.id === part),
          (m) => (m.paint?.dash?.length ?? 0) > 0
        )
      })
      expect(of("relations/a->b")).toEqual({ words: ["«contains»"], dotted: [false] })
      expect(of("relations/b->c")).toEqual({ words: ["«refines»"], dotted: [true] })
    }))
})

it("a requirement diagram read aloud counts its requirements, elements and relations, and names the requirements", () => {
  expect(Diagram.describe(RequirementDiagram, {
    requirements: [{ id: "a", label: "Limit" }, { id: "b" }],
    elements: [{ id: "c" }],
    relations: [{ from: "c", to: "a", type: "satisfies" }]
  })).toBe("A requirement diagram of 2 requirements, 1 element and 1 relation: Limit; b.")
})
