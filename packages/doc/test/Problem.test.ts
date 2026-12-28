/** Problem: the codes table is the single source, and a type's own codes are namespaced. */
import * as Problem from "@effect-diagram/doc/Problem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const isCode = Schema.is(Problem.CodeSchema)

describe("Problem.codes", () => {
  it("lists every built-in code once, each one the code Schema takes", () => {
    const codes = Array.map(Problem.codes, (c) => c.code)
    expect(codes).toHaveLength(36)
    expect(new Set(codes).size).toBe(codes.length)
    expect(new Set(Problem.CodeSchema.members[0].literals)).toEqual(new Set(codes))
    expect(Option.getOrUndefined(Array.findFirst(Problem.codes, (c) => c.code === "dangling-ref"))).toMatchObject({
      severity: "error"
    })
    expect(Option.getOrUndefined(Array.findFirst(Problem.codes, (c) => c.code === "dangling-ref"))?.fix).toBeTypeOf(
      "string"
    )
  })

  it("derives severityOf and make from the single codes table", () => {
    expect(Problem.severityOf("dangling-ref")).toBe("error")
    expect(Problem.severityOf("unknown-field")).toBe("warning")
    expect(Problem.severityOf("lossy")).toBe("info")
    expect(Problem.make("overlap", "/nodes/a", "overlaps")).toEqual({
      code: "overlap",
      severity: "warning",
      at: "/nodes/a",
      message: "overlaps"
    })
  })

  it("takes a type's own codes only namespaced", () => {
    expect(isCode("sequence/unbalanced-activation")).toBe(true)
    expect(isCode("unbalanced-activation")).toBe(false)
  })
})

describe("Problem.fixes", () => {
  it("collects every fix in order", () => {
    const at = (path: string): Problem.Problem => ({
      code: "dangling-ref",
      severity: "error",
      at: path,
      message: "names no part",
      fix: [{ op: "remove", path }]
    })
    const warning: Problem.Problem = { code: "overlap", severity: "warning", at: "", message: "overlaps" }
    expect(Problem.fixes([at("/a"), warning, at("/b")])).toEqual([
      { op: "remove", path: "/a" },
      { op: "remove", path: "/b" }
    ])
    expect(Problem.isError(warning)).toBe(false)
  })
})

describe("a DiagramError's problems", () => {
  const one = Problem.make("overlap", "/nodes/a", "overlaps")
  const two = Problem.make("dangling-ref", "/edges/0/to", "names no part")

  it("are those found, or, where a limit was passed, one that names it", () => {
    const { DiagramError, TooLarge, Unreadable } = Problem
    expect(new DiagramError({ reason: new Unreadable({ problems: [one, two] }) }).problems).toEqual([one, two])
    expect(Problem.invalid([two, one]).problems).toEqual([two, one])
    expect(new DiagramError({ reason: new TooLarge({ limit: "parts", max: 3, actual: 5 }) }).problems).toEqual([
      Problem.make("too-large", "", "5 parts, past the budget of 3", { expected: 3 })
    ])
  })

  it("are never none: a failure made of no problem says that something does not read", () => {
    expect(Array.map(Problem.invalid([]).problems, (p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
  })
})

describe("Problem.oneLine and Problem.summary", () => {
  const error: Problem.Problem = {
    code: "dangling-ref",
    severity: "error",
    at: "/edges/0/to",
    message: "names x\n  twice "
  }
  const warning: Problem.Problem = { code: "overlap", severity: "warning", at: "", message: "overlaps" }
  const info: Problem.Problem = { code: "wrapped", severity: "info", at: "", message: "wrapped" }

  it("says a problem on one line: code, place (`/` for the whole) and message, line breaks as `; `", () => {
    expect(Problem.oneLine(error)).toBe("dangling-ref at /edges/0/to: names x; twice")
    expect(Problem.oneLine(warning)).toBe("overlap at /: overlaps")
  })

  it("counts errors and warnings, not information, and names the first error, else the first warning", () => {
    expect(Problem.summary([])).toBe("no problems")
    expect(Problem.summary([info])).toBe("no problems")
    expect(Problem.summary([warning, info])).toBe("0 errors, 1 warning (first: overlap at /: overlaps)")
    expect(Problem.summary([warning, error, warning])).toBe(
      "1 error, 2 warnings (first: dangling-ref at /edges/0/to: names x; twice)"
    )
  })
})
