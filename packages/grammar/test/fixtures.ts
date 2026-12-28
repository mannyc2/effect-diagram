/** A small diagram type of nodes, edges, nested groups and notes, and the little a form needs to read and write it. */
import * as Part from "@effect-diagram/doc/Part"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { expect } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Node = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  group: Schema.optionalKey(Part.ref("groups", { parent: true })),
  after: Schema.optionalKey(Schema.Array(Part.ref("nodes"))),
  tags: Schema.optionalKey(Schema.Array(Schema.String)),
  size: Schema.optionalKey(Schema.Finite),
  side: Schema.optionalKey(Schema.Literals(["left", "right"])),
  class: Schema.optionalKey(Schema.String),
  links: Schema.optionalKey(Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String })))
})

const Edge = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref(["nodes", "groups"], { end: "from" }),
  to: Part.ref(["nodes", "groups"], { end: "to" }),
  label: Schema.optionalKey(Schema.String)
})

const Group = Schema.Struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  parent: Schema.optionalKey(Part.ref("groups", { parent: true }))
})

const Note = Schema.Struct({ id: Part.Id, text: Schema.optionalKey(Schema.String) })

const Model = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  nodes: Part.collection(Node, { role: "node", label: "label", order: true }),
  edges: Part.collection(Edge, { role: "edge", label: "label" }),
  groups: Schema.optionalKey(Part.collection(Group, { role: "group", label: "label" })),
  notes: Schema.optionalKey(Part.collection(Note, { role: "note" }))
})

const catalog = Part.catalog(Model)

export const Toy: Part.Cataloged<typeof Model.Type, typeof Model.Encoded> = {
  name: "toy",
  schema: Model,
  catalog,
  collections: Part.keyings(catalog)
}

export const toy = Grammar.of(Toy)

export const ID: Grammar.Names = { re: "[\\p{L}\\p{N}_]+", read: (id) => ({ id }), write: (id) => id }
/** An id as a text of its own. */
export const WORD: Grammar.As = { re: ID.re, read: (s) => s, write: (s) => s }
export const REST: Grammar.As = { re: ".*?", read: (s) => s, write: (s) => s }

export const id = Grammar.name(ID)
export const label = Grammar.text("label", REST)

/** Lines as they stand, one each. */
export const lines = (text: string): ReadonlyArray<Grammar.Line> =>
  Array.map(String.split(text, "\n"), (t, i) => ({ line: i + 1, endLine: i + 1, text: t }))

export const form = (
  statements: ReadonlyArray<Grammar.Statement>,
  more: Partial<Grammar.Form> = {}
): Grammar.Form => ({ keyword: "toy", expects: "a toy", lines, statements, ...more })

/** `node x` and `a --> b`. */
export const node = toy.add("nodes", Grammar.line`node ${id}`)
export const edge = toy.add("edges", Grammar.line`${Grammar.ref("from", ID)} --> ${Grammar.ref("to", ID)}`)
/** `group g` to `end`. */
export const group = toy.group("groups", Grammar.line`group ${id}`, { close: "end" })

/** A text under its header, as the form reads it. */
export const read = (of: Grammar.Form, body: string) => Grammar.read(Toy, of)(`toy\n${body}`)
/** The model of a text that must read without a problem. */
export const model = (of: Grammar.Form, body: string): Grammar.Fields => {
  const got = read(of, body)
  expect(got.problems).toEqual([])
  return got.model
}
export const write = (of: Grammar.Form, fields: Grammar.Fields): string => Grammar.write(Toy, of)(fields, () => {})
/** The model of `body`, after it is checked to be written back as `body` itself. */
export const both = (of: Grammar.Form, body: string): Grammar.Fields => {
  const fields = model(of, body)
  expect(write(of, fields)).toBe(`toy\n${body}`)
  return fields
}
/** Each problem's message with the line and columns it points at. */
export const said = (of: Grammar.Form, body: string) =>
  Array.map(read(of, body).problems, (p) => [p.message, p.span?.line, p.span?.column, p.span?.endColumn])
