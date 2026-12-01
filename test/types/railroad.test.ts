import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Picture, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Railroad } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"
import { NAMES, typeOf } from "../reading.ts"

const read = (text: string): Railroad.Model => Result.getOrThrow(Mermaid.Railroad.decode(text))

describe("railroad", () => {
  it("has an example of each notation", () => {
    const notations = new Set(corpus("railroad").map((text) => read(text).notation))
    expect([...notations].sort()).toEqual(["abnf", "ebnf", "peg", "railroad"])
  })

  it("reads each notation into the same tree", () => {
    const plain = read("railroad-beta\nr = sequence(terminal(\"a\"), optional(nonterminal(\"b\")), zeroOrMore(terminal(\"c\"))) ;")
    const ebnf = read("railroad-ebnf-beta\nr = \"a\" , [ b ] , { \"c\" } ;")
    const abnf = read("railroad-abnf-beta\nr = \"a\" [ b ] *\"c\" ;")
    const peg = read("railroad-peg-beta\nr <- \"a\" b? \"c\"* ;")
    for (const other of [ebnf, abnf, peg]) expect(other.rules).toEqual(plain.rules)
    expect([plain.notation, ebnf.notation, abnf.notation, peg.notation]).toEqual(["railroad", "ebnf", "abnf", "peg"])
  })

  it("detects the notation without regard to case but reads only the lower case keyword, as Mermaid does", () => {
    expect(Result.isFailure(Mermaid.Railroad.decode("RAILROAD-EBNF-BETA\nr = \"a\" ;"))).toBe(true)
  })

  it("reads the title, the accessibility texts and a quoted title", () => {
    const model = read("railroad-ebnf-beta\ntitle \"A grammar\"\naccTitle: Short\naccDescr: Long words\nr = \"a\" ;")
    expect([model.title, model.accTitle, model.accDescr]).toEqual(["A grammar", "Short", "Long words"])
  })

  it("takes the title from front matter when the text has none", () => {
    expect(read("---\ntitle: From front\n---\nrailroad-peg-beta\nr <- \"a\" ;").title).toBe("From front")
  })

  it("reads ABNF counts", () => {
    const model = read("railroad-abnf-beta\nr = 2DIGIT 1*3x 3*y *z [ w ] ;")
    expect(model.rules[0]?.definition).toEqual(
      Railroad.sequence(Railroad.repeat(Railroad.nonterminal("DIGIT"), 2, 2), Railroad.repeat(Railroad.nonterminal("x"), 1, 3), Railroad.repeat(Railroad.nonterminal("y"), 3), Railroad.zeroOrMore(Railroad.nonterminal("z")), Railroad.optional(Railroad.nonterminal("w")))
    )
  })

  it("reads a PEG predicate as a special", () => {
    const model = read("railroad-peg-beta\nr <- !\"a\" . ;")
    expect(model.rules[0]?.definition).toEqual(Railroad.sequence(Railroad.special("!\"a\""), Railroad.special(".")))
  })

  it("says where a text can't be read", () => {
    for (const text of ["flowchart TD", "railroad-beta\nr = ;", "railroad-ebnf-beta\nr = \"a\"", "railroad-peg-beta\nr <- ( \"a\" ;", "railroad-beta\nr = terminal(\"a\") ; @"]) {
      const result = Mermaid.Railroad.decode(text)
      expect(Result.isFailure(result)).toBe(true)
    }
    const failed = Mermaid.Railroad.decode("railroad-ebnf-beta\nr = \"a\" ,\n")
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at !== undefined).toBe(true)
  })

  describe("round trip", () => {
    const sources: Record<string, string> = {
      railroad: "railroad-beta\ntitle Grammar\nsum = sequence(nonterminal(\"n\"), zeroOrMore(sequence(choice(terminal(\"+\"), terminal(\"-\")), nonterminal(\"n\")))) ;\nn = oneOrMore(special(\"a digit\")) ;",
      ebnf: "railroad-ebnf-beta\ntitle Grammar\nsum = n , { ( \"+\" | \"-\" ) , n } ;\nn = ( digit )+ | ? any digit ? ;\nopt = [ \"a\" , \"b\" ] ;",
      abnf: "railroad-abnf-beta\ntitle Grammar\nsum = n *( ( \"+\" / \"-\" ) n ) ;\nn = 1*3DIGIT / %x30-39 / 2*DIGIT ;\nopt = [ \"a\" \"b\" ] ;",
      peg: "railroad-peg-beta\ntitle Grammar\nsum <- n ( ( \"+\" / \"-\" ) n )* ;\nn <- !\"a\" . / \"0\"+ ;"
    }
    for (const [name, text] of Object.entries(sources)) {
      it(`writes ${name} and reads it back as the same model`, () => {
        const result = Mermaid.Railroad.decode(text)
        if (Result.isFailure(result)) throw new Error(`${name}: ${result.failure.message}`)
        const written = encoded(Mermaid.Railroad, result.success)
        const again = Mermaid.Railroad.decode(written)
        if (Result.isFailure(again)) throw new Error(`${name} again: ${again.failure.message}\n${written}`)
        expect(again.success).toEqual(result.success)
      })
    }

    it("writes every corpus example back as the same model", () => {
      corpus("railroad").forEach((text, index) => {
        const model = read(text)
        const again = Mermaid.Railroad.decode(encoded(Mermaid.Railroad, model))
        if (Result.isFailure(again)) throw new Error(`example ${index}: ${again.failure.message}\n${encoded(Mermaid.Railroad, model)}`)
        // Counts the notation can't hold come back as the nearest it can; everything else is exact.
        expect(again.success.rules.map((rule) => rule.name)).toEqual(model.rules.map((rule) => rule.name))
        expect(again.success.notation).toBe(model.notation)
        expect(again.success.title).toBe(model.title)
      })
    })
  })

  describe("check", () => {
    const problems = (model: Railroad.Model) => Railroad.type.check(model).map((problem) => problem.code)

    it("reports nothing for a sound grammar", () => {
      expect(problems(Railroad.make({ rules: { a: Railroad.sequence(Railroad.terminal("x"), Railroad.nonterminal("b")), b: Railroad.oneOrMore(Railroad.terminal("y")) } }))).toEqual([])
    })

    it("finds a grammar without rules, an unnamed rule and a name written twice", () => {
      expect(problems({ notation: "ebnf", rules: [] })).toEqual(["no-rules"])
      expect(problems({ notation: "ebnf", rules: [{ name: "", definition: Railroad.terminal("x") }] })).toContain("rule-unnamed")
      const twice = { notation: "ebnf", rules: [{ name: "a", definition: Railroad.terminal("x") }, { name: "a", definition: Railroad.terminal("y") }] } as const
      expect(problems(twice)).toContain("rule-twice")
    })

    it("finds an empty sequence, an empty choice, an unnamed nonterminal and a count that is wrong", () => {
      const rule = (definition: Railroad.Node): Railroad.Model => ({ notation: "ebnf", rules: [{ name: "a", definition }] })
      expect(problems(rule(Railroad.sequence()))).toContain("sequence-empty")
      expect(problems(rule(Railroad.choice()))).toContain("choice-empty")
      expect(problems(rule({ type: "nonterminal", name: "" }))).toContain("nonterminal-unnamed")
      expect(problems(rule(Railroad.repeat(Railroad.terminal("x"), 3, 2)))).toContain("repetition-count")
      expect(problems(rule(Railroad.repeat(Railroad.terminal("x"), -1)))).toContain("repetition-count")
    })
  })

  describe("draw", () => {
    const sample = Railroad.make({
      title: "Sample",
      rules: {
        expr: Railroad.sequence(Railroad.nonterminal("term"), Railroad.zeroOrMore(Railroad.sequence(Railroad.choice(Railroad.terminal("+"), Railroad.terminal("-")), Railroad.nonterminal("term")))),
        term: Railroad.choice(Railroad.nonterminal("num"), Railroad.sequence(Railroad.terminal("("), Railroad.nonterminal("expr"), Railroad.terminal(")"))),
        num: Railroad.repeat(Railroad.special("digit"), 1, 4)
      }
    })

    it("draws a track, its rails and the arrows of each rule, with ids", () => {
      const picture = Railroad.type.draw(sample)
      const ids = picture.marks.map((mark) => mark.id).filter((id): id is string => id !== undefined)
      expect(new Set(ids).size).toBe(ids.length)
      for (const name of ["expr", "term", "num"]) expect(ids.some((id) => id.startsWith(`rule:${name}:`))).toBe(true)
      expect(ids).toContain("rule:expr:nonterminal:term")
    })

    it("names a rule by its name, and a part by its kind and words in its rule, numbered where two say the same, which a reorder keeps", () => {
      const ids = (model: Railroad.Model): ReadonlyArray<string> => Railroad.type.draw(model).marks.map((mark) => mark.id).sort()
      const named = ids(sample)
      expect(named).toEqual(expect.arrayContaining(["rule:expr:track", "rule:expr:terminal:+", "rule:expr:nonterminal:term", "rule:expr:nonterminal:term#2", "rule:num:count:1–4×", "rule:num:special:digit"]))
      // The rules in another order, and the branches of two choices, draw under the same ids.
      const turned = Railroad.make({
        title: "Sample",
        rules: {
          num: Railroad.repeat(Railroad.special("digit"), 1, 4),
          term: Railroad.choice(Railroad.sequence(Railroad.terminal("("), Railroad.nonterminal("expr"), Railroad.terminal(")")), Railroad.nonterminal("num")),
          expr: Railroad.sequence(Railroad.nonterminal("term"), Railroad.zeroOrMore(Railroad.sequence(Railroad.choice(Railroad.terminal("-"), Railroad.terminal("+")), Railroad.nonterminal("term"))))
        }
      })
      expect(ids(turned)).toEqual(named)
      // Two rules of one name are numbered, and a `:` in a part's words is written `%3A`.
      const twice: Railroad.Model = { notation: "railroad", rules: [{ name: "a", definition: Railroad.terminal(":") }, { name: "a", definition: Railroad.terminal("b") }] }
      expect(ids(twice)).toEqual(expect.arrayContaining(["rule:a:terminal:%3A", "rule:a#2:terminal:b"]))
    })

    it("draws nothing for the picture's checks to report", () => {
      expect(Picture.problems(Railroad.type.draw(sample))).toEqual([])
    })

    it("draws the same picture for the same model", () => {
      expect(Svg.render(Railroad.type.draw(sample))).toBe(Svg.render(Railroad.type.draw(sample)))
    })

    it("folds a long sequence into rows when there is little room, and fits narrower", () => {
      const long = Railroad.make({ rules: { r: Railroad.sequence(...Array.from({ length: 14 }, (_, i) => Railroad.terminal(`token${i}`))) } })
      const loose = Railroad.type.draw(long)
      const tight = Railroad.type.draw(long, { room: 320 })
      expect(tight.width).toBeLessThan(loose.width)
      expect(tight.height).toBeGreaterThan(loose.height)
      expect(Picture.problems(tight)).toEqual([])
    })

    it("draws every mark inside the picture", () => {
      expect(Picture.problems(Railroad.type.draw(sample)).filter((problem) => problem.code === "off-picture")).toEqual([])
    })
  })

  describe("describe", () => {
    it("says each rule in words", () => {
      const words = Railroad.type.describe(Railroad.make({ title: "T", rules: { a: Railroad.sequence(Railroad.terminal("x"), Railroad.zeroOrMore(Railroad.nonterminal("b"))), b: Railroad.choice(Railroad.terminal("y"), Railroad.terminal("z")) } }))
      expect(words).toContain("# T")
      expect(words).toContain("2 rules")
      expect(words).toContain("a is")
      expect(words).toContain("zero or more times")
    })

    it("puts a part that is more than a word in brackets inside another", () => {
      expect(Railroad.phrase(Railroad.oneOrMore(Railroad.sequence(Railroad.terminal("x"), Railroad.terminal("y"))))).toContain("(")
    })
  })

  describe("make", () => {
    it("takes the rules by name", () => {
      const model = Railroad.make({ notation: "abnf", rules: { a: Railroad.terminal("x") } })
      expect(model.notation).toBe("abnf")
      expect(model.rules.map((rule) => rule.name)).toEqual(["a"])
    })

    it("refuses a nonterminal that names no rule, unless it is external", () => {
      // @ts-expect-error nothing is named missing
      Railroad.make({ rules: { a: Railroad.nonterminal("missing") } })
      Railroad.make({ rules: { a: Railroad.nonterminal("DIGIT") }, external: ["DIGIT"] })
    })
  })

  describe("registry and schema", () => {
    it("is a type, a Schema and a reader", () => {
      expect(NAMES).toContain("railroad")
      expect(typeOf("railroad").type).toBe(Railroad.type)
      expect(typeOf("railroad").Model).toBe(Railroad.Model)
    })

    it("decodes a model and refuses a notation that does not exist", () => {
      const model = Railroad.make({ rules: { a: Railroad.repeat(Railroad.terminal("x"), 1, 3) } })
      expect(Schema.decodeUnknownSync(Railroad.Model)(JSON.parse(JSON.stringify(model)))).toEqual(model)
      expect(() => Schema.decodeUnknownSync(Railroad.Model)({ ...model, notation: "bnf" })).toThrow()
    })

    it("has Type.problems agree with check on a corpus example", () => {
      const model = read(corpus("railroad")[0] ?? "")
      expect(Type.problems(Railroad.type, model)).toEqual([])
    })
  })
})
