/**
 * A mark's `of` is the path to the part of the model it draws by the model's own keys: each a field its Schema gives
 * the part before it, held or left out, or a place in a list (Mark's doc). A mark a type works out of a part, such as a
 * class's member row, a ring of a radar's grid or a tick of an axis, is of the part it comes from, and a mark that
 * comes from no part is of none. Each of Mermaid's documented examples, and a few more that reach parts they don't, is
 * drawn wide and stacked, and each mark's `of` and each of its `joins` is a path its type's Schema has.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { readdirSync } from "node:fs"
import type { Mark } from "effect-diagram"
import { corpus } from "./harness.ts"
import { renderMermaid, typeOf } from "./reading.ts"

/** Texts that reach parts no documented example does: a state's details and note, a requirement's every field, a chart's axes of numbers. */
const MORE: ReadonlyArray<string> = [
  "stateDiagram-v2\n  a : Paid\n  a : holds the card\n  a --> b\n  note right of a : kept\n",
  'requirementDiagram\n  requirement r {\n    id: 1.1\n    text: the card is kept\n    risk: high\n    verifymethod: test\n  }\n  element e {\n    type: simulation\n    docref: d.md\n  }\n  e - satisfies -> r\n',
  "xychart-beta\n  x-axis 0 --> 10\n  y-axis 0 --> 100\n  line [10, 50, 90]\n"
]

type Node = Readonly<Record<string, unknown>>

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value)

/** The Schemas one key reaches from a Schema of a JSON Schema document: a property, a place in a list, or a value of a record. */
const step = (definitions: Node, schema: unknown, key: string | number): ReadonlyArray<unknown> => {
  if (!isNode(schema)) return []
  if (typeof schema.$ref === "string") return step(definitions, definitions[schema.$ref.replace("#/$defs/", "")], key)
  if (Array.isArray(schema.anyOf)) return schema.anyOf.flatMap((branch) => step(definitions, branch, key))
  if (typeof key === "number") return schema.items === undefined ? [] : [schema.items]
  const own = isNode(schema.properties) ? schema.properties[key] : undefined
  return own !== undefined ? [own] : isNode(schema.additionalProperties) ? [schema.additionalProperties] : []
}

/** Whether a type's Schema has a place at the path. */
const has = (name: string): ((path: Mark.Of) => boolean) => {
  const document = Schema.toJsonSchemaDocument(typeOf(name).Model)
  const definitions = isNode(document.definitions) ? document.definitions : {}
  return (path) => path.reduce<ReadonlyArray<unknown>>((reached, key) => reached.flatMap((schema) => step(definitions, schema, key)), [document.schema]).length > 0
}

/** Every text, documented or more, by the name of the type that reads it. */
const TEXTS: ReadonlyMap<string, ReadonlyArray<string>> = (() => {
  const all = new Map<string, Array<string>>()
  const files = readdirSync(new URL("./corpus/", import.meta.url)).filter((each) => each.endsWith("-docs.json"))
  for (const text of [...files.flatMap((file) => corpus(file.slice(0, -"-docs.json".length))), ...MORE]) {
    const rendered = renderMermaid(text)
    if (Result.isSuccess(rendered)) all.set(rendered.success.type.name, [...(all.get(rendered.success.type.name) ?? []), text])
  }
  return all
})()

describe("a mark's of", () => {
  it.each([...TEXTS.keys()])("names only places %s's Schema has, wide and stacked", (name) => {
    const strays = new Set<string>()
    const placed = has(name)
    for (const text of TEXTS.get(name) ?? []) {
      const { type, model, picture } = Result.getOrThrow(renderMermaid(text))
      for (const drawn of [picture, type.draw(model, { room: 200 })]) {
        for (const mark of drawn.marks) {
          for (const of of [mark.of, ...(mark.joins ?? [])]) {
            if (!placed(of)) strays.add(`${mark.role} ${JSON.stringify(of.map((key) => (typeof key === "number" ? "#" : key)))}`)
          }
        }
      }
    }
    expect([...strays]).toEqual([])
  })

  it("reaches every type", () => expect(TEXTS.size).toBeGreaterThanOrEqual(33))

  it.each<readonly [what: string, text: string, ofs: Readonly<Record<string, Mark.Of>>]>([
    ["an entity's rows of its attributes, each cell of the field it draws, and its rule of the attributes", 'erDiagram\n  CUSTOMER {\n    string name PK "the name"\n    int age\n  }\n', {
      "node:CUSTOMER:rule:0": ["entities", 0, "attributes"],
      "node:CUSTOMER:row:0:string name PK the name:0": ["entities", 0, "attributes", 0, "type"],
      "node:CUSTOMER:row:0:string name PK the name:1": ["entities", 0, "attributes", 0, "name"],
      "node:CUSTOMER:row:0:string name PK the name:2": ["entities", 0, "attributes", 0, "keys"],
      "node:CUSTOMER:row:0:string name PK the name:3": ["entities", 0, "attributes", 0, "comment"],
      "node:CUSTOMER:row:0:int age:1": ["entities", 0, "attributes", 1, "name"]
    }],
    ["a requirement's name of its id, each row of its field and the rule of the first, and a relation's words of its type", MORE[1] ?? "", {
      "node:r:label": ["requirements", 0, "id"],
      "node:r:rule:0": ["requirements", 0, "number"],
      "node:r:row:0:ID 1.1:1": ["requirements", 0, "number"],
      "node:r:row:0:Text the card is kept:1": ["requirements", 0, "text"],
      "node:r:row:0:Risk High:0": ["requirements", 0, "risk"],
      "node:r:row:0:Verification Test:1": ["requirements", 0, "verification"],
      "node:e:row:0:Type simulation:1": ["elements", 0, "kind"],
      "node:e:row:0:Doc Ref d.md:1": ["elements", 0, "reference"],
      "edge:e>r:label": ["relations", 0, "type"]
    }],
    ["a state's rows of its details, and its note's words of the note's text", MORE[0] ?? "", {
      "node:a:rule:0": ["states", 0, "details"],
      "node:a:row:0:holds the card:0": ["states", 0, "details", 0],
      "node:a-note:label": ["states", 0, "note", "text"]
    }],
    ["a class's rows of its members, each rule of its compartment, and a note's words of its text", 'classDiagram\n  class Order {\n    +int id\n    +pay() bool\n  }\n  note for Order "kept"\n', {
      "node:Order:rule:0": ["classes", 0, "attributes"],
      "node:Order:rule:1": ["classes", 0, "methods"],
      "node:Order:row:0:+int id:0": ["classes", 0, "attributes", 0],
      "node:Order:row:1:+pay() %3A bool:0": ["classes", 0, "methods", 0],
      "node:note0:label": ["notes", 0, "text"]
    }]
  ])("draws %s", (_, text, ofs) => {
    const { picture } = Result.getOrThrow(renderMermaid(text))
    expect(Object.fromEntries(Object.keys(ofs).map((id) => [id, picture.marks.find((mark) => mark.id === id)?.of]))).toEqual(ofs)
  })
})
