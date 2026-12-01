// A misspelt part, field or layout key fails to decode with the names listed, through Problem.fromIssue (REWRITE.md at f57f40e5a,
// step 2's gate). Schema drops a key it doesn't name unless a decode says otherwise, so a selector of `{ slise: true }`
// would select nothing and a layout's `directoin` would be read as no direction; decoded strictly, each is a problem
// at its path whose words list the keys of the record it was written in, and whose fix names the nearest of them.
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Part, Problem, Rule, Selector } from "effect-diagram"
import { Json, Yaml } from "effect-diagram/formats"
import * as Types from "effect-diagram/types"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** The problems a value has under a Schema decoded strictly. */
const problemsOf = <A>(schema: Schema.Codec<A>, value: unknown): ReadonlyArray<Problem.Problem> => {
  const decoded = Schema.decodeUnknownResult(schema)(value, strict)
  return Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue)
}

describe("Problem.fromIssue", () => {
  const parts = Part.fromSchema(Types.Pie.Model)

  it("lists a record's keys where a misspelt part was written, and names the nearest", () => {
    const [problem, ...rest] = problemsOf(Selector.schemaOf(parts), { slise: "Bought" })
    expect(rest).toEqual([])
    expect(problem).toMatchObject({ code: "unknown-key", severity: "error", path: "slise", fix: "Change the key to `\"slice\"`" })
    expect(problem?.what).toContain("`\"slice\"`")
    expect(problem?.what).toContain("`\"not\"`")
    const rule = problemsOf(Rule.schemaOf(parts), { select: "slice", set: { fil: "accent" } })
    expect(rule).toMatchObject([{ code: "unknown-key", path: "set.fil", fix: "Change the key to `\"fill\"`" }])
  })

  it("lists them, and names none, where no key is near", () => {
    const [problem] = problemsOf(Rule.schemaOf(parts), { select: "slice", set: { colour: "accent" } })
    expect(problem?.code).toBe("unknown-key")
    expect(problem?.fix).toMatch(/^Name one of `"grow"`, `"size"`/)
  })

  it("gives any other issue at its path, with the why and fix a caller says", () => {
    const about = { why: "The pie can't be drawn", fix: "Compare it with the pie's schema" }
    const decoded = Schema.decodeUnknownResult(Types.Pie.Model)({ slices: [{ label: "A", value: "many" }] }, strict)
    const problems = Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue, about)
    expect(problems).toMatchObject([{ code: "shape", path: "slices[0].value", ...about }])
    expect(problems[0]?.what).toMatch(/number/)
  })
})

describe("a data format decodes a model strictly", () => {
  it("fails a misspelt field with the record's fields listed, at its line", () => {
    const decoded = Yaml.reader("pie", Types.Pie.Model).decode("slices:\n  - label: Bought\n    valeu: 3\n")
    expect(Result.isFailure(decoded)).toBe(true)
    const problems = Result.isFailure(decoded) ? decoded.failure.problems : []
    const valeu = problems.find((problem) => problem.code === "unknown-key")
    expect(valeu).toMatchObject({ path: "slices[0].valeu", fix: "Change the key to `\"value\"`", at: { line: 3 } })
    expect(valeu?.what).toContain("`\"label\"`")
  })

  it("fails a misspelt layout key with the layout's keys listed", () => {
    const text = JSON.stringify({ title: "One", nodes: [{ id: "a", label: "A" }], edges: [], layout: { type: "flow", directoin: "down" } })
    const decoded = Json.reader("flowchart", Types.Flowchart.Model).decode(text)
    const problems = Result.isFailure(decoded) ? decoded.failure.problems : []
    expect(problems).toMatchObject([{ code: "unknown-key", path: "layout.directoin", fix: "Change the key to `\"direction\"`" }])
    expect(problems[0]?.what).toContain("`\"rankGap\"`")
  })
})
