/**
 * What a document that does not check is told: each problem's place by id, its words, what was expected, and the fix
 * where one is safe. A fix is worked out by hand here, never landed: `Patch.test.ts` lands them.
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"
import { Toy } from "./toy.ts"

const problems = (input: object, reach?: number) =>
  Data.problems(Toy.schema, { nodes: [], edges: [], ...input }, { reach }).problems
/** The one problem of a document. */
const only = (found: ReadonlyArray<Problem.Problem>) => {
  expect(found).toHaveLength(1)
  return Option.getOrThrow(Array.head(found))
}
/** A fix as `op path = value`, one line each. */
const fixed = (problem: Problem.Problem) =>
  Array.map(
    problem.fix ?? [],
    (op) => `${op.op} ${op.path}${op.op === "remove" ? "" : ` = ${JSON.stringify(op.value)}`}`
  )

describe("a field no part has", () => {
  const names = ["id", "label", "group", "after"]
  const on = (node: object) => only(problems({ nodes: [{ id: "a", ...node }] }))

  it("is a warning with every field there is, and the document is read without it", () => {
    const input = { nodes: [{ id: "a", colour: "red" }], edges: [] }
    const { model, problems } = Data.problems(Toy.schema, input)
    expect(model).toEqual({ nodes: [{ id: "a" }], edges: [] })
    expect(problems).toEqual([{
      code: "unknown-field",
      severity: "warning",
      at: "/nodes/a/colour",
      message: "colour is not a field",
      expected: names
    }])
  })

  const near: ReadonlyArray<readonly [name: string, meant: string, why: string]> = [
    ["lable", "label", "two letters swapped"],
    ["labels", "label", "a letter too many"],
    ["grupp", "group", "two edits: a letter missing, one too many"],
    ["text", "label", "another word for it"],
    ["title", "label", "another word for it"]
  ]
  for (const [name, meant, why] of near) {
    it(`goes to the one that was meant: ${name}, ${why}`, () => {
      const problem = on({ [name]: "A" })
      expect(problem.message).toBe(`${name} is not a field; did you mean ${meant}?`)
      expect(problem.expected).toEqual(names)
      expect(fixed(problem)).toEqual([`remove /nodes/a/${name}`, `add /nodes/a/${meant} = "A"`])
      expect(problem.fix?.[1]?.description).toBe(`moves ${name} to ${meant}`)
    })
  }

  it("goes nowhere past two edits, where the field is set already, or where two say the same", () => {
    const stays = (node: object) => {
      const problem = on(node)
      expect(problem.message).toMatch(/ is not a field$/)
      expect(problem.fix).toBeUndefined()
    }
    stays({ gruppen: "A" })
    stays({ label: "A", lable: "B" })
    // An edge has no field `end`, and `to` is another word for it; a schema with both `to` and `target` has two.
    const Both = Schema.Struct({ to: Schema.optionalKey(Schema.String), target: Schema.optionalKey(Schema.String) })
    expect(only(Data.problems(Both, { end: "x" }).problems).fix).toBeUndefined()
  })

  it("is an error where the Schema refuses it", () => {
    // As a motion's spec does, whoever reads it: its check is of the input, before a key it doesn't know is dropped.
    const open = Schema.Struct({ a: Schema.optionalKey(Schema.String) })
    const read = Schema.decodeUnknownResult(open, { onExcessProperty: "error" })
    const known = Schema.makeFilter((input: unknown) =>
      Option.getOrUndefined(Option.map(Result.getFailure(read(input)), (e) => e.issue))
    )
    const { indexSignatures, propertySignatures } = open.ast
    const Closed = Schema.make<Schema.Codec<typeof open.Type>>(
      new SchemaAST.Objects(propertySignatures, indexSignatures, undefined, undefined, undefined, undefined, [known])
    )
    const { model, problems } = Data.problems(Schema.Struct({ in: Closed }), { in: { b: 1 }, c: 2 })
    expect(model).toBeUndefined()
    expect(Record.fromIterableWith(problems, (p) => [p.at, p.severity])).toEqual({ "/in/b": "error", "/c": "warning" })
  })
})

