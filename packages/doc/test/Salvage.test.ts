/**
 * What is left of a document that does not check: the most of it that does, worked out by hand, what was done to get
 * there, and the example where nothing is left.
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { cataloged, example, Toy } from "./toy.ts"

const salvage = (input: unknown, maxParts = 100) => Data.salvage(Toy.schema, input, example, { budget: { maxParts } })
const codes = ({ problems }: ReturnType<typeof salvage>) => Array.map(problems, (p) => p.code)
const nodes = (...ids: ReadonlyArray<string>) => Array.map(ids, (id) => ({ id }))

describe("Data.salvage", () => {
  it("leaves a document that checks as it is", () => {
    expect(salvage(example)).toEqual({ model: example, applied: [], problems: [] })
  })

  it("drops a wrong value alone where it may be left out, and what must have it where not", () => {
    const input = {
      title: 7,
      nodes: [{ id: "a", label: 1 }, { id: "b", label: "B" }, { id: 2 }, "c"],
      edges: [{ from: "a", to: "b" }, { from: "a", to: 3 }, { from: "b" }]
    }
    expect(salvage(input).model).toEqual({
      nodes: [{ id: "a" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b" }]
    })
  })

  it("gives an empty list for one that must be there", () => {
    expect(salvage({ nodes: nodes("a") }).model).toEqual({ nodes: [{ id: "a" }], edges: [] })
    expect(salvage({}).model).toEqual({ nodes: [], edges: [] })
  })

  it("renames the later of two equal ids, so what names them goes to the first", () => {
    const { applied, model } = salvage({ nodes: nodes("a", "b", "a"), edges: [{ from: "b", to: "a" }] })
    expect(model).toEqual({ nodes: [{ id: "a" }, { id: "b" }, { id: "a-2" }], edges: [{ from: "b", to: "a" }] })
    expect(applied).toMatchObject([{ op: "replace", path: "/nodes/2/id", value: "a-2" }])
  })

  it("unsets a reference to nothing, or takes what must have it, and what named that in its turn", () => {
    // d names a, which stays; c needs what is not there, so c goes, then b, which needs c.
    const Needs = Schema.Struct({
      steps: Part.collection(
        Schema.Struct({ id: Part.Id, needs: Schema.NullOr(Part.ref("steps")) }),
        { role: "node" }
      )
    })
    const steps = [
      { id: "a", needs: null },
      { id: "b", needs: "c" },
      { id: "c", needs: "gone" },
      { id: "d", needs: "a" }
    ]
    expect(Data.salvage(Needs, { steps }, { steps: [] }).model).toEqual({ steps: [steps[0], steps[3]] })
    const loose = {
      nodes: [{ id: "a", group: "gone", after: ["gone", "b", "gone"] }, { id: "b" }],
      edges: [{ from: "a", to: "gone" }, { from: "a", to: "b" }]
    }
    expect(salvage(loose).model).toEqual({
      nodes: [{ id: "a", after: ["b"] }, { id: "b" }],
      edges: [{ from: "a", to: "b" }]
    })
  })

  it("keeps the first parts of a document too large, in the order it lists them, and what they still name", () => {
    const large = {
      groups: nodes("g"),
      nodes: [{ id: "a", group: "g" }, { id: "b", after: ["c"] }, { id: "c" }],
      edges: [{ from: "a", to: "b" }]
    }
    const three = salvage(large, 3)
    expect(three.model).toEqual({
      groups: nodes("g"),
      nodes: [{ id: "a", group: "g" }, { id: "b", after: [] }],
      edges: []
    })
    // What it says is of the parts that stay: `c` went with the rest.
    expect(codes(three)).toEqual(["too-large", "dangling-ref"])
    expect(codes(salvage(large, 5))).toEqual([])
    expect(salvage(large, 5).model).toEqual(large)
  })

  it("says why what is no JSON object is replaced whole, and is left with an empty model", () => {
    const why = (input: unknown) => {
      const { model, problems } = salvage(input)
      expect(model).toEqual({ title: "Review", nodes: [], edges: [], groups: [], notes: [] })
      return Array.map(problems, (p) => `${p.severity} ${p.code} at "${p.at}": ${p.message}`)
    }
    expect(why(null)).toEqual([`error wrong-value at "": expected a JSON object, got null`])
    expect(why([1])).toEqual([`error wrong-value at "": expected a JSON object, got array`])
    expect(why("nodes")).toEqual([`error wrong-value at "": expected a JSON object, got string`])
    expect(why({ nodes: [], edges: NaN })).toEqual([`error wrong-value at "": the model is not plain finite JSON`])
  })

  it("does what it says it did: its patch, on the document it was given, makes the model", () => {
    const input = {
      title: 7,
      nodes: [{ id: "a", label: 1, group: "gone" }, { id: "a" }, { id: 2 }],
      edges: [{ from: "a", to: "zz" }, { from: "a-2", to: "a" }],
      notes: [{ type: "link", id: "n", href: "h", on: "gone" }]
    }
    const { applied, model } = salvage(input)
    expect(model).toEqual({ nodes: [{ id: "a" }, { id: "a-2" }], edges: [{ from: "a-2", to: "a" }], notes: [] })
    expect(Result.getOrThrow(Patch.applyUnchecked(Toy)(input, applied))).toEqual(model)
  })

  it("has the example's own values for the fields that hold no parts", () => {
    const Board = cataloged(
      "board",
      Schema.Struct({ unit: Schema.String, rows: Part.collection(Schema.Struct({ id: Part.Id }), { role: "node" }) })
    )
    const eg = { unit: "km", rows: [{ id: "eg" }] }
    expect(Data.salvage(Board.schema, { rows: [{ id: "a" }] }, eg).model).toEqual({ unit: "km", rows: [{ id: "a" }] })
    expect(Data.salvage(Board.schema, 5, eg).model).toEqual({ unit: "km", rows: [] })
  })
})
