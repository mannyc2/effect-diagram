// A fix that is one edit is a JSON Patch operation, of the three Effect's JsonPatch applies (REWRITE.md at f57f40e5a, step 3, and
// its call 9): `Problem.set` writes an `add` at a record's key and a `replace` at a list's place, each at a JSON
// pointer, `Problem.remove` a `remove`, and an op outside the three fails to decode with the three listed. A problem's
// path stays text, from one formatter, `Problem.pathOf`.
import { describe, expect, it } from "@effect/vitest"
import { JsonPatch, Result, Schema } from "effect"
import { Problem } from "effect-diagram"

const strict = { errors: "all", onExcessProperty: "error" } as const

describe("a fix's edit", () => {
  it("is an add at a record's key and a replace at a list's place, at a JSON pointer", () => {
    expect(Problem.set(["columns", 0, "cards", 2, "priority"], "high")).toEqual({ op: "add", path: "/columns/0/cards/2/priority", value: "high" })
    expect(Problem.set(["edges", 1], { from: "a", to: "b" })).toEqual({ op: "replace", path: "/edges/1", value: { from: "a", to: "b" } })
    expect(Problem.remove(["services", 3, "in"])).toEqual({ op: "remove", path: "/services/3/in" })
    // A key with a slash or a tilde is escaped as RFC 6901 says, so an id with either names one key.
    expect(Problem.set(["layout", "at", "a/b~c"], { x: 1, y: 2 }).path).toBe("/layout/at/a~1b~0c")
    // A path a problem names in text is read into its steps first.
    expect(Problem.set("columns[0].cards[2].priority", "high")).toEqual(Problem.set(["columns", 0, "cards", 2, "priority"], "high"))
  })

  it("is applied by Effect's JsonPatch, a key it lacks added and one it has replaced", () => {
    const model = { columns: [{ cards: [{ title: "a" }, { title: "b", priority: "low" }] }] }
    const patched = JsonPatch.apply([Problem.set(["columns", 0, "cards", 0, "priority"], "high"), Problem.set(["columns", 0, "cards", 1, "priority"], "high")], model)
    expect(patched).toEqual({ columns: [{ cards: [{ title: "a", priority: "high" }, { title: "b", priority: "high" }] }] })
  })

  it("fails to decode an op outside Effect's three, with the three listed", () => {
    const decoded = Schema.decodeUnknownResult(Problem.Edit)({ op: "move", from: "/a", path: "/b" }, strict)
    expect(Result.isFailure(decoded)).toBe(true)
    const problems = Result.isFailure(decoded) ? Problem.fromIssue(decoded.failure.issue) : []
    expect(problems.map((problem) => problem.what).join(" ")).toBe(`Expected an edit whose op is "add", "remove" or "replace"`)
  })

  it("writes a path as text one way", () => {
    expect(Problem.pathOf(["columns", 0, "cards", 2, "priority"])).toBe("columns[0].cards[2].priority")
    expect(Problem.pathOf([])).toBe("")
    expect(Problem.stepsOf("columns[0].cards[2].priority")).toEqual(["columns", 0, "cards", 2, "priority"])
  })
})