describe("a value that is none of the choices", () => {
  const Choices = Schema.Struct({
    size: Schema.optionalKey(Schema.Literals([1, 2])),
    shape: Schema.optionalKey(Schema.Literals(["box", "diamond", "cylinder"])),
    day: Schema.optionalKey(Schema.Literals(Array.makeBy(17, (i) => `day-${i + 1}`))),
    hour: Schema.optionalKey(Schema.Literals(Array.makeBy(16, (i) => `h${i + 1}`)))
  })
  const of = (input: object) => only(Data.problems(Choices, input).problems)

  it("is told them all, with the one that was meant as its fix: a misspelling, or another word for it", () => {
    expect(of({ shape: "dimond" })).toEqual({
      code: "wrong-value",
      severity: "error",
      at: "/shape",
      message: `"dimond" is not one of box, diamond, cylinder; the nearest is diamond`,
      expected: ["box", "diamond", "cylinder"],
      fix: [{ op: "replace", path: "/shape", value: "diamond", description: "replaces it with diamond" }]
    })
    expect(fixed(of({ shape: "database" }))).toEqual([`replace /shape = "cylinder"`])
    expect(fixed(of({ shape: "rect" }))).toEqual([`replace /shape = "box"`])
    expect(of({ shape: "star" })).toEqual({
      code: "wrong-value",
      severity: "error",
      at: "/shape",
      message: `"star" is not one of box, diamond, cylinder`,
      expected: ["box", "diamond", "cylinder"]
    })
  })

  it("is given the choice itself, a number for a number's text, and no guess for another kind of value", () => {
    expect(fixed(of({ size: "2" }))).toEqual(["replace /size = 2"])
    expect(of({ size: 3 })).toMatchObject({ message: "3 is not one of 1, 2", expected: ["1", "2"] })
    expect(of({ size: 3 }).fix).toBeUndefined()
  })

  it("names eight of more than sixteen, and expects them all", () => {
    const many = of({ day: "noon" })
    expect(many.message).toBe(
      `"noon" is not one of day-1, day-2, day-3, day-4, day-5, day-6, day-7, day-8 and 9 more`
    )
    expect(many.expected).toHaveLength(17)
    expect(of({ hour: "noon" }).message).toMatch(/, h15, h16$/)
  })

  it("is quoted whole up to eighty letters, its quotes among them, and its first seventy-nine past that", () => {
    const quoted = (letters: number) => of({ shape: String.repeat("z", letters) }).message
    expect(quoted(78)).toBe(`"${String.repeat("z", 78)}" is not one of box, diamond, cylinder`)
    expect(quoted(79)).toBe(`"${String.repeat("z", 78)}… is not one of box, diamond, cylinder`)
  })
})

describe("a part that says which kind it is", () => {
  it("is checked as that kind alone, by the field that tells", () => {
    const notes = (...notes: ReadonlyArray<object>) =>
      Array.map(problems({ nodes: [{ id: "a" }], notes }), (p) => [p.code, p.at, p.message])
    expect(notes({ type: "link", id: "n", on: "a" })).toEqual([
      ["missing-field", "/notes/n/href", "href is required"]
    ])
    expect(notes({ type: "text", id: "n", text: "t", href: "h" })).toEqual([
      ["unknown-field", "/notes/n/href", "href is not a field"]
    ])
    expect(notes({ type: "lnk", id: "n" })).toEqual([
      ["wrong-value", "/notes/n/type", `"lnk" is not one of text, link; the nearest is link`]
    ])
  })
})

describe("an id used twice", () => {
  const nodes = (...ids: ReadonlyArray<string>) => Array.map(ids, (id) => ({ id }))
  const renames = (input: object) =>
    Array.map(problems(input), (p) => {
      expect(p.code).toBe("duplicate-id")
      return [p.at, p.message, ...fixed(p)]
    })

  it("is each later part's fault, and each gets the first name with a number that nothing has", () => {
    expect(renames({ nodes: nodes("a", "b", "a", "a-2", "a") })).toEqual([
      ["/nodes/2", "nodes a is already used", `replace /nodes/2/id = "a-3"`],
      ["/nodes/4", "nodes a is already used", `replace /nodes/4/id = "a-4"`]
    ])
    expect(only(problems({ nodes: nodes("a", "a") })).fix?.[0]?.description).toBe("renames the later a to a-2")
  })

  it("is told by its place, which `#` marks where a part has that number for an id", () => {
    expect(renames({ nodes: nodes("2", "b", "b") })).toEqual([
      ["/nodes/#2", "nodes b is already used", `replace /nodes/#2/id = "b-2"`]
    ])
  })

  it("is one across the collections that one reference may name, and none across others", () => {
    // An edge's end is a node or a group; a note is neither.
    expect(renames({ nodes: nodes("a", "b", "b-2"), groups: nodes("b") })).toEqual([
      ["/groups/b", "groups b is already used in nodes", `replace /groups/b/id = "b-3"`]
    ])
    expect(problems({ nodes: nodes("a"), notes: [{ type: "text", id: "a", text: "" }] })).toEqual([])
  })

  it("is none for two lines between the same parts, which have no id", () => {
    const edge = { from: "a", to: "b" }
    expect(problems({ nodes: nodes("a", "b"), edges: [edge, edge] })).toEqual([])
  })
})

