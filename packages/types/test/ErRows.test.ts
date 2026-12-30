/**
 * An entity-relationship diagram's statements: what each Mermaid line leaves in the model (entities, their attributes,
 * relationships and frames) and how each is written back; and the rows an entity is drawn with.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { ErDiagram } from "@effect-diagram/types/types/er"
import { mermaid } from "@effect-diagram/types/types/er/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(ErDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Relationship = ErDiagram["relationships"][number]
const ab = [{ id: "A" }, { id: "B" }]

describe("a relationship in Mermaid's erDiagram", () => {
  const cases: ReadonlyArray<readonly [marks: string, relationship: Omit<Relationship, "from" | "to" | "label">]> = [
    ["||--||", { fromCardinality: "only-one", toCardinality: "only-one" }],
    ["|o--o|", { fromCardinality: "zero-or-one", toCardinality: "zero-or-one" }],
    ["}o--o{", { fromCardinality: "zero-or-more", toCardinality: "zero-or-more" }],
    ["}|--|{", { fromCardinality: "one-or-more", toCardinality: "one-or-more" }],
    ["||--o{", { fromCardinality: "only-one", toCardinality: "zero-or-more" }],
    ["}|..o|", { fromCardinality: "one-or-more", toCardinality: "zero-or-one", identifying: false }]
  ]
  for (const [marks, relationship] of cases) {
    it(`${marks} is read as it says, and written the same`, () => {
      const model: ErDiagram = { entities: ab, relationships: [{ from: "A", to: "B", ...relationship, label: "has" }] }
      const line = `A ${marks} B : has`
      expect(read(`erDiagram\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["erDiagram", "A", "B", line], []])
    })
  }

  const words: ReadonlyArray<readonly [words: string, relationship: Omit<Relationship, "from" | "to" | "label">]> = [
    ["one to many", { fromCardinality: "only-one", toCardinality: "zero-or-more" }],
    ["only one to one or more", { fromCardinality: "only-one", toCardinality: "one-or-more" }],
    ["zero or one optionally to zero or more", {
      fromCardinality: "zero-or-one",
      toCardinality: "zero-or-more",
      identifying: false
    }],
    ["1+ to 0+", { fromCardinality: "one-or-more", toCardinality: "zero-or-more" }],
    ["many(1) to many(0)", { fromCardinality: "one-or-more", toCardinality: "zero-or-more" }]
  ]
  for (const [said, relationship] of words) {
    it(`"${said}" is read as the marks are`, () => {
      expect(read(`erDiagram\nA ${said} B : has`)).toEqual({
        model: { entities: ab, relationships: [{ from: "A", to: "B", ...relationship, label: "has" }] },
        problems: []
      })
    })
  }

  it("has its label as a word or in quotes", () => {
    const label = (said: string) => read(`erDiagram\nA ||--|| B : ${said}`).model?.relationships[0]?.label
    expect([label("has"), label("\"is in\""), label("\"is in, too\"")]).toEqual(["has", "is in", "is in, too"])
    const written = (label: string) =>
      lines(
        write({
          entities: ab,
          relationships: [{ from: "A", to: "B", fromCardinality: "only-one", toCardinality: "only-one", label }]
        }).text
      )[3]
    expect([written("has-many"), written("is in")]).toEqual(["A ||--|| B : has-many", "A ||--|| B : \"is in\""])
  })
})

describe("an entity in Mermaid's erDiagram", () => {
  const cases: ReadonlyArray<readonly [text: string, entity: ErDiagram["entities"][number]]> = [
    ["A", { id: "A" }],
    ["A[\"The first\"]", { id: "A", label: "The first" }],
    ["\"The first\"", { id: "The_first", label: "The first" }],
    ["A:::hot", { id: "A", class: "hot" }],
    ["A {\n}", { id: "A" }],
    ["A {\nstring name\n}", { id: "A", attributes: [{ type: "string", name: "name" }] }],
    ["A {\nint id PK, FK \"the key\"\n}", {
      id: "A",
      attributes: [{ type: "int", name: "id", keys: ["PK", "FK"], comment: "the key" }]
    }],
    ["A {\nint id uk\n}", { id: "A", attributes: [{ type: "int", name: "id", keys: ["UK"] }] }],
    ["A {\nint id Pk, fk\n}", { id: "A", attributes: [{ type: "int", name: "id", keys: ["PK", "FK"] }] }],
    ["A {\nvarchar(99) `first name` \"as said\"\n}", {
      id: "A",
      attributes: [{ type: "varchar(99)", name: "first name", comment: "as said" }]
    }]
  ]
  for (const [text, entity] of cases) {
    it(`${JSON.stringify(text)} is read as it says`, () => {
      expect(read(`erDiagram\n${text}`)).toEqual({ model: { entities: [entity], relationships: [] }, problems: [] })
    })
  }
})

describe("an entity-relationship diagram written as Mermaid", () => {
  const texts: ReadonlyArray<readonly [name: string, text: ReadonlyArray<string>]> = [
    ["an entity's name", ["A[\"The first\"]"]],
    ["its attributes, one a line", [
      "A {",
      "int id PK, FK \"the key\"",
      "varchar(99) `first name`",
      "string b \"as said\"",
      "}"
    ]],
    ["a frame round its entities, with a way of its own", [
      "A",
      "subgraph F [\"The frame\"]",
      "direction LR",
      "B",
      "end"
    ]],
    ["a way", ["direction LR", "A"]],
    ["an entity named by a word of the grammar in quotes", ["\"one\"", "\"end\"", "\"to\""]]
  ]
  for (const [name, text] of texts) {
    it(`writes ${name} as they are read`, () => {
      const all = ["erDiagram", ...text]
      const { model, problems } = read(Array.join(all, "\n"))
      expect(problems).toEqual([])
      if (model === undefined) return expect.fail("a model")
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([all, []])
    })
  }
})

layer(Testing.TestTextMetrics.layer())("an entity-relationship diagram's drawing", (it) => {
  it.effect("has a row an attribute, its type, name, keys and comment, a comment past the keys' place where it has none", () =>
    Effect.gen(function*() {
      const { scene } = yield* td.drawing().succeedEffect({
        entities: [{
          id: "A",
          label: "Order",
          attributes: [
            { type: "int", name: "id", keys: ["PK", "FK"], comment: "the key" },
            { type: "string", name: "word" },
            { type: "date", name: "day", comment: "of sale" }
          ]
        }],
        relationships: []
      }, { width: 1440 })
      // A row with a comment and no key has a mark with no words in the keys' place.
      const texts = Array.filter(Array.filter(scene.marks, isText), (m) => Array.join(m.lines, "") !== "")
      const rows = Array.map(
        Array.dedupe(Array.sort(Array.map(texts, (m) => m.y), Order.Number)),
        (y) => {
          const row = Array.filter(texts, (m) => m.y === y)
          const across = Array.sortWith(row, (m) => m.x, Order.Number)
          return Array.map(across, (m) => Array.join(m.lines, " "))
        }
      )
      expect(rows).toEqual([["Order"], ["int", "id", "PK, FK", "the key"], ["string", "word"], [
        "date",
        "day",
        "of sale"
      ]])
      const x = (word: string) => Array.filter(texts, (m) => Array.join(m.lines, " ") === word)[0]?.x
      expect([x("string"), x("word"), x("of sale")]).toEqual([x("int"), x("id"), x("the key")])
    }))

  it.effect("has a dashed line where a relationship does not identify, and a whole one where it does or says nothing", () =>
    Effect.gen(function*() {
      const card = { fromCardinality: "only-one", toCardinality: "only-one" } as const
      const { scene } = yield* td.drawing().succeedEffect({
        entities: [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }],
        relationships: [
          { from: "A", to: "B", ...card },
          { from: "B", to: "C", ...card, identifying: true },
          { from: "C", to: "D", ...card, identifying: false }
        ]
      }, { width: 1440 })
      const dashed = (part: string) =>
        Array.map(
          Array.filter(Array.filter(scene.marks, isPath), (m) => m.id === `relationships/${part}`),
          (m) => (m.paint?.dash?.length ?? 0) > 0
        )
      expect([dashed("A->B"), dashed("B->C"), dashed("C->D")]).toEqual([[false], [false], [true]])
    }))
})

it("an entity-relationship diagram read aloud counts its entities and relationships", () => {
  expect(Diagram.describe(ErDiagram, {
    title: "Shop",
    entities: [{ id: "A", label: "Order", frame: "F" }, { id: "B" }],
    relationships: [{ from: "A", to: "B", fromCardinality: "only-one", toCardinality: "parent" }],
    frames: [{ id: "F" }]
  })).toBe("Shop: an entity-relationship diagram of 2 entities and 1 relationship: Order; B.")
})
