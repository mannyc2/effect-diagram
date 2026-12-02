/**
 * Patch on the toy type, with two of the step-2 gates: an agent's operations are decoded before any of them applies,
 * and a deep remove unsets an optional reference while it removes the parts that must name the one that goes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { example, type Model, Toy } from "./toy.ts"

/** An agent's operations arrive as JSON text, so nothing has checked their form yet. */
const agent = (text: string): Patch.Patch => JSON.parse(text)

const problemsOf = (r: Result.Result<unknown, Problem.DiagramError>): ReadonlyArray<Problem.Problem> =>
  Result.isFailure(r) && "problems" in r.failure.reason ? r.failure.reason.problems : []

const lines = (patch: Patch.Patch): ReadonlyArray<string> => patch.map((op) => `${op.op} ${op.path}`)

describe("Patch.apply", () => {
  // Well formed, so only applying it fails, at its own path: what a second, malformed operation must preempt.
  const first = `{ "op": "remove", "path": "/nodes/nobody" }`
  const malformed = [
    `{ "op": "move", "from": "/nodes/0", "path": "/nodes/1" }`,
    `{ "op": "replace", "path": "/title" }`,
    `{ "op": "add", "value": 1 }`,
    `"remove /title"`,
    `null`
  ]

  it("applies a well-formed operation, and a failed one is a problem at its path", () => {
    const found = problemsOf(Patch.applyUnknown(Toy)(Schema.encodeSync(Toy)(example), agent(`[${first}]`)))
    expect(found.map((p) => [p.code, p.at])).toEqual([["wrong-value", "/nodes/nobody"]])
  })

  it("decodes every operation before any applies, so a malformed one changes nothing", () => {
    for (const op of malformed) {
      for (
        const r of [
          Patch.apply(Toy)(example, agent(`[${first}, ${op}]`)),
          Patch.applyUnknown(Toy)(Schema.encodeSync(Toy)(example), agent(`[${first}, ${op}]`))
        ]
      ) {
        const found = problemsOf(r)
        expect(found.map((p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
        expect(found[0]?.message).toMatch(/^the patch is not a list of RFC 6902 add, remove and replace operations: /)
      }
    }
    expect(problemsOf(Patch.apply(Toy)(example, agent(`{ "op": "remove", "path": "/title" }`)))).toHaveLength(1)
  })
})

describe("Patch.remove", () => {
  const model: Model = {
    nodes: [{ id: "a", group: "g" }, { id: "b", group: "g", after: ["a"] }],
    edges: [{ from: "a", to: "b" }, { id: "in", from: "a", to: "g" }],
    groups: [{ id: "g" }, { id: "h", parent: "g" }],
    notes: [
      { type: "text", id: "t", text: "on a", on: "a" },
      { type: "link", id: "l", href: "https://example.com", on: "a" }
    ]
  }

  it("unsets the optional references deep in the parts that stay, and removes the parts that must name it", () => {
    const patch = Patch.remove(Toy)(model, { collection: "groups", id: "g" })
    expect(lines(patch)).toEqual([
      "remove /nodes/b/group",
      "remove /nodes/a/group",
      "remove /groups/h/parent",
      "remove /groups/g",
      "remove /edges/in"
    ])
    expect(Result.getOrThrow(Patch.apply(Toy)(model, patch))).toEqual({
      nodes: [{ id: "a" }, { id: "b", after: ["a"] }],
      edges: [{ from: "a", to: "b" }],
      groups: [{ id: "h" }],
      notes: model.notes
    })
  })

  it("unsets a list item, and removes a part whose union member requires the reference", () => {
    const patch = Patch.remove(Toy)(model, { collection: "nodes", id: "a" })
    expect(Result.getOrThrow(Patch.apply(Toy)(model, patch))).toEqual({
      nodes: [{ id: "b", group: "g", after: [] }],
      edges: [],
      groups: model.groups,
      notes: [{ type: "text", id: "t", text: "on a" }]
    })
  })

  it("changes nothing for a part that is not there", () => {
    expect(Patch.remove(Toy)(model, { collection: "nodes", id: "nobody" })).toEqual([])
    expect(Patch.remove(Toy)(model, { collection: "nowhere", id: "a" })).toEqual([])
  })
})

describe("Patch.diff and Patch.invert", () => {
  it("match parts by id, so a reorder is a few operations, and the inverse undoes the patch", () => {
    const after: Model = {
      ...example,
      nodes: [{ id: "done" }, { id: "draft", label: "Draft", group: "work" }, {
        id: "review",
        label: "Check",
        group: "work",
        after: ["draft"]
      }]
    }
    const patch = Patch.diff(Toy)(example, after)
    expect(patch.length).toBeLessThanOrEqual(3)
    expect(Result.getOrThrow(Patch.apply(Toy)(example, patch))).toEqual(after)
    expect(Result.getOrThrow(Patch.apply(Toy)(after, Patch.invert(Toy)(example, patch)))).toEqual(example)
    expect(Patch.diff(Toy)(example, example)).toEqual([])
  })
})

describe("Patch.rename", () => {
  it("renames a part and every reference to it", () => {
    const patch = Patch.rename(Toy)(example, { collection: "nodes", id: "draft" }, "start")
    const renamed = Result.getOrThrow(Patch.apply(Toy)(example, patch))
    expect(renamed.nodes.map((n) => n.id)).toEqual(["start", "review", "done"])
    expect(renamed.nodes[1]?.after).toEqual(["start"])
    expect(renamed.edges[0]).toMatchObject({ from: "start", to: "review" })
    expect(renamed.notes?.[0]?.on).toBe("start")
  })
})

describe("Patch.resolve", () => {
  it("rewrites id-pointers to index paths, and an id wins over an index", () => {
    const model: Model = { nodes: [{ id: "x" }, { id: "y" }, { id: "1" }], edges: [] }
    const patch: Patch.Patch = [
      { op: "add", path: "/nodes/1/label", value: "One" },
      { op: "add", path: "/nodes/y/label", value: "Why" }
    ]
    expect(Result.getOrThrow(Patch.resolve(Toy)(model, patch)).map((op) => op.path)).toEqual([
      "/nodes/2/label",
      "/nodes/1/label"
    ])
    expect(problemsOf(Patch.resolve(Toy)(model, [{ op: "remove", path: "/nodes/z" }])).map((p) => p.at)).toEqual([
      "/nodes/z"
    ])
  })
})

describe("Patch.combine", () => {
  it("combines patches in order", () => {
    const a: Patch.Patch = [{ op: "remove", path: "/title" }]
    const b: Patch.Patch = [{ op: "add", path: "/title", value: "T" }]
    expect(Patch.combine(a, b)).toEqual([...a, ...b])
    expect(Patch.combine(b)(a)).toEqual([...a, ...b])
    expect(Patch.ReducerConcat.combineAll([a, Patch.empty, b])).toEqual([...a, ...b])
  })
})
