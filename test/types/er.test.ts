import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Er } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

const reader = Mermaid.Er
const read = (text: string): Er.Model => Result.getOrThrow(reader.decode(text))

describe("er", () => {
  it("reads titles, descriptions, attribute keys, generic types, semicolons and untitled subgraphs", () => {
    const texts = [
      "erDiagram\naccTitle: t\naccDescr: d\nA ||--|| B : r\n",
      "erDiagram\naccDescr {\nline one\n}\nA ||--|| B : r\n",
      "erDiagram\nA {\nstring PKey FK\nMap~string, int~ m\n}\n",
      "erDiagram\nA {\nint id PK, FK, UK\nété nom\n`my type` name\n}\n",
      "erDiagram\noneThing ||--|| B : r\n",
      "erDiagram\nA\nclassDef c fill:red;\nclass A c\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    const attrs = read("erDiagram\nA {\nstring PKey FK\nMap~string, int~ m\n}\n")
    expect(attrs.entities[0]?.attributes).toEqual([
      { type: "string", name: "PKey", keys: ["FK"] },
      { type: "Map~string, int~", name: "m", keys: [] }
    ])
    const keys = read("erDiagram\nA {\nint id PK, FK, UK\nété nom\n`my type` name\n}\n")
    expect(keys.entities[0]?.attributes.map((attribute) => [attribute.type, attribute.name, attribute.keys])).toEqual([
      ["int", "id", ["PK", "FK", "UK"]],
      ["été", "nom", []],
      ["my type", "name", []]
    ])
    // A subgraph with no title takes its id for one, decoding character entities.
    const untitled = "erDiagram\nsubgraph a#amp;b\nA\nend\n"
    expect(read(untitled).frames.map((frame) => frame.label)).toEqual(["a&b"])
  })

  it("reads subgraph membership, repeated aliases or blank titles, and class or style targets", () => {
    const texts = [
      "erDiagram\nsubgraph S\nclassDef c fill:red\naccTitle: T\nend\n\"classDef\"\nT\n",
      "erDiagram\nsubgraph A\nsubgraph \" B \"\nX\nend\nend\n",
      "erDiagram\nsubgraph S\n\" A \"\nA\nend\n",
      "erDiagram\nsubgraph S1\nA\nend\nsubgraph S2\nA\nend\n",
      "erDiagram\nA[\"one\"]\nA[\"two\"]\nsubgraph S [\" t \"]\nB\nend\nsubgraph R [\" \"]\nC\nend\n",
      "erDiagram\nA\nsubgraph S\nB\nend\nclassDef c fill:red\nclassDef c stroke:blue\nclass A,S c\nclass S c\nclass A default\nstyle A,S fill:green\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    // A name belongs to the first subgraph that lists it.
    const shared = read("erDiagram\nsubgraph S1\nA\nend\nsubgraph S2\nA\nend\n")
    expect(shared.entities.find((entity) => entity.id === "A")?.parent).toBe("S1")
    // A second classDef adds to the first, and a class/style reaches both entity and subgraph.
    const styled = read("erDiagram\nA\nsubgraph S\nB\nend\nclassDef c fill:red\nclassDef c stroke:blue\nclass A,S c\nclass S c\nclass A default\nstyle A,S fill:green\n")
    expect(styled.styles).toEqual([{ id: "c", style: { fill: "red", stroke: "blue" } }])
    expect(styled.entities.find((entity) => entity.id === "A")?.classes).toEqual(["c"])
    expect(styled.entities.find((entity) => entity.id === "A")?.style).toEqual({ fill: "green" })
    expect(styled.frames.find((frame) => frame.id === "S")?.classes).toEqual(["c"])
    expect(styled.frames.find((frame) => frame.id === "S")?.style).toEqual({ fill: "green" })
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("er").forEach((text, index) => {
      const parsed = reader.decode(text)
      if (Result.isFailure(parsed)) return
      const written = encoded(reader, parsed.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(again.success, `example ${index} written as\n${written}`).toEqual(parsed.success)
    })
  })

  // The grammar reads a name between quotes up to the next quote, and takes none that holds a percent sign, a
  // backslash, a line's end, a vertical tab or a backspace. An author writes each as its code, `#37;` for a percent sign.
  it.each([
    ["a quote", "\""],
    ["a percent sign", "%"],
    ["a backslash", "\\"],
    ["a line feed", "\n"],
    ["a carriage return", "\r"],
    ["a vertical tab", "\v"],
    ["a backspace", "\b"]
  ])("writes an entity's label and a frame's with %s in it so that it comes back", (_, character) => {
    const hard = Er.make({ entities: { A: { label: `a${character}z`, parent: "g" } }, frames: { g: { label: `two  words${character} end` } } })
    const text = encoded(reader, hard)
    expect(Result.getOrThrow(reader.decode(text))).toEqual(hard)
  })

  it("writes a frame's title after its id and a space, where Mermaid's own example has it, and between quotes", () => {
    const framed = Result.getOrThrow(reader.decode("erDiagram\n  subgraph id1 [title 1]\n    A\n  end\n"))
    expect(encoded(reader, framed)).toBe("erDiagram\n  subgraph id1 [\"title 1\"]\n    A\n  end\n")
  })

  it("names the line a text can't be read at", () => {
    const read = reader.decode("erDiagram\n  A ||--o{ B : has\n  B {\n    string\n")
    expect(Result.isFailure(read)).toBe(true)
    if (Result.isFailure(read)) expect(read.failure.problems[0]?.at?.line).toBeGreaterThan(1)
  })

  const model = Er.make({
    title: "Shop",
    entities: {
      CUSTOMER: { attributes: [{ type: "string", name: "name", keys: ["PK"], comment: "Who pays" }, { type: "string", name: "email" }], parent: "people" },
      ORDER: { attributes: [{ type: "int", name: "id", keys: ["PK"] }, { type: "int", name: "customer", keys: ["FK"] }] },
      LINE: { label: "Line item" }
    },
    frames: { people: { label: "People" } },
    relationships: [
      { from: "CUSTOMER", to: "ORDER", label: "places", toCardinality: "zero-or-more" },
      { from: "ORDER", to: "LINE", label: "contains", toCardinality: "one-or-more", identifying: false },
      { from: "LINE", to: "LINE", label: "replaces", fromCardinality: "zero-or-one", toCardinality: "zero-or-one" }
    ]
  })

  it("has no problems for a sound model", () => {
    expect(Er.check(model)).toEqual([])
  })

  it("names a relationship to an entity it doesn't have, with the nearest entity as the fix", () => {
    const broken = { ...model, relationships: [...model.relationships, { ...model.relationships[0]!, to: "ORDR" }] }
    const found = Er.check(broken)
    expect(found.map((problem) => problem.code)).toEqual(["missing-entity"])
    expect(found[0]?.change).toEqual(Problem.set("relationships[3].to", "ORDER"))
    // The type gives the noun with its article, so an entity is "an entity".
    expect(found.map((problem) => [problem.why, problem.fix])).toEqual([
      ["The diagram doesn't have an entity with that id to attach it to", "Change it to `\"ORDER\"`, or add an entity with the id `\"ORDR\"`"]
    ])
  })

  it("says two entities with one id in the plural the type gives", () => {
    const first = model.entities[0]!
    const found = Er.check({ ...model, entities: [...model.entities, first] }).filter((problem) => problem.code === "duplicate-entity")
    expect(found.map((problem) => problem.what)).toEqual([`Two entities have the id "${first.id}"`])
  })

  it("draws a table of attributes in each entity, the ends of each line and a loop, each mark naming its place", () => {
    const picture = Er.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    // A row is named by its words, so it keeps its id where the attributes move.
    expect(ids).toContain("node:ORDER:row:0:int id PK:0")
    expect(ids).toContain("edge:CUSTOMER>ORDER:end:foot")
    // The loop is its relationship's line, named as any line is, with a bar and a ring at each end and its words.
    expect(Picture.marksOf(picture, ["relationships", 2]).map((mark) => mark.id).sort()).toEqual([
      "edge:LINE>LINE", "edge:LINE>LINE:end:bar", "edge:LINE>LINE:end:ring", "edge:LINE>LINE:label", "edge:LINE>LINE:start:bar", "edge:LINE>LINE:start:ring"
    ])
    expect(picture.marks.find((mark) => mark.id === "edge:ORDER>LINE")?.of).toEqual(["relationships", 1])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("says each relationship by what its ends mean", () => {
    const words = Er.type.describe(model)
    expect(words).toContain("Exactly one CUSTOMER places zero or more ORDER.")
    expect(words).toContain("Exactly one ORDER optionally contains one or more Line item.")
  })
})
