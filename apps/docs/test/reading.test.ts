/**
 * A YAML text that does not read reports where, as the Mermaid path does: its one syntax problem carries the span of
 * the line Effect's YAML names, or inside a flow collection the character its flow offset counts to, and its message
 * leaves the place to the span. A text that parses but whose model does not decode keeps the decoder's message.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { read } from "../src/read.ts"

const problemOf = (text: string) => {
  const r = read("yaml", text, "pie")
  if (Result.isSuccess(r)) throw new Error(`reads: ${text}`)
  expect(r.failure).toHaveLength(1)
  return r.failure[0]
}

/** The spanned text, from its column to its end column on its line. */
const spanned = (text: string): string => {
  const p = problemOf(text)
  if (p?.span === undefined) throw new Error(`no span: ${text}`)
  expect(p.span.endLine).toBe(p.span.line)
  return String.slice(String.split(text, "\n")[p.span.line - 1] ?? "", p.span.column - 1, p.span.endColumn - 1)
}

describe("a YAML text that does not read", () => {
  it("spans the line Effect's YAML names, from its text to its end", () => {
    const text = "title: Pets\nslices:\n  - label: Dogs\n    value: 3\n  - label: Cats: x\n    value: 2"
    expect(problemOf(text)).toEqual({
      code: "syntax",
      severity: "error",
      at: "",
      message: "the YAML does not read: Invalid colon in plain scalar",
      span: { line: 5, column: 3, endLine: 5, endColumn: 19 }
    })
    expect(problemOf("a: 1\na: 2")?.span).toEqual({ line: 2, column: 1, endLine: 2, endColumn: 5 })
  })

  it("spans the character a flow collection's error counts to, on the line it is on", () => {
    const one = "title: Pets\nslices: [ {label: Dogs, value: 3}, {label Cats value 2 ]"
    expect(problemOf(one)?.message).toBe("the YAML does not read: Expected ','")
    expect(problemOf(one)?.span).toEqual({ line: 2, column: 56, endLine: 2, endColumn: 57 })
    expect(spanned("title: Pets\nslices:\n  - {label: Dogs, value: 3,\n     label: Cats}")).toBe("}")
    expect(problemOf("title: Pets\nslices:\n  - [1,\n    {b: 1 c: 2}]")?.span?.line).toBe(4)
    expect(spanned("title: Pets\nslices:\n  - [1,\n    {b: 1 c: 2}]")).toBe(":")
    // Comments inside the collection count as Effect's YAML counts them: not at all.
    expect(spanned("title: Pets\nslices: [1, # c\n  {b: 1 c: 2}]")).toBe(":")
    expect(spanned("title: Pets\nslices: [1,\n  # c\n  {b: 1 c: 2}]")).toBe(":")
  })

  it("spans the last of the fewest lines that fail alike when Effect's YAML names no place", () => {
    const tag = "title: Pets\nslices: !!set [a]"
    expect(problemOf(tag)?.message).toMatch(/^the YAML does not read: Unsupported YAML tag '!!set'/)
    expect(problemOf(tag)?.span).toEqual({ line: 2, column: 1, endLine: 2, endColumn: 18 })
    expect(problemOf("title: \"x\n  y\" z")?.span).toEqual({ line: 2, column: 3, endLine: 2, endColumn: 7 })
  })

  it("keeps the decoder's message, with no span, for YAML that parses into a model that does not decode", () => {
    const p = problemOf("title: 3\nslices: 4")
    expect(p?.span).toBeUndefined()
    expect(p?.message).toMatch(/^the YAML does not read: .*Expected string/s)
  })
})
