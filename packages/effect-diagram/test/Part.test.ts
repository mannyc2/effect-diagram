/** Part on the toy type: the catalog found through the Schema, by-id optics, id-pointers, ids, cycles and selectors. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Keys from "../src/internal/model/keys.ts"
import { example, Toy } from "./toy.ts"

describe("Part.catalog", () => {
  it("finds every collection and every reference site through the Schema", () => {
    const cat = Part.catalog(Toy)
    expect(cat).toEqual(Toy.catalog)
    expect(cat.collections.map((c) => `${c.key} ${c.role} ${c.id} ${c.label ?? "-"} ${c.order}`)).toEqual([
      "nodes node id label true",
      "edges edge id label false",
      "groups group id label false",
      "notes note id - false"
    ])
    expect(
      cat.refs.map((r) => `${r.from}.${r.at.join(".")} -> ${r.to.join("|")} ${r.end ?? "-"} ${r.parent} ${r.optional}`)
    )
      .toEqual([
        "nodes.group -> groups - true true",
        "nodes.after.* -> nodes - false true",
        "edges.from -> nodes|groups from false false",
        "edges.to -> nodes|groups to false false",
        "groups.parent -> groups - true true",
        "notes.on -> nodes - false true"
      ])
  })
})

describe("Part.at", () => {
  it("reads and replaces one part by id", () => {
    const review = Part.at(Toy, "nodes", "review")
    expect(Result.getOrThrow(review.getResult(example))).toEqual(example.nodes[1])
    const next = review.replace({ id: "review", label: "Check" }, example)
    expect(next.nodes.map((n) => n.label)).toEqual(["Draft", "Check", undefined])
    expect(Result.isFailure(Part.at(Toy, "nodes", "nobody").getResult(example))).toBe(true)
  })
})

describe("Part pointers", () => {
  it("turns index pointers into id-pointers and back", () => {
    expect(Part.toIdPointer(Toy)(example, "/nodes/1/label")).toBe("/nodes/review/label")
    expect(Part.toIdPointer(Toy)(example, "/edges/0")).toBe("/edges/draft->review")
    expect(Part.fromIdPointer(Toy)(example, "/nodes/review/label")).toEqual(Option.some("/nodes/1/label"))
    expect(Part.fromIdPointer(Toy)(example, "/nodes/nobody")).toEqual(Option.none())
  })

  it("finds the part a pointer falls inside", () => {
    expect(Part.fromPointer(Toy)(example, "/edges/0/label")).toEqual(
      Option.some({ collection: "edges", id: "draft->review" })
    )
    expect(Part.fromPointer(Toy)(example, "/nodes/review/after/0")).toEqual(
      Option.some({ collection: "nodes", id: "review" })
    )
    expect(Part.fromPointer(Toy)(example, "/nodes/nobody")).toEqual(Option.none())
    expect(Part.fromPointer(Toy)(example, "/title")).toEqual(Option.none())
  })

  it("keys a part as collection/id", () => {
    expect(Part.key({ collection: "nodes", id: "draft" })).toBe("nodes/draft")
    expect(Part.fromKey("nodes/draft")).toEqual(Option.some({ collection: "nodes", id: "draft" }))
  })
})

describe("Part.Id", () => {
  it("takes letters, digits, _ . and -, so # and >, which keys use, never occur", () => {
    expect(["a", "a-b", "2", "review_step", "1.2", "Überblick"].every(Schema.is(Part.Id))).toBe(true)
    expect(["", "#1", "a->b", "a>b", "review step", "-a"].some(Schema.is(Part.Id))).toBe(false)
  })
})

describe("Part.acyclic", () => {
  it("rejects a cycle through a parent field, with the loop in the message", () => {
    const input = { nodes: [], edges: [], groups: [{ id: "a", parent: "b" }, { id: "b", parent: "a" }] }
    const cycles = Diagram.problems(Toy)(input).filter((p) => p.code === "cycle")
    expect(cycles).toHaveLength(1)
    expect(cycles[0]?.message).toMatch(/a/)
  })

  it("reports every loop once, each at the part that closes it (Graph.findCycle gives one witness)", () => {
    const groups = [
      { id: "a", parent: "b" },
      { id: "b", parent: "a" },
      { id: "c", parent: "d" },
      { id: "d", parent: "e" },
      { id: "e", parent: "c" },
      { id: "f", parent: "a" }
    ]
    const cycles = Diagram.problems(Toy)({ nodes: [], edges: [], groups }).filter((p) => p.code === "cycle")
    expect(cycles.map((p) => [p.at, p.related, p.fix?.[0]?.path])).toEqual([
      ["/groups/b/parent", ["a", "b"], "/groups/b/parent"],
      ["/groups/e/parent", ["c", "d", "e"], "/groups/e/parent"]
    ])
  })
})

describe("Part.select", () => {
  it("selects parts by type, collection, id and field tests, in model order", () => {
    const select = Part.select(Toy)
    expect(select(example, { collection: "nodes", where: { group: { is: "work" } } }).map(Part.key)).toEqual([
      "nodes/draft",
      "nodes/review"
    ])
    expect(select(example, { ids: ["done", "work"] }).map(Part.key)).toEqual(["nodes/done", "groups/work"])
    expect(select(example, { type: "toy", collection: "edges" }).map(Part.key)).toEqual([
      "edges/draft->review",
      "edges/ship"
    ])
    expect(select(example, { type: "flowchart" })).toEqual([])
    // `role` and `state` narrow marks, so the model-level select ignores them.
    expect(select(example, { role: "edge" })).toHaveLength(7)
  })

  it("enforces Part.Test constraints, Object.hasOwn and empty class token filtering", () => {
    expect(Schema.is(Part.Test)({})).toBe(false)
    expect(Schema.is(Part.Test)({ eq: "blocked" })).toBe(false)
    expect(Schema.is(Part.Test)({ from: 5, to: 1 })).toBe(false)
    expect(Schema.is(Part.Test)({ from: Number.NaN })).toBe(false)
    expect(Schema.is(Part.Test)({ from: 1 })).toBe(true)
    expect(Schema.is(Part.Test)({ to: 5 })).toBe(true)
    expect(Schema.is(Part.Test)({ from: 1, to: 5 })).toBe(true)
    expect(Schema.is(Part.Select)({ role: "node" })).toBe(true)
    expect(Schema.is(Part.Select)({ role: "not-a-role" })).toBe(false)
    expect(Keys.picks({ class: "" }, "t", "c", "a", { class: "  x  " })).toBe(false)
    expect(Keys.picks({ class: "x" }, "t", "c", "a", { class: "  x  y " })).toBe(true)
    expect(Keys.picks({ where: { toString: { is: Object.prototype.toString } } }, "t", "c", "a", {})).toBe(false)
    expect(Keys.picks({ where: { n: { from: 0 } } }, "t", "c", "a", { n: Number.NaN })).toBe(false)
    expect(Keys.picks({ where: { n: { from: 0 } } }, "t", "c", "a", { n: Infinity })).toBe(false)
    expect(Keys.picks({ where: { n: {} } }, "t", "c", "a", { n: 1 })).toBe(false)
  })
})

describe("Part & Keys regressions", () => {
  it("handles Map/Set/Date/RegExp and cycles in isRec, isJson and same", () => {
    for (const nonPlain of [new Map([["a", 1]]), new Set([1]), new Date(0), /a/]) {
      expect(Keys.isRec(nonPlain)).toBe(false)
      expect(Keys.isJson(nonPlain)).toBe(false)
    }
    expect(Keys.isRec(Object.create(null))).toBe(true)
    expect(Keys.isJson(Number.NaN)).toBe(false)
    expect(Keys.isJson(Infinity)).toBe(false)
    expect(Keys.same(new Map([["a", 1]]), new Map([["a", 2]]))).toBe(false)
    expect(Keys.same(new Map([["a", 1]]), new Map([["a", 1]]))).toBe(true)
    expect(Keys.same(new Set([1]), new Set([2]))).toBe(false)
    expect(Keys.same(new Date(1), new Date(2))).toBe(false)
    expect(Keys.same(/a/g, /a/i)).toBe(false)
    const a: Record<string, unknown> = { x: 1 }
    const b: Record<string, unknown> = { x: 1 }
    a["self"] = a
    b["self"] = b
    expect(Keys.isJson(a)).toBe(false)
    expect(Keys.same(a, b)).toBe(true)
    b["x"] = 2
    expect(Keys.same(a, b)).toBe(false)
    expect(Keys.same({ toString: Object.prototype.toString }, {})).toBe(false)
  })

  it("enforces strict RFC 6901 pointers, duplicate tokens and empty labels", () => {
    expect(Keys.parsePointer("Xnodes/draft")).toBeUndefined()
    expect(Keys.parsePointer("/nodes/a~2")).toBeUndefined()
    expect(Keys.parsePointer("/nodes/a~")).toBeUndefined()
    expect(Keys.parsePointer("/~01")).toEqual(["~1"])
    expect(Part.fromIdPointer(Toy)(example, "Xnodes/draft")).toEqual(Option.none())
    expect(Part.fromIdPointer(Toy)(example, "/nodes/a~2")).toEqual(Option.none())
    expect(Part.fromIdPointer(Toy)(example, "/nodes/01")).toEqual(Option.none())
    expect(Part.fromIdPointer(Toy)(example, "/nodes/review/after/01")).toEqual(Option.none())
    expect(Part.toIdPointer(Toy)(example, "Xnodes/1")).toBe("Xnodes/1")
    expect(Part.toIdPointer(Toy)(example, "/nodes/01")).toBe("/nodes/01")
    const dup = { nodes: [{ id: "a" }, { id: "b" }, { id: "a" }], edges: [] }
    expect(Part.toIdPointer(Toy)(dup, "/nodes/2/label")).toBe("/nodes/2/label")
    const PieLike = Diagram.make(
      Schema.Struct({
        slices: Part.collection(Schema.Struct({ label: Schema.String }), { role: "item", id: "label" })
      }),
      {
        name: "pielike",
        drawing: () => Kernel.done(Scene.empty(0, 0)),
        guide: { use: "", avoid: "", example: { slices: [] } }
      }
    )
    const emptySlice = { slices: [{ label: "" }] }
    expect(Part.fromPointer(PieLike)(emptySlice, "/slices")).toEqual(Option.none())
    expect(Part.fromPointer(PieLike)(emptySlice, "/slices/")).toEqual(Option.some({ collection: "slices", id: "" }))
  })

  it("keeps Part.fromKey lossless on # in ids and empty ids while stripping mark suffixes", () => {
    expect(Part.fromKey("slices/C#")).toEqual(Option.some({ collection: "slices", id: "C#" }))
    expect(Part.fromKey("links/C#->Go")).toEqual(Option.some({ collection: "links", id: "C#->Go" }))
    expect(Part.fromKey("links/C#->Go#2#label")).toEqual(Option.some({ collection: "links", id: "C#->Go#2" }))
    expect(Part.fromKey("nodes/draft#label")).toEqual(Option.some({ collection: "nodes", id: "draft" }))
    expect(Part.fromKey("cards/#1#label")).toEqual(Option.some({ collection: "cards", id: "#1" }))
    expect(Part.fromKey("slices/")).toEqual(Option.some({ collection: "slices", id: "" }))
    expect(Part.fromKey("")).toEqual(Option.none())
    expect(Part.fromKey("/draft")).toEqual(Option.none())
    expect(Part.fromKey("nodes")).toEqual(Option.none())
    expect(Schema.is(Part.PartKey)("nodes/a")).toBe(true)
    expect(Schema.is(Part.PartKey)("nodes")).toBe(false)
    expect(Schema.is(Part.JsonPointer)("/a~0/b~1")).toBe(true)
    expect(Schema.is(Part.JsonPointer)("a/b")).toBe(false)
    expect(Schema.is(Part.JsonPointer)("/a~2")).toBe(false)
  })

  it("reads Schema.optional collections, Schema.Record refs, inherited optional, and ref JSON Schema descriptions", () => {
    const Node = Schema.Struct({
      name: Schema.String,
      parent: Schema.optionalKey(Part.ref("nodes")),
      meta: Schema.optionalKey(Schema.Struct({ target: Part.ref("nodes") })),
      links: Schema.optionalKey(Schema.Record(Schema.String, Part.ref("nodes"))),
      items: Schema.optionalKey(Schema.Array(Schema.Struct({ to: Part.ref(["nodes", "extras"]) })))
    })
    const Custom = Schema.Struct({
      nodes: Part.collection(Node, { role: "node", id: "name", value: ["x", "y"] }),
      extras: Schema.optional(Part.collection(Schema.Struct({ id: Schema.String }), { role: "item" }))
    }).check(Part.acyclic("nodes", "parent"))
    const cat = Part.catalog(Custom)
    expect(cat.collections.map((c) => [c.key, c.id, c.value])).toEqual([
      ["nodes", "name", ["x", "y"]],
      ["extras", "id", undefined]
    ])
    expect(cat.refs.map((r) => [r.at.join("."), r.optional])).toEqual([
      ["parent", true],
      ["meta.target", true],
      ["links.*", true],
      ["items.*.to", true]
    ])
    // Part.acyclic uses declared custom key `name` and ignores duplicate masking (first-wins).
    const cyclic = Schema.decodeUnknownResult(Custom)({
      nodes: [
        { name: "a", parent: "b" },
        { name: "b", parent: "a" },
        { name: "a", parent: "c" }
      ]
    })
    expect(Result.isFailure(cyclic)).toBe(true)
    // Part.ref emits target collection description in JSON Schema.
    expect(Schema.toJsonSchemaDocument(Part.ref(["nodes", "groups"])).schema).toMatchObject({
      type: "string",
      description: "Id of a part in nodes or groups"
    })
  })

  it("keeps descending antisymmetric and transitive across numbers and strings, and early-exits distance", () => {
    expect(Keys.descending([1], ["1"])).toBe(-Keys.descending(["1"], [1]))
    expect(Keys.descending([10], [2])).toBeLessThan(0)
    expect(Keys.descending([2], ["15"])).toBeLessThan(0)
    expect(Keys.descending([10], ["15"])).toBeLessThan(0)
    expect(Keys.distance("a".repeat(20_000), "b", 3)).toBe(4)
    expect(Keys.nearest("a".repeat(20_000), ["b", "c"], undefined, 3)).toBeUndefined()
    expect(Keys.errorMessage(new Error("boom"))).toBe("boom")
    expect(Keys.errorMessage(42)).toBe("42")
  })
})
