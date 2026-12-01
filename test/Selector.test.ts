// One selector over parts, the JSON an agent writes, for rules, notes, selections, drags and cues (REWRITE.md at f57f40e5a, step 2):
// a part's name, a list of selectors, or a record of part names to every instance, a key or keys, or tests of its
// fields, with `and` and `not`. Its meaning is Predicate's, compiled once, and its Schema for a type names that
// type's parts and their fields, so a misspelt one fails to decode.
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Part, Selector } from "effect-diagram"
import { Flowchart } from "effect-diagram/types"

const Node = Schema.Struct({ id: Schema.String, label: Schema.optional(Schema.String), size: Schema.optional(Schema.Number) }).annotate(Part.named("node"))
const Edge = Schema.Struct({ from: Schema.String, to: Schema.String }).annotate(Part.named("edge"))
const Model = Schema.Struct({ title: Schema.optional(Schema.String.annotate(Part.named("title"))), nodes: Schema.Array(Node), edges: Schema.Array(Edge) })

const instances = Part.instances(Model, {
  title: "Three",
  nodes: [{ id: "a", label: "A", size: 2 }, { id: "b", size: 5 }, { id: "c", label: "C", size: 2 }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
})

/** The keys of the instances a selector picks, each as its part and key. */
const picked = (selector: Selector.Selector): ReadonlyArray<string> => {
  const picks = Selector.toPredicate(selector)
  return instances.filter(picks).map((instance) => `${instance.part}:${instance.key}`)
}

describe("Selector", () => {
  it("picks every instance of a part by its name, and of any of a list", () => {
    expect(picked("node")).toEqual(["node:a", "node:b", "node:c"])
    expect(picked(["title", "edge"])).toEqual(["title:title", "edge:edges.0", "edge:edges.1"])
    expect(picked({ node: true })).toEqual(picked("node"))
  })

  it("picks instances by a key or keys", () => {
    expect(picked({ node: "b" })).toEqual(["node:b"])
    expect(picked({ node: ["a", "c"], edge: "edges.1" })).toEqual(["node:a", "node:c", "edge:edges.1"])
  })

  it("picks instances by their fields: a value, any of some values, or a range", () => {
    expect(picked({ node: { size: 2 } })).toEqual(["node:a", "node:c"])
    expect(picked({ node: { label: ["C", "B"] } })).toEqual(["node:c"])
    expect(picked({ node: { size: { gt: 2 } } })).toEqual(["node:b"])
    expect(picked({ node: { size: { gte: 2, lt: 5 }, label: "A" } })).toEqual(["node:a"])
  })

  it("takes out what `not` picks, and keeps what every selector of `and` picks", () => {
    expect(picked({ node: true, not: { node: "b" } })).toEqual(["node:a", "node:c"])
    expect(picked({ not: ["node", "edge"] })).toEqual(["diagram:diagram", "title:title"])
    expect(picked({ and: [{ node: { size: 2 } }, { node: { label: "C" } }] })).toEqual(["node:c"])
    expect(picked({})).toEqual([])
  })

  it("writes the JSON an agent writes from its constructors", () => {
    expect(Selector.every("node")).toEqual("node")
    expect(Selector.keyed("node", "a", "b")).toEqual({ node: ["a", "b"] })
    expect(Selector.where("node", { size: { gt: 2 } })).toEqual({ node: { size: { gt: 2 } } })
    expect(Selector.or("node", "edge")).toEqual(["node", "edge"])
    expect(Selector.and({ node: { size: 2 } }, "node")).toEqual({ and: [{ node: { size: 2 } }, "node"] })
    expect(Selector.not("edge")).toEqual({ not: "edge" })
    expect(picked(Selector.not(Selector.or("node", "edge")))).toEqual(picked({ not: ["node", "edge"] }))
  })

  it("decodes any type's selector, and one type's only with its own parts and fields", () => {
    const decode = Schema.decodeUnknownSync(Selector.Selector, { onExcessProperty: "error" })
    for (const each of ["node", ["node", "edge"], { node: "a", not: { edge: true } }, { and: [{ node: { size: { lt: 3 } } }] }]) expect(decode(each)).toEqual(each)
    expect(() => decode({ not: 1 })).toThrow()

    const own = Schema.decodeUnknownSync(Selector.schemaOf(Part.fromSchema(Model)), { onExcessProperty: "error" })
    expect(own({ node: { size: 2 }, not: "edge" })).toEqual({ node: { size: 2 }, not: "edge" })
    expect(() => own("nod")).toThrow(/"diagram" \| "title" \| "node" \| "edge"/)
    expect(() => own({ nod: true })).toThrow(/nod/)
    expect(() => own({ node: { siz: 2 } })).toThrow(/siz/)
  })

  it("gives the marks of a picture whose parts it picks, as a camera frames them", () => {
    const model: Flowchart.Model = {
      title: "Two",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b", label: "pays" }]
    }
    const picture = Flowchart.type.draw(model)
    const of = Part.instances(Flowchart.Model, model)
    const ids = (selector: Selector.Selector) => Selector.marks(picture, selector, of).map((mark) => mark.id)
    expect(ids({ node: "b" })).toEqual(picture.marks.filter((mark) => mark.of[0] === "nodes" && mark.of[1] === 1).map((mark) => mark.id))
    expect(ids({ node: "b" })).toContain("node:b")
    expect(ids("edge")).toEqual(expect.arrayContaining(["edge:a>b", "edge:a>b:label"]))
    expect(Selector.marks(picture, { not: "diagram" }, of).every((mark) => mark.of.length > 0)).toBe(true)
    expect(Selector.marks("node", of)(picture)).toEqual(Selector.marks(picture, "node", of))
  })
})
