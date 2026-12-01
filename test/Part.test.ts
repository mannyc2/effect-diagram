// A type's parts come from its model's Schema: each record the Schema marks with Part.named is a part, its fields the
// values a selector may test and its joins the fields that name other parts' ids, and every model is the part
// `diagram` at its root. A model's instances are each part it holds, in the order it's written, and a mark falls in
// the instance whose path is the longest start of its own (REWRITE.md at f57f40e5a, step 2).
import { describe, expect, it } from "@effect/vitest"
import { Array as Arr, Schema } from "effect"
import { Part } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

const Node = Schema.Struct({ id: Schema.String, label: Schema.optional(Schema.String), size: Schema.optional(Schema.Number) }).annotate(Part.named("node"))
const Edge = Schema.Struct({
  from: Schema.String.annotate({ [Drag.names]: ["nodes"] }),
  to: Schema.String.annotate({ [Drag.names]: ["nodes"] }),
  label: Schema.optional(Schema.String)
}).annotate(Part.named("edge"))
interface Branch {
  readonly text: string
  readonly children: ReadonlyArray<Branch>
}
const Branch: Schema.Codec<Branch> = Schema.Struct({ text: Schema.String, children: Schema.Array(Schema.suspend(() => Branch)) }).annotate(
  Part.named("branch", { key: "text" })
)
const Band = Schema.Struct({ title: Schema.optional(Schema.String), categories: Schema.Array(Schema.String) })
const Range = Schema.Struct({ title: Schema.optional(Schema.String), min: Schema.Number, max: Schema.Number })
const Model = Schema.Struct({
  title: Schema.optional(Schema.String.annotate(Part.named("title"))),
  axis: Schema.optional(Schema.Union([Band, Range]).annotate(Part.named("axis"))),
  dashed: Schema.optional(Schema.Boolean),
  nodes: Schema.Array(Node),
  edges: Schema.Array(Edge),
  values: Schema.Array(Schema.Number.annotate(Part.named("value"))),
  root: Branch
})

const model: typeof Model.Type = {
  title: "Two",
  dashed: true,
  axis: { title: "Weight", min: 0, max: 10 },
  nodes: [{ id: "a", label: "A", size: 2 }, { id: "b", size: 5 }, { id: "c", label: "C", size: 2 }],
  edges: [{ from: "a", to: "b" }],
  values: [3, 1],
  root: { text: "top", children: [{ text: "left", children: [{ text: "deep", children: [] }] }] }
}

describe("Part", () => {
  const parts = Part.fromSchema(Model)

  it("reads each part a model's Schema marks, and the diagram at its root", () => {
    expect(parts).toEqual({
      diagram: { name: "diagram", fields: ["dashed"], joins: [] },
      title: { name: "title", fields: ["value"], joins: [] },
      axis: { name: "axis", fields: ["title", "min", "max"], joins: [] },
      node: { name: "node", fields: ["id", "label", "size"], joins: [] },
      edge: { name: "edge", fields: ["from", "to", "label"], joins: ["from", "to"] },
      value: { name: "value", fields: ["value"], joins: [] },
      branch: { name: "branch", key: "text", fields: ["text"], joins: [] }
    })
  })

  it("gives each instance a model holds, in the order it's written, a recursive part at every depth", () => {
    const instances = Part.instances(Model, model)
    expect(instances.map(({ part, key, of }) => [part, key, of])).toEqual([
      ["diagram", "diagram", []],
      ["title", "title", ["title"]],
      ["axis", "axis", ["axis"]],
      ["node", "a", ["nodes", 0]],
      ["node", "b", ["nodes", 1]],
      ["node", "c", ["nodes", 2]],
      ["edge", "edges.0", ["edges", 0]],
      ["value", "values.0", ["values", 0]],
      ["value", "values.1", ["values", 1]],
      ["branch", "top", ["root"]],
      ["branch", "left", ["root", "children", 0]],
      ["branch", "deep", ["root", "children", 0, "children", 0]]
    ])
    expect(instances.find((instance) => instance.key === "b")?.fields).toEqual({ id: "b", size: 5 })
    expect(instances.find((instance) => instance.part === "title")?.fields).toEqual({ value: "Two" })
    expect(instances[0]?.fields).toEqual({ dashed: true })
    expect(instances.find((instance) => instance.part === "axis")?.fields).toEqual({ title: "Weight", min: 0, max: 10 })
    expect(Part.instances(model)(Model)).toEqual(instances)
  })

  it("finds the instance a mark draws, the longest start of its path", () => {
    const find = Part.find(Part.instances(Model, model))
    expect(find(["nodes", 1, "label"])?.key).toBe("b")
    expect(find(["edges", 0])?.part).toBe("edge")
    expect(find(["root", "children", 0, "children", 0, "text"])?.key).toBe("deep")
    expect(find(["frame"])?.part).toBe("diagram")
    expect(find([])?.part).toBe("diagram")
  })

  it("names its parts as literals, so a misspelt one fails with the real ones listed", () => {
    const Name = Part.Name(parts)
    expect(Schema.decodeUnknownSync(Name)("node")).toBe("node")
    expect(() => Schema.decodeUnknownSync(Name)("nod")).toThrow(/"diagram" \| "title" \| "axis" \| "node" \| "edge" \| "value" \| "branch"/)
  })

  it("orders a part's instances by its sort's fields in turn, then as they're written", () => {
    const nodes = Part.instances(Model, model).filter((instance) => instance.part === "node")
    const keys = (sort: Part.Sort) => Arr.sort(nodes, Part.order(sort)).map((instance) => instance.key)
    expect(keys([])).toEqual(["a", "b", "c"])
    expect(keys([{ by: "size", desc: true }])).toEqual(["b", "a", "c"])
    expect(keys([{ by: "size" }, { by: "label", desc: true }])).toEqual(["c", "a", "b"])
    expect(keys([{ by: "label" }])).toEqual(["a", "c", "b"])
  })
})