describe("a reference to no part", () => {
  const nodes = (...ids: ReadonlyArray<string>) => Array.map(ids, (id) => ({ id }))

  it("is told what it may name, and every id there is", () => {
    const input = { nodes: nodes("ana", "bo"), groups: nodes("team"), edges: [{ from: "ana", to: "zz" }] }
    expect(only(problems(input))).toEqual({
      code: "dangling-ref",
      severity: "error",
      at: "/edges/ana->zz/to",
      message: "to names zz, which is no part of nodes or groups",
      expected: ["ana", "bo", "team"],
      fix: [{ op: "remove", path: "/edges/ana->zz", description: "removes what must name zz" }]
    })
  })

  it("goes to the nearest id within a third of its letters, or within the reach it is given", () => {
    const edge = (to: string, reach?: number) =>
      fixed(only(problems({ nodes: nodes("draft", "review"), edges: [{ from: "draft", to }] }, reach)))
    // Six letters: two edits.
    expect(edge("rewiev")).toEqual([`replace /edges/draft->rewiev/to = "review"`])
    expect(edge("rexiex")).toEqual([`replace /edges/draft->rexiex/to = "review"`])
    expect(edge("xexiex")).toEqual(["remove /edges/draft->xexiex"])
    expect(edge("xexiex", 3)).toEqual([`replace /edges/draft->xexiex/to = "review"`])
    expect(edge("rewiew", 0)).toEqual(["remove /edges/draft->rewiew"])
  })

  it("goes to another part than the line's other end, where two are as near", () => {
    const line = (edge: object) => fixed(only(problems({ nodes: nodes("n1", "n2"), edges: [edge] })))
    expect(line({ from: "n1", to: "n3" })).toEqual([`replace /edges/n1->n3/to = "n2"`])
    expect(line({ from: "n2", to: "n3" })).toEqual([`replace /edges/n2->n3/to = "n1"`])
    expect(line({ from: "n3", to: "n1" })).toEqual([`replace /edges/n3->n1/from = "n2"`])
  })

  it("never goes to the part that holds it", () => {
    const after = (id: string, ...others: ReadonlyArray<string>) =>
      only(problems({ nodes: [{ id, after: ["step-3"] }, ...nodes(...others)] }))
    expect(fixed(after("step-1", "step-10"))).toEqual([`replace /nodes/step-1/after/0 = "step-10"`])
    expect(after("step-1", "other")).toMatchObject({ message: "after names step-3, which is no part of nodes" })
    expect(after("step-1", "other").expected).toEqual(["other"])
  })

  it("is taken away alone where it may be left out, and with what must have it where not", () => {
    const gone = (input: object) => {
      const [op] = only(problems({ nodes: nodes("a"), ...input })).fix ?? []
      return `${op?.op} ${op?.path}: ${op?.description}`
    }
    expect(gone({ nodes: [{ id: "a", group: "zz" }] })).toBe("remove /nodes/a/group: unsets the reference to zz")
    expect(gone({ nodes: [{ id: "a", after: ["zz"] }] })).toBe("remove /nodes/a/after/0: unsets the reference to zz")
    // A text note may stand anywhere; a link must be on a node.
    expect(gone({ notes: [{ type: "text", id: "n", text: "", on: "zz" }] })).toBe(
      "remove /notes/n/on: unsets the reference to zz"
    )
    expect(gone({ notes: [{ type: "link", id: "n", href: "h", on: "zz" }] })).toBe(
      "remove /notes/n: removes what must name zz"
    )
  })

  it("takes the smallest thing that holds it: a list's entry, not the list's part", () => {
    const Tour = Schema.Struct({
      stops: Part.collection(
        Schema.Struct({ id: Part.Id, legs: Schema.Array(Schema.Struct({ by: Schema.String, to: Part.ref("stops") })) }),
        { role: "node" }
      )
    })
    const stops = [{ id: "a", legs: [{ by: "bus", to: "a" }, { by: "foot", to: "zz" }] }]
    expect(only(Data.problems(Tour, { stops }).problems)).toMatchObject({
      at: "/stops/a/legs/1/to",
      message: "legs.to names zz, which is no part of stops",
      fix: [{ op: "remove", path: "/stops/a/legs/1" }]
    })
  })

  it("expects the twenty nearest of more ids, the nearest first and ties as they come", () => {
    // `x` k times is 12 − k edits from this name for k up to 11, one for 12, and one more for each past that.
    const name = `y${String.repeat("x", 11)}`
    const ids = Array.makeBy(25, (i) => String.repeat("x", i + 1))
    expect(only(problems({ nodes: nodes(...ids), edges: [{ from: "x", to: name }] })).expected).toEqual(
      Array.flatMap(Array.makeBy(10, (i) => i), (i) => [String.repeat("x", 11 - i), String.repeat("x", 12 + i)])
    )
  })
})

