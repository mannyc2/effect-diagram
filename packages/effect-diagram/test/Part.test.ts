/** Part on the toy type: the catalog found through the Schema, by-id optics, id-pointers, ids, cycles and selectors. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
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
})
