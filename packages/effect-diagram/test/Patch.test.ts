/**
 * Patch on the toy type, with two of the step-2 gates: an agent's operations are decoded before any of them applies,
 * and a deep remove unsets an optional reference while it removes the parts that must name the one that goes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import { Mindmap } from "effect-diagram/types/mindmap"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as PlainPatch from "../../doc/src/internal/model/patch.ts"
import { example, type Model, Toy } from "./toy.ts"

const blankDraw = () => Effect.succeed(Scene.empty(0, 0))

const decodeJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))

/** An agent's operations arrive as JSON text, so nothing has checked their form yet: read as JSON, not decoded. */
const agent = (text: string): Effect.Effect<Patch.Patch, Schema.SchemaError> =>
  Effect.map(decodeJson(text), (ops) => ops as Patch.Patch)

/** The example as a model arrives: encoded. */
const encoded = Schema.encodeEffect(Toy.schema)(example)

const problemsOf = (r: Result.Result<unknown, Problem.DiagramError>): ReadonlyArray<Problem.Problem> =>
  Result.isFailure(r) && "problems" in r.failure.reason ? r.failure.reason.problems : []

const lines = (patch: Patch.Patch): ReadonlyArray<string> => Array.map(patch, (op) => `${op.op} ${op.path}`)

