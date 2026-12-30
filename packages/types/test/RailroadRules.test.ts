/**
 * A grammar's rules in each of Mermaid's four notations: what each sign makes of a definition, how a definition is
 * written back in that notation, and where a rule that does not read is wrong.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Railroad } from "@effect-diagram/types/types/railroad"
import { mermaid } from "@effect-diagram/types/types/railroad/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Railroad, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Node = Railroad["rules"][number]["definition"]
const text = (value: string): Node => ({ type: "terminal", value })
const name = (n: string): Node => ({ type: "nonterminal", name: n })
const words = (said: string): Node => ({ type: "special", text: said })
const all = (...elements: ReadonlyArray<Node>): Node => ({ type: "sequence", elements })
const one = (...alternatives: ReadonlyArray<Node>): Node => ({ type: "choice", alternatives })
const maybe = (element: Node): Node => ({ type: "optional", element })
const times = (element: Node, min: number, max?: number): Node => ({
  type: "repetition",
  element,
  min,
  ...(max !== undefined && { max })
})
const a = text("a")
const b = name("b")
const c = text("c")

type Notation = NonNullable<Railroad["notation"]>
type Case = readonly [definition: string, node: Node, written?: string]
const NOTATIONS: Readonly<Record<Notation, readonly [keyword: string, is: string, cases: ReadonlyArray<Case>]>> = {
  ebnf: ["railroad-ebnf-beta", "=", [
    ["\"a\"", a],
    ["'a'", a, "\"a\""],
    ["b", b],
    ["? any sign ?", words("any sign")],
    ["\"a\" b", all(a, b)],
    ["\"a\", b", all(a, b), "\"a\" b"],
    ["\"a\" | b | \"c\"", one(a, b, c)],
    ["\"a\" b | \"c\"", one(all(a, b), c)],
    ["( \"a\" | b ) \"c\"", all(one(a, b), c)],
    ["( \"a\" )", a, "\"a\""],
    ["[ b ]", maybe(b)],
    ["b?", maybe(b), "[ b ]"],
    ["{ b }", times(b, 0)],
    ["b*", times(b, 0), "{ b }"],
    ["b+", times(b, 1)],
    ["( \"a\" b )+", times(all(a, b), 1)],
    ["( \"a\" | b )+", times(one(a, b), 1)],
    ["[ b ]+", times(maybe(b), 1)],
    ["b?+", times(maybe(b), 1), "[ b ]+"],
    ["b - \"c\"", all(b, text("-"), c), "b \"-\" \"c\""],
    ["(* one *) \"a\" /* two */", a, "\"a\""]
  ]],
  abnf: ["railroad-abnf-beta", "=", [
    ["\"a\"", a],
    ["%x41-5A", text("%x41-5A")],
    ["%d13.10", text("%d13.10")],
    ["\"a\" b", all(a, b)],
    ["\"a\" / b", one(a, b)],
    ["[ b ]", maybe(b)],
    ["*b", times(b, 0)],
    ["1*b", times(b, 1)],
    ["2*5b", times(b, 2, 5)],
    ["*5b", times(b, 0, 5)],
    ["3b", times(b, 3, 3)],
    ["*1b", maybe(b), "[ b ]"],
    ["1*( \"a\" / b )", times(one(a, b), 1)],
    ["2( \"a\" b )", times(all(a, b), 2, 2)]
  ]],
  peg: ["railroad-peg-beta", "<-", [
    ["\"a\"", a],
    ["\"a\" b", all(a, b)],
    ["\"a\" / b", one(a, b)],
    ["b?", maybe(b)],
    ["b*", times(b, 0)],
    ["b+", times(b, 1)],
    ["( \"a\" b )?", maybe(all(a, b))],
    ["( \"a\" / b )*", times(one(a, b), 0)],
    ["!b", words("!b")],
    ["&\"a\"", words("&\"a\"")],
    [".", words(".")],
    ["!b .", all(words("!b"), words("."))]
  ]],
  railroad: ["railroad-beta", "=", [
    ["terminal(\"a\")", a],
    ["nonterminal(\"b\")", b],
    ["special(\"any sign\")", words("any sign")],
    ["sequence(terminal(\"a\"), nonterminal(\"b\"))", all(a, b)],
    ["sequence(terminal(\"a\"))", a, "terminal(\"a\")"],
    ["choice(terminal(\"a\"), nonterminal(\"b\"))", one(a, b)],
    ["choice(terminal(\"a\"))", a, "terminal(\"a\")"],
    ["optional(nonterminal(\"b\"))", maybe(b)],
    ["zeroOrMore(nonterminal(\"b\"))", times(b, 0)],
    ["oneOrMore(sequence(terminal(\"a\"), nonterminal(\"b\")))", times(all(a, b), 1)]
  ]]
}

for (const notation of ["ebnf", "abnf", "peg", "railroad"] as const) {
  const [keyword, is, cases] = NOTATIONS[notation]
  describe(`a definition in ${keyword}`, () => {
    for (const [definition, node, written = definition] of cases) {
      it(`${definition} is read as it says, and written so that it reads the same`, () => {
        const model: Railroad = { notation, rules: [{ id: "x", name: "x", definition: node }] }
        expect(read(`${keyword}\nx ${is} ${definition} ;`)).toEqual({ model, problems: [] })
        const { problems, text } = write(model)
        expect([lines(text), problems]).toEqual([[keyword, `x ${is} ${written} ;`], []])
      })
    }
  })
}