describe("a key that holds nothing", () => {
  it("is a key left out, whether its field may be left out or not", () => {
    expect(Data.problems(Toy.schema, {
      title: undefined,
      nodes: [{ id: "a", label: undefined }],
      edges: []
    })).toEqual({ model: { nodes: [{ id: "a" }], edges: [] }, problems: [] })
    expect(only(problems({ edges: [{ from: "a", to: undefined }], nodes: [{ id: "a" }] }))).toMatchObject({
      code: "missing-field",
      at: "/edges/#0/to"
    })
    // One that may hold it keeps it.
    const May = Schema.Struct({ a: Schema.optional(Schema.String) })
    expect(Data.problems(May, { a: undefined }).model).toStrictEqual({ a: undefined })
  })
})

describe("a check of the whole model", () => {
  const checked = (annotations: Record<string, unknown>) => {
    const check = Schema.makeFilter(() => ({ path: ["a"], issue: new SchemaIssue.InvalidValue(annotations) }))
    return only(Data.problems(Schema.Struct({ a: Schema.String }).check(check), { a: "x" }).problems)
  }

  it("is told by its own code, words, parts and fix", () => {
    const fix = [{ op: "remove", path: "/a" }]
    const said = checked({
      message: "a is taken",
      "diagram/code": "rows/taken",
      "diagram/related": ["b"],
      "diagram/fix": fix
    })
    expect(said).toEqual({
      code: "rows/taken",
      severity: "error",
      at: "/a",
      message: "a is taken",
      related: ["b"],
      fix
    })
  })

  it("is a wrong value where its code is none, and has no fix where that is no patch", () => {
    const said = checked({ message: "no", "diagram/code": "taken", "diagram/related": "b", "diagram/fix": "remove" })
    expect(said).toEqual({ code: "wrong-value", severity: "error", at: "/a", message: "no" })
  })
})

describe("how many parts a document may hold", () => {
  const input = { nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "zz" }] }
  const budget = (maxParts: number) => ({ budget: { maxParts } })

  it("counts every collection's parts, and past the cap tells only that", () => {
    const { model, problems } = Data.problems(Toy.schema, input, budget(2))
    expect(model).toBeUndefined()
    expect(only(problems)).toMatchObject({ code: "too-large", severity: "error" })
    expect(Array.map(Data.problems(Toy.schema, input, budget(3)).problems, (p) => p.code)).toEqual(["dangling-ref"])
  })

  it("fails a reader that stops there, with the count and the cap", () => {
    const inspect = (maxParts: number) => Data.inspect(Toy.schema, input, { ...budget(maxParts), reach: 2 })
    const reason = (r: Result.Result<unknown, Problem.DiagramError>) => Result.isFailure(r) && r.failure.reason
    for (const why of [reason(inspect(2)), reason(Data.check(Toy.schema, input, budget(2)))]) {
      expect(why).toMatchObject({ limit: "parts", max: 2, actual: 3 })
    }
    expect(fixed(only(Result.getOrThrow(inspect(3)).problems))).toEqual([`replace /edges/a->zz/to = "b"`])
  })
})