const readMindmap = Schema.decodeResult(Schema.fromJsonString(Mindmap.schema))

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

  it.effect("applies a well-formed operation, and a failed one is a problem at its path", () =>
    Effect.gen(function*() {
      const found = problemsOf(Patch.applyUnknown(Toy)(yield* encoded, yield* agent(`[${first}]`)))
      expect(Array.map(found, (p) => [p.code, p.at])).toEqual([["wrong-value", "/nodes/nobody"]])
    }))

  it.effect("decodes every operation before any applies, so a malformed one changes nothing", () =>
    Effect.gen(function*() {
      for (const op of malformed) {
        const text = `[${first}, ${op}]`
        for (
          const r of [
            Patch.apply(Toy)(example, yield* agent(text)),
            Patch.applyUnknown(Toy)(yield* encoded, yield* agent(text))
          ]
        ) {
          const found = problemsOf(r)
          expect(Array.map(found, (p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
          expect(found[0]?.message).toMatch(/^the patch is not a list of RFC 6902 add, remove and replace operations: /)
        }
      }
      expect(problemsOf(Patch.apply(Toy)(example, yield* agent(`{ "op": "remove", "path": "/title" }`)))).toHaveLength(
        1
      )
    }))
})

describe("Patch.applyUnchecked", () => {
  // Two problems from checking: a second `draft`, and an edge whose end names no node.
  const encodedBroken = Effect.map(encoded, (input) => ({
    ...input,
    nodes: [...input.nodes, { id: "draft" }],
    edges: [{ from: "draft", to: "reveiw" }]
  }))

  it.effect("lands one fix on a document that does not check, and gives back one that need not check either", () =>
    Effect.gen(function*() {
      const broken = yield* encodedBroken
      const [renamed, retargeted] = Diagram.problems(Toy, broken)
      const once = Result.getOrThrow(Patch.applyUnchecked(Toy)(broken, renamed?.fix ?? []))
      expect(Part.valueAt(once, ["nodes", 3, "id"])).toBe("draft-2")
      expect(Array.map(Diagram.problems(Toy, once), (p) => [p.code, p.at])).toEqual([[
        "dangling-ref",
        "/edges/draft->reveiw/to"
      ]])
      const twice = Result.getOrThrow(Patch.applyUnchecked(Toy)(once, retargeted?.fix ?? []))
      expect(Result.getOrThrow(Diagram.check(Toy, twice)).edges).toEqual([{ from: "draft", to: "review" }])
      expect(broken.nodes).toHaveLength(4)
    }))

  it.effect("resolves each id-pointer against the document as the operations before it left it", () =>
    Effect.gen(function*() {
      const broken = yield* encodedBroken
      const added = Patch.applyUnchecked(Toy)(broken, [
        { op: "add", path: "/nodes/-", value: { id: "late" } },
        { op: "add", path: "/nodes/late/label", value: "Late" }
      ])
      expect(Result.map(added, (doc) => Part.valueAt(doc, ["nodes", 4]))).toEqual(
        Result.succeed({ id: "late", label: "Late" })
      )
    }))

  it.effect("fails at the path of the operation that does not apply, and gives back nothing of the patch", () =>
    Effect.gen(function*() {
      const broken = yield* encodedBroken
      const failed = Patch.applyUnchecked(Toy)(broken, [
        { op: "replace", path: "/title", value: "Kept?" },
        { op: "remove", path: "/nodes/nobody" }
      ])
      expect(Array.map(problemsOf(failed), (p) => [p.code, p.at])).toEqual([["wrong-value", "/nodes/nobody"]])
    }))
})

describe("Patch.fromLines", () => {
  const lined = (text: string, doc: unknown = example) => Patch.fromLines(Toy)(doc, text)
  const said = (r: ReturnType<typeof lined>) => Array.map(problemsOf(r), (p) => [p.code, p.at, p.message])

  it("puts a part in place of the one with its key, adds one, and takes one away by its key or its ends", () => {
    const text = "# notes are skipped\nreview \"Check\" group=work\n\nthanks\ndone -> thanks\n-draft -> review"
    expect(Result.getOrThrow(lined(text))).toEqual([
      { op: "replace", path: "/nodes/review", value: { id: "review", label: "Check", group: "work" } },
      { op: "add", path: "/nodes/-", value: { id: "thanks" } },
      { op: "add", path: "/edges/-", value: { from: "done", to: "thanks" } },
      { op: "remove", path: "/edges/draft->review" }
    ])
  })

  it("reads each line against the document as the lines before it leave it, one with no such list too", () => {
    const thrice = Result.getOrThrow(lined("thanks\nthanks \"Thank you\"\n-thanks"))
    expect(lines(thrice)).toEqual(["add /nodes/-", "replace /nodes/thanks", "remove /nodes/thanks"])
    expect(lines(Result.getOrThrow(lined("a\nb", {})))).toEqual(["add /nodes", "add /nodes/-", "add /nodes/-"])
  })

  it("fails at the first line that does not read, or that takes away a part that is not there", () => {
    expect(said(lined("thanks\ndone ->\nx y"))).toEqual([["syntax", "", "done ->: missing edge target after ->"]])
    expect(Array.map(said(lined("thanks\n-nobody")), ([code, at]) => [code, at])).toEqual([
      ["wrong-value", "/nodes/nobody"]
    ])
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

  it("deduplicates shared holder paths so sibling array items are never deleted", () => {
    const Pair = Schema.Struct({
      id: Part.Id,
      pairs: Schema.optionalKey(Schema.Array(Schema.Struct({ from: Part.ref("nodes"), to: Part.ref("nodes") })))
    })
    const D = Diagram.make(Schema.Struct({ nodes: Part.collection(Pair, { role: "node" }) }), {
      name: "pair",
      drawing: blankDraw,
      guide: { use: "", avoid: "", example: { nodes: [] } }
    })
    const m = {
      nodes: [
        { id: "a" },
        { id: "b" },
        { id: "holder", pairs: [{ from: "a", to: "a" }, { from: "b", to: "b" }] }
      ]
    }
    const patch = Patch.remove(D)(m, { collection: "nodes", id: "a" })
    expect(lines(patch)).toEqual(["remove /nodes/holder/pairs/0", "remove /nodes/a"])
    expect(Result.getOrThrow(Patch.apply(D)(m, patch))).toEqual({
      nodes: [{ id: "b" }, { id: "holder", pairs: [{ from: "b", to: "b" }] }]
    })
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
    const inv = Result.getOrThrow(Patch.invert(Toy)(example, patch))
    expect(Result.getOrThrow(Patch.apply(Toy)(after, inv))).toEqual(example)
    expect(Patch.diff(Toy)(example, example)).toEqual([])
  })

  it("tells a key every object inherits from one the model holds", () => {
    // As a file gives it: `__proto__` is a key of its own there.
    const named = (...keys: ReadonlyArray<string>): typeof Mindmap.schema.Type =>
      Result.getOrThrow(readMindmap(
        `{"nodes":[],"look":{"types":{${Array.join(Array.map(keys, (k) => `"${k}":{}`), ",")}}}}`
      ))
    for (const key of ["toString", "constructor", "__proto__"]) {
      const patch = Patch.diff(Mindmap)(named("a"), named("a", key))
      expect(patch).toEqual([{ op: "add", path: `/look/types/${key}`, value: {} }])
      const back = Patch.invert(Mindmap)(named("a", key), [{ op: "remove", path: `/look/types/${key}` }])
      expect(back).toEqual(Result.succeed(patch))
    }
  })

  it("fails instead of returning [] silently when inverting an invalid patch", () => {
    const failed = Patch.invert(Toy)(example, [{ op: "remove", path: "/nodes/nobody" }])
    expect(Array.map(problemsOf(failed), (p) => [p.code, p.at])).toEqual([["wrong-value", "/nodes/nobody"]])
  })

  it("treats a valid string root document as success, not an error", () => {
    expect(PlainPatch.apply([], "before", [{ op: "replace", path: "", value: "hello" }])).toMatchObject({
      success: { doc: "hello" }
    })
    const Str = Diagram.make(Schema.String, {
      name: "str",
      drawing: blankDraw,
      guide: { use: "", avoid: "", example: "init" }
    })
    expect(Result.getOrThrow(Patch.apply(Str)("before", [{ op: "replace", path: "", value: "hello" }]))).toBe("hello")
  })

  it("appends safely when an element is literally keyed '-'", () => {
    const D = Diagram.make(
      Schema.Struct({ items: Part.collection(Schema.Struct({ label: Schema.String }), { role: "item", id: "label" }) }),
      { name: "dash", drawing: blankDraw, guide: { use: "", avoid: "", example: { items: [] } } }
    )
    const before = { items: [{ label: "-" }, { label: "2" }] }
    const after = { items: [{ label: "-" }, { label: "2" }, { label: "end" }] }
    const patch = Patch.diff(D)(before, after)
    expect(Result.getOrThrow(Patch.apply(D)(before, patch))).toEqual(after)
  })

  it("writer keeps prior changes on a failed push instead of reverting doc", () => {
    const w = PlainPatch.writer([], { a: 1, b: 2 })
    expect(w.push({ op: "replace", path: ["a"], value: 9 })).toBe(true)
    expect(w.push({ op: "remove", path: "/missing" })).toBe(false)
    expect(w.doc()).toEqual({ a: 9, b: 2 })
    expect(w.out).toEqual([{ op: "replace", path: "/a", value: 9 }])
  })
})

describe("Patch.rename", () => {
  it("renames a part and every reference to it", () => {
    const patch = Patch.rename(Toy)(example, { collection: "nodes", id: "draft" }, "start")
    const renamed = Result.getOrThrow(Patch.apply(Toy)(example, patch))
    expect(Array.map(renamed.nodes, (n) => n.id)).toEqual(["start", "review", "done"])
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
    expect(Array.map(Result.getOrThrow(Patch.resolve(Toy)(model, patch)), (op) => op.path)).toEqual([
      "/nodes/2/label",
      "/nodes/1/label"
    ])
    expect(Array.map(problemsOf(Patch.resolve(Toy)(model, [{ op: "remove", path: "/nodes/z" }])), (p) => p.at)).toEqual(
      [
        "/nodes/z"
      ]
    )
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

describe("Patch.differ", () => {
  const d = Patch.differ(Toy)
  const renamed: Model = { ...example, title: "Reviewed" }

  it("is Effect's Differ over a type's models: patch(a, diff(a, b)) is b", () => {
    expect(d.patch(example, d.diff(example, renamed))).toEqual(renamed)
    expect(d.diff(example, example)).toEqual(d.empty)
    expect(d.combine(d.empty, d.diff(example, renamed))).toEqual(d.diff(example, renamed))
  })

  it("leaves the model as it was when a patch does not apply", () => {
    expect(d.patch(example, [{ op: "remove", path: "/nodes/nobody" }])).toBe(example)
  })
})

describe("Patch.rebase", () => {
  const label = (path: string): Patch.Operation => ({ op: "replace", path, value: "L" })
  const insert = (path: string): Patch.Operation => ({ op: "add", path, value: { id: "new" } })
  const remove = (path: string): Patch.Operation => ({ op: "remove", path })
  const paths = (patch: Option.Option<Patch.Patch>) => Option.map(patch, Array.map((op) => op.path))

  it("shifts a position past an insert or a removal before it", () => {
    expect(paths(Patch.rebase([label("/nodes/1/label")], [insert("/nodes/0")]))).toEqual(
      Option.some(["/nodes/2/label"])
    )
    expect(paths(Patch.rebase([label("/nodes/2/label")], [remove("/nodes/0")]))).toEqual(
      Option.some(["/nodes/1/label"])
    )
    expect(paths(Patch.rebase([label("/nodes/0/label")], [insert("/nodes/3")]))).toEqual(
      Option.some(["/nodes/0/label"])
    )
  })

  it("puts an insert at the place another insert took after it", () => {
    expect(paths(Patch.rebase([insert("/nodes/1")], [insert("/nodes/1")]))).toEqual(Option.some(["/nodes/2"]))
  })

  it("is none when what the patch reaches was removed or replaced", () => {
    expect(Patch.rebase([label("/nodes/1/label")], [remove("/nodes/1")])).toEqual(Option.none())
    expect(Patch.rebase([label("/nodes/1/label")], [{ op: "replace", path: "/nodes", value: [] }])).toEqual(
      Option.none()
    )
  })

  it("keeps an operation `fixed` names as written, and is data-last too", () => {
    const fixed = { fixed: (path: ReadonlyArray<string>) => path[1] === "1" }
    expect(paths(Patch.rebase([label("/nodes/1/label")], [remove("/nodes/1")], fixed))).toEqual(
      Option.some(["/nodes/1/label"])
    )
    expect(paths(Patch.rebase([insert("/nodes/0")])([label("/nodes/1/label")]))).toEqual(
      Option.some(["/nodes/2/label"])
    )
    expect(Patch.rebase([label("/title")], Patch.empty)).toEqual(Option.some([label("/title")]))
  })
})

describe("Patch.rebase and Patch.resolve agree on index tokens (B16)", () => {
  const label = (path: string): Patch.Operation => ({ op: "replace", path, value: "L" })
  const removeAt = (path: string): Patch.Operation => ({ op: "remove", path })
  const resolves = (path: string) => Result.isSuccess(Patch.resolve(Toy)(example, [label(path)]))
  const paths = (patch: Option.Option<Patch.Patch>) => Option.map(patch, Array.map((op) => op.path))

  it("reads `0` and `1` as indexes and `01` as none, both when resolving and when rebasing", () => {
    expect([resolves("/nodes/0/label"), resolves("/nodes/1/label"), resolves("/nodes/01/label")]).toEqual(
      [true, true, false]
    )
    expect(paths(Patch.rebase([label("/nodes/1/label")], [removeAt("/nodes/0")]))).toEqual(
      Option.some(["/nodes/0/label"])
    )
    expect(Patch.rebase([label("/nodes/0/label")], [removeAt("/nodes/0")])).toEqual(Option.none())
    // `01` names no index, so no change to the list moves it: kept as written, as `resolve` refuses it as written.
    expect(paths(Patch.rebase([label("/nodes/01/label")], [removeAt("/nodes/0")]))).toEqual(
      Option.some(["/nodes/01/label"])
    )
  })
})
