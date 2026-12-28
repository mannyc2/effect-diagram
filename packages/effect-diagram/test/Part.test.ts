/** Part on the toy type: the catalog found through the Schema, by-id optics, id-pointers, ids, cycles and selectors. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Keys from "../../doc/src/internal/model/keys.ts"
import { example, Toy } from "./toy.ts"

/** A native `Date` at `ms`, as a model may hold one. */
const date = (ms: number): Date => DateTime.toDateUtc(DateTime.makeUnsafe(ms))

describe("Part.catalog", () => {
  it("finds every collection and every reference site through the Schema", () => {
    const cat = Part.catalog(Toy.schema)
    expect(cat).toEqual(Toy.catalog)
    expect(Array.map(cat.collections, (c) => `${c.key} ${c.role} ${c.id} ${c.label ?? "-"} ${c.order}`)).toEqual([
      "nodes node id label true",
      "edges edge id label false",
      "groups group id label false",
      "notes note id - false"
    ])
    expect(
      Array.map(
        cat.refs,
        (r) =>
          `${r.from}.${Array.join(r.at, ".")} -> ${Array.join(r.to, "|")} ${r.end ?? "-"} ${r.parent} ${r.optional}`
      )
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
    expect(Array.map(next.nodes, (n) => n.label)).toEqual(["Draft", "Check", undefined])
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

const isId = Schema.is(Part.Id)

describe("Part.Id", () => {
  it("takes letters, digits, _ . and -, so # and >, which keys use, never occur", () => {
    expect(Array.every(["a", "a-b", "2", "review_step", "1.2", "Überblick"], isId)).toBe(true)
    expect(Array.some(["", "#1", "a->b", "a>b", "review step", "-a"], isId)).toBe(false)
  })
})

describe("Part.acyclic", () => {
  it("rejects a cycle through a parent field, with the loop in the message", () => {
    const input = { nodes: [], edges: [], groups: [{ id: "a", parent: "b" }, { id: "b", parent: "a" }] }
    const cycles = Array.filter(Diagram.problems(Toy, input), (p) => p.code === "cycle")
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
    const cycles = Array.filter(Diagram.problems(Toy, { nodes: [], edges: [], groups }), (p) => p.code === "cycle")
    expect(Array.map(cycles, (p) => [p.at, p.related, p.fix?.[0]?.path])).toEqual([
      ["/groups/b/parent", ["a", "b"], "/groups/b/parent"],
      ["/groups/e/parent", ["c", "d", "e"], "/groups/e/parent"]
    ])
  })
})

const isTest = Schema.is(Part.Test)
const isSelect = Schema.is(Part.Select)

describe("Part.select", () => {
  it("selects parts by type, collection, id and field tests, in model order", () => {
    const select = Part.select(Toy)
    expect(Array.map(select(example, { collection: "nodes", where: { group: { is: "work" } } }), Part.key)).toEqual([
      "nodes/draft",
      "nodes/review"
    ])
    expect(Array.map(select(example, { ids: ["done", "work"] }), Part.key)).toEqual(["nodes/done", "groups/work"])
    expect(Array.map(select(example, { type: "toy", collection: "edges" }), Part.key)).toEqual([
      "edges/draft->review",
      "edges/ship"
    ])
    expect(select(example, { type: "flowchart" })).toEqual([])
    // `role` and `state` narrow marks, so the model-level select ignores them.
    expect(select(example, { role: "edge" })).toHaveLength(7)
  })

  it("enforces Part.Test constraints, Object.hasOwn and empty class token filtering", () => {
    expect(isTest({})).toBe(false)
    expect(isTest({ eq: "blocked" })).toBe(false)
    expect(isTest({ from: 5, to: 1 })).toBe(false)
    expect(isTest({ from: Number.NaN })).toBe(false)
    expect(isTest({ from: 1 })).toBe(true)
    expect(isTest({ to: 5 })).toBe(true)
    expect(isTest({ from: 1, to: 5 })).toBe(true)
    expect(isSelect({ role: "node" })).toBe(true)
    expect(isSelect({ role: "not-a-role" })).toBe(false)
    expect(Keys.picks({ class: "" }, "t", "c", "a", { class: "  x  " })).toBe(false)
    expect(Keys.picks({ class: "x" }, "t", "c", "a", { class: "  x  y " })).toBe(true)
    // pattern-exception: PAT-04 — the value under test is the inherited native method itself, never called (no Effect form: binding or wrapping it makes another value)
    // oxlint-disable-next-line typescript/unbound-method
    expect(Keys.picks({ where: { toString: { is: Object.prototype.toString } } }, "t", "c", "a", {})).toBe(false)
    expect(Keys.picks({ where: { n: { from: 0 } } }, "t", "c", "a", { n: Number.NaN })).toBe(false)
    expect(Keys.picks({ where: { n: { from: 0 } } }, "t", "c", "a", { n: Infinity })).toBe(false)
    expect(Keys.picks({ where: { n: {} } }, "t", "c", "a", { n: 1 })).toBe(false)
  })
})

const isPartKey = Schema.is(Part.PartKey)
const isJsonPointer = Schema.is(Part.JsonPointer)

describe("Part & Keys regressions", () => {
  it("handles Map/Set/Date/RegExp and cycles in isRec, isJson and same", () => {
    for (const nonPlain of [new Map([["a", 1]]), new Set([1]), date(0), /a/]) {
      expect(Keys.isRec(nonPlain)).toBe(false)
      expect(Keys.isJson(nonPlain)).toBe(false)
    }
    expect(Keys.isRec(Object.create(null))).toBe(true)
    expect(Keys.isJson(Number.NaN)).toBe(false)
    expect(Keys.isJson(Infinity)).toBe(false)
    expect(Keys.same(new Map([["a", 1]]), new Map([["a", 2]]))).toBe(false)
    expect(Keys.same(new Map([["a", 1]]), new Map([["a", 1]]))).toBe(true)
    expect(Keys.same(new Set([1]), new Set([2]))).toBe(false)
    expect(Keys.same(date(1), date(2))).toBe(false)
    expect(Keys.same(/a/g, /a/i)).toBe(false)
    const a: Record<string, unknown> = { x: 1 }
    const b: Record<string, unknown> = { x: 1 }
    a["self"] = a
    b["self"] = b
    expect(Keys.isJson(a)).toBe(false)
    expect(Keys.same(a, b)).toBe(true)
    b["x"] = 2
    expect(Keys.same(a, b)).toBe(false)
    // pattern-exception: PAT-04 — the value under test is the inherited native method itself, never called (no Effect form: binding or wrapping it makes another value)
    // oxlint-disable-next-line typescript/unbound-method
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
        drawing: () => Effect.succeed(Scene.empty(0, 0)),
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
    expect(isPartKey("nodes/a")).toBe(true)
    expect(isPartKey("nodes")).toBe(false)
    expect(isJsonPointer("/a~0/b~1")).toBe(true)
    expect(isJsonPointer("a/b")).toBe(false)
    expect(isJsonPointer("/a~2")).toBe(false)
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
    expect(Array.map(cat.collections, (c) => [c.key, c.id, c.value])).toEqual([
      ["nodes", "name", ["x", "y"]],
      ["extras", "id", undefined]
    ])
    expect(Array.map(cat.refs, (r) => [Array.join(r.at, "."), r.optional])).toEqual([
      ["parent", true],
      ["meta.target", true],
      ["links.*", true],
      ["items.*.to", true]
    ])
    // Part.acyclic uses declared custom key `name` and ignores duplicate masking (first-wins).
    const cyclic = Schema.decodeResult(Custom)({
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
    expect(Keys.distance(String.repeat("a", 20_000), "b", 3)).toBe(4)
    expect(Keys.suggest(String.repeat("a", 20_000), ["b", "c"], { most: 3 })).toEqual(Option.none())
    expect(Keys.errorMessage(new Error("boom"))).toBe("boom")
    expect(Keys.errorMessage(42)).toBe("42")
  })

  it("finds near names within so many letters read, and reads none of an id whose length alone is too far", () => {
    const found = (reads: number, ids: ReadonlyArray<string>) =>
      Option.getOrUndefined(Keys.finder(1, 100, reads)("ac", ids))
    // ab is one edit from ac, so what comes after it is nearer only as ac itself: a thousand letters are not.
    const long = String.repeat("a", 1_000)
    expect(found(2, ["ab", long, long])).toEqual(["ab"])
    // cd may be ac by its length, so its two letters are read after the two of ab.
    expect(found(4, ["ab", "cd"])).toEqual(["ab"])
    expect(found(3, ["ab", "cd"])).toBeUndefined()
  })
})

describe("Part keys, mark ids and id-pointers as text", () => {
  const decode = <A>(codec: Schema.Codec<A, string>) => (text: string) => Schema.decodeOption(codec)(text)
  const encode = <A>(codec: Schema.Codec<A, string>) => (value: A) => Schema.encodeOption(codec)(value)

  it("reads a part key: the collection before the first `/`, the id all after it", () => {
    const key = decode(Part.PartKeyFromString)
    expect(key("nodes/review")).toEqual(Option.some({ collection: "nodes", id: "review" }))
    expect(key("files/a/b")).toEqual(Option.some({ collection: "files", id: "a/b" }))
    expect(key("/review")).toEqual(Option.none())
    expect(key("review")).toEqual(Option.none())
    expect(encode(Part.PartKeyFromString)({ collection: "files", id: "a/b" })).toEqual(Option.some("files/a/b"))
    expect(encode(Part.PartKeyFromString)({ collection: "a/b", id: "c" })).toEqual(Option.none())
    expect(Part.key({ collection: "nodes", id: "review" })).toBe("nodes/review")
  })

  it("reads a mark id's roles and never a part of its key, and writes it back the same", () => {
    const mark = decode(Part.MarkIdFromString)
    const cases = [
      ["nodes/review", { collection: "nodes", id: "review", roles: [] }],
      ["nodes/review#label", { collection: "nodes", id: "review", roles: ["label"] }],
      ["edges/a->b#2#head0", { collection: "edges", id: "a->b#2", roles: ["head0"] }],
      ["nodes/n#0.1.2#bit-1", { collection: "nodes", id: "n", roles: ["0.1.2", "bit-1"] }],
      ["nodes/C#", { collection: "nodes", id: "C#", roles: [] }],
      ["edges/C#->Go", { collection: "edges", id: "C#->Go", roles: [] }],
      ["steps/#1#label", { collection: "steps", id: "#1", roles: ["label"] }]
    ] as const
    for (const [text, parsed] of cases) {
      expect(mark(text)).toEqual(Option.some(parsed))
      expect(Part.parseMarkId(text)).toEqual(Option.some(parsed))
      expect(Part.fromKey(text)).toEqual(Option.some({ collection: parsed.collection, id: parsed.id }))
      expect(encode(Part.MarkIdFromString)(parsed)).toEqual(Option.some(text))
      expect(Part.markId(parsed, ...parsed.roles)).toBe(text)
    }
    expect(mark("review#label")).toEqual(Option.none())
    // An id that ends in a role would read back as another mark: it is refused, not written.
    expect(encode(Part.MarkIdFromString)({ collection: "nodes", id: "a#label", roles: [] })).toEqual(Option.none())
    expect(encode(Part.MarkIdFromString)({ collection: "nodes", id: "a", roles: ["Label"] })).toEqual(Option.none())
  })

  it("reads an id-pointer's tokens unescaped, and only a strict RFC 6901 pointer", () => {
    const tokens = decode(Part.IdPointerFromString)
    expect(tokens("/nodes/a~1b/label")).toEqual(Option.some(["nodes", "a/b", "label"]))
    expect(tokens("")).toEqual(Option.some([]))
    expect(tokens("nodes/a")).toEqual(Option.none())
    expect(tokens("/nodes/a~2")).toEqual(Option.none())
    expect(encode(Part.IdPointerFromString)(["nodes", "a/b", "~"])).toEqual(Option.some("/nodes/a~1b/~0"))
  })

  it("has one index test, which every pointer reader shares (B16)", () => {
    expect(Array.map(["0", "1", "10", "01", "00", "-1", "1.0", ""], Part.isIndex)).toEqual(
      [true, true, true, false, false, false, false, false]
    )
    expect(Keys.isIndex).toBe(Part.isIndex)
  })
})

describe("Part references by part", () => {
  const catalog = Toy.catalog
  const has = (model: typeof example) => (part: Part.Ref) =>
    Part.indexOf(Toy.collections, model, part.collection, part.id) >= 0

  it("reads a collection's references, those in a field, and what holds its parts", () => {
    expect(Array.map(Part.refsFrom(catalog, "edges"), (r) => r.end)).toEqual(["from", "to"])
    expect(Array.map(Part.fieldRefs(catalog, "nodes"), (r) => r.field)).toEqual(["group"])
    expect(Option.map(Part.parentRef(catalog, "nodes"), (r) => r.field)).toEqual(Option.some("group"))
    expect(Option.map(Part.parentRef(catalog, "groups", "groups"), (r) => r.field)).toEqual(Option.some("parent"))
    expect(Part.parentRef(catalog, "nodes", "nodes")).toEqual(Option.none())
    expect(Part.parentRef(catalog, "edges")).toEqual(Option.none())
  })

  it("resolves a reference's value in the first collection it may name that holds it", () => {
    const [from] = Part.refsFrom(catalog, "edges")
    expect(from).toBeDefined()
    if (from === undefined) return
    expect(Part.resolveRef(from, "work", has(example))).toEqual(Option.some({ collection: "groups", id: "work" }))
    expect(Part.resolveRef(from, "draft", has(example))).toEqual(Option.some({ collection: "nodes", id: "draft" }))
    expect(Part.resolveRef(from, "nobody", has(example))).toEqual(Option.none())
  })
})
