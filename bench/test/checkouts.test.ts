import { describe, expect, it } from "@effect/vitest"
import * as Result from "effect/Result"
import { checkoutsOf } from "../lib/checkouts.ts"

/** The checkouts named in `given`, or why not, for a benchmark in `/work/own`, which `/work/link` leads to as well. */
const read = (given: string) =>
  Result.getOrElse(
    checkoutsOf(given, "/work/own", (at) => at === "/work/link" ? "/work/own" : at),
    (why) => why
  )

describe("the checkouts a benchmark times beside its own", () => {
  it("are those named, in the order given: the order they are loaded in", () => {
    expect(read("before=/work/a,after=/work/b")).toEqual([["before", "/work/a"], ["after", "/work/b"]])
    expect(read("after=/work/b,before=/work/a")).toEqual([["after", "/work/b"], ["before", "/work/a"]])
    expect(read("")).toEqual([])
  })

  it("are never the one it runs in, whose copy of the packages is the first and fastest", () => {
    const refused =
      "after is the benchmark's own checkout, the first and fastest copy: name another checkout of its commit"
    expect(read("before=/work/a,after=/work/own")).toBe(refused)
    expect(read("before=/work/a,after=/work/link")).toBe(refused)
  })
})