describe("a rule that does not read", () => {
  const cases: ReadonlyArray<readonly [name: string, keyword: string, rule: string, says: string]> = [
    ["has no sign after its name", "railroad-ebnf-beta", "x \"a\" ;", "expected = or ::=, found \"a\""],
    ["is open to its end", "railroad-ebnf-beta", "x = ( \"a\" ;", "expected ), found ;"],
    ["has no end", "railroad-ebnf-beta", "x = \"a\"", "expected ;, found the end"],
    ["closes what is not open", "railroad-ebnf-beta", "x = \"a\" ) ;", "expected ;, found )"],
    ["uses another notation's sign", "railroad-peg-beta", "x = \"a\" ;", "expected <-, found"],
    [
      "calls what is no constructor",
      "railroad-beta",
      "x = loop(terminal(\"a\")) ;",
      "loop(...) is not one of Mermaid's railroad constructors"
    ],
    [
      "makes two things optional at once",
      "railroad-beta",
      "x = optional(terminal(\"a\"), terminal(\"b\")) ;",
      "optional(...) is not one of Mermaid's railroad constructors"
    ]
  ]
  for (const [name, keyword, rule, says] of cases) {
    it(`since it ${name} is one error, at its line`, () => {
      const first = keyword === "railroad-beta"
        ? "y = terminal(\"b\") ;"
        : keyword === "railroad-peg-beta"
        ? "y <- \"b\" ;"
        : "y = \"b\" ;"
      const { model, problems } = read(`${keyword}\n${first}\n\n${rule}`)
      expect(model).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 4]])
      expect(problems[0]?.message).toContain(says)
    })
  }
})

describe("a grammar's rules", () => {
  it("may run over lines, or share one, and one of a name used before has an id of its own", () => {
    const { model, problems } = read("railroad-ebnf-beta\nx =\n  \"a\"\n  | b ;\ny = b ; x = \"c\" ;")
    expect(problems).toEqual([])
    expect(Array.map(model?.rules ?? [], (r) => [r.name, r.definition])).toEqual([["x", one(a, b)], ["y", b], ["x", c]])
    expect(new Set(Array.map(model?.rules ?? [], (r) => r.id)).size).toBe(3)
  })

  it("come after the title, which has its quotes taken off; a rule may be called title after the first", () => {
    const { model } = read(
      "railroad-ebnf-beta\ntitle \"My grammar\"\naccDescr: All of it\nx = title ;\ntitle = \"a\" ;"
    )
    expect([model?.title, model?.description]).toEqual(["My grammar", "All of it"])
    expect(Array.map(model?.rules ?? [], (r) => r.name)).toEqual(["x", "title"])
  })

  it("written in a notation with no way to say a count lose it, and that is said", () => {
    const model: Railroad = { notation: "ebnf", rules: [{ id: "x", name: "x", definition: times(b, 2, 5) }] }
    const { problems, text } = write(model)
    expect(lines(text)[1]).toBe("x = b+ ;")
    expect(Array.dedupe(Array.map(problems, (p) => p.code))).toEqual(["lossy"])
    const once = write({ ...model, rules: [{ id: "x", name: "x", definition: times(b, 1, 1) }] })
    expect(lines(once.text)[1]).toBe("x = b ;")
  })

  it("nest 64 deep and no deeper, and count up to no less than they count from", () => {
    const deep = (n: number): Node => (n === 0 ? b : maybe(deep(n - 1)))
    const errors = (definition: Node) =>
      Array.filter(
        Diagram.problems(Railroad, { rules: [{ id: "x", name: "x", definition }] }),
        (p) => p.severity === "error"
      )
    expect(errors(deep(64))).toEqual([])
    expect(errors(deep(65))[0]?.message).toContain("definition exceeds maximum depth 64")
    expect(errors(all(deep(64)))[0]?.message).toContain("definition exceeds maximum depth 64")
    expect(errors(one(b, deep(64)))[0]?.message).toContain("definition exceeds maximum depth 64")
    expect(errors(times(b, 2, 2))).toEqual([])
    expect(errors(times(b, 3, 2))[0]?.message).toContain("repetition min (3) exceeds max (2)")
  })

  it("are said in words, each on a line", () => {
    const rules = Array.map(
      [all(a, b), one(a, words("any")), maybe(b), times(b, 0), times(b, 1), times(b, 2, 5), times(b, 0, 3)],
      (definition, i) => ({ id: `r${i}`, name: `r${i}`, definition })
    )
    expect(Diagram.describe(Railroad, { title: "G", rules })).toBe(Array.join([
      "G: a railroad diagram of 7 rules.",
      "- r0 = \"a\" b",
      "- r1 = (\"a\" | ? any ?)",
      "- r2 = [b]",
      "- r3 = {b}",
      "- r4 = {b} at least 1",
      "- r5 = {b} at least 2 at most 5",
      "- r6 = {b} at most 3"
    ], "\n"))
  })
})
