/** Problem: the codes table is the single source, and a type's own codes are namespaced. */
import { describe, expect, it } from "@effect/vitest"
import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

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
    expect(Schema.is(Problem.CodeSchema)("sequence/unbalanced-activation")).toBe(true)
    expect(Schema.is(Problem.CodeSchema)("unbalanced-activation")).toBe(false)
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
