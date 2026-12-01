/**
 * Mermaid's grammar for `requirementDiagram`: its lexer's rules as a table, in the order its grammar file has
 * them, and its statements read from the tokens by hand. What comes out is what the lines say, with each
 * keyword as the kind, risk, way of verifying or relation of the model it names.
 *
 * The rules and the grammar are Mermaid's, from packages/mermaid/src/diagrams/requirement/parser/requirementDiagram.jison,
 * which carries this notice: "mermaid, https://knsv.github.io/mermaid, (c) 2015 Knut Sveidqvist, MIT license."
 * The text of Mermaid's licence is in test/corpus/LICENSE-mermaid.
 */
import { Option, Record, Result } from "effect"
import type { Direction, Kind, RelationType, Risk, Verification } from "../../types/Requirement.ts"
import * as Grammar from "../../mermaid/Grammar.ts"
import * as Jison from "./Jison.ts"

/** What a requirement's body says. */
export type RequirementFields = Partial<Readonly<{ number: string; text: string; risk: Risk; verification: Verification }>>

/** What an element's body says: what kind of thing it is, and where its document is. */
export type ElementFields = Partial<Readonly<{ kind: string; reference: string }>>

export type Statement =
  /** `classes` are the ones `:::` gives it after its name. */
  | (Readonly<{ is: "requirement"; id: string; kind: Kind; classes: ReadonlyArray<string> }> & RequirementFields)
  | (Readonly<{ is: "element"; id: string; classes: ReadonlyArray<string> }> & ElementFields)
  | Readonly<{ is: "relation"; from: string; to: string; type: RelationType }>
  | Readonly<{ is: "style" | "classDef"; ids: ReadonlyArray<string>; styles: ReadonlyArray<string> }>
  | Readonly<{ is: "class"; ids: ReadonlyArray<string>; classes: ReadonlyArray<string> }>
  | Readonly<{ is: "direction"; way: Direction }>

const rule = Jison.rule

/** A line with `direction TB` anywhere on it is that statement, all of it. */
const directions = ["tb", "bt", "rl", "lr"].map((way) => rule("INITIAL", new RegExp(`.*direction\\s+${way}[^\\n]*`), { token: `direction_${way}` }))

// Mermaid's last rules, a word and a number in every state, are never reached: a word or a number starts a
// name where no state's rule before them reads it.
const RULES: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /title\s[^#\n;]+/, { token: "title" }),
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]*/, { token: "acc_descr_multiline_value" }),
  ...directions,
  rule("INITIAL", /(\r?\n)+/, { token: "NEWLINE" }),
  rule("INITIAL", /\s+/),
  rule("INITIAL", /#[^\n]*/),
  // Mermaid's comment starts with `%%`; Pele's starts with one `%`, and this reads it as Pele does.
  rule("INITIAL", /%[^\n]*/),
  rule("INITIAL", /$/, { token: "EOF" }),
  rule("INITIAL", /requirementDiagram\b/, { token: "RD" }),
  rule("INITIAL", /\{/, { token: "STRUCT_START" }),
  rule("INITIAL", /\}/, { token: "STRUCT_STOP" }),
  rule("INITIAL", /:::/, { token: "STYLE_SEPARATOR" }),
  rule("INITIAL", /:/, { token: "COLONSEP" }),
  rule("INITIAL", /id\b/, { token: "ID" }),
  rule("INITIAL", /text\b/, { token: "TEXT" }),
  rule("INITIAL", /risk\b/, { token: "RISK" }),
  rule("INITIAL", /verifyMethod\b/, { token: "VERIFYMTHD" }),
  rule("INITIAL", /requirement\b/, { token: "REQUIREMENT" }),
  rule("INITIAL", /functionalRequirement\b/, { token: "FUNCTIONAL_REQUIREMENT" }),
  rule("INITIAL", /interfaceRequirement\b/, { token: "INTERFACE_REQUIREMENT" }),
  rule("INITIAL", /performanceRequirement\b/, { token: "PERFORMANCE_REQUIREMENT" }),
  rule("INITIAL", /physicalRequirement\b/, { token: "PHYSICAL_REQUIREMENT" }),
  rule("INITIAL", /designConstraint\b/, { token: "DESIGN_CONSTRAINT" }),
  rule("INITIAL", /low\b/, { token: "LOW_RISK" }),
  rule("INITIAL", /medium\b/, { token: "MED_RISK" }),
  rule("INITIAL", /high\b/, { token: "HIGH_RISK" }),
  rule("INITIAL", /analysis\b/, { token: "VERIFY_ANALYSIS" }),
  rule("INITIAL", /demonstration\b/, { token: "VERIFY_DEMONSTRATION" }),
  rule("INITIAL", /inspection\b/, { token: "VERIFY_INSPECTION" }),
  rule("INITIAL", /test\b/, { token: "VERIFY_TEST" }),
  rule("INITIAL", /element\b/, { token: "ELEMENT" }),
  rule("INITIAL", /contains\b/, { token: "CONTAINS" }),
  rule("INITIAL", /copies\b/, { token: "COPIES" }),
  rule("INITIAL", /derives\b/, { token: "DERIVES" }),
  rule("INITIAL", /satisfies\b/, { token: "SATISFIES" }),
  rule("INITIAL", /verifies\b/, { token: "VERIFIES" }),
  rule("INITIAL", /refines\b/, { token: "REFINES" }),
  rule("INITIAL", /traces\b/, { token: "TRACES" }),
  rule("INITIAL", /type\b/, { token: "TYPE" }),
  rule("INITIAL", /docref\b/, { token: "DOCREF" }),
  rule("INITIAL", /style\b/, { token: "STYLE", enter: "style" }),
  rule("style", /\w+/, { token: "ALPHA" }),
  rule("style", /:/, { token: "COLON" }),
  rule("style", /;/, { token: "SEMICOLON" }),
  rule("style", /%/, { token: "PERCENT" }),
  rule("style", /-/, { token: "MINUS" }),
  rule("style", /#/, { token: "BRKT" }),
  rule("style", / /),
  rule("style", /"/, { enter: "string" }),
  rule("style", /\n/, { leave: true }),
  rule("INITIAL", /classDef\b/, { token: "CLASSDEF", enter: "style" }),
  rule("INITIAL", /class\b/, { token: "CLASS", enter: "style" }),
  rule("INITIAL", /<-/, { token: "END_ARROW_L" }),
  rule("INITIAL", /->/, { token: "END_ARROW_R" }),
  rule("INITIAL", /-/, { token: "LINE" }),
  rule("INITIAL", /"/, { enter: "string" }),
  rule("string", /"/, { leave: true }),
  rule("string", /[^"]*/, { token: "qString" }),
  rule("INITIAL", /\w[^:,\r\n{<>\-=]*/, { token: "unqString", text: (matched) => matched.trim() }),
  rule("INITIAL style", /,/, { token: "COMMA" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

const RISKS: Readonly<Record<string, Risk>> = { LOW_RISK: "low", MED_RISK: "medium", HIGH_RISK: "high" }

const VERIFICATIONS: Readonly<Record<string, Verification>> = {
  VERIFY_ANALYSIS: "analysis",
  VERIFY_DEMONSTRATION: "demonstration",
  VERIFY_INSPECTION: "inspection",
  VERIFY_TEST: "test"
}

const RELATIONS: Readonly<Record<string, RelationType>> = {
  CONTAINS: "contains",
  COPIES: "copies",
  DERIVES: "derives",
  SATISFIES: "satisfies",
  VERIFIES: "verifies",
  REFINES: "refines",
  TRACES: "traces"
}

/** The tokens a style is made of, run together. */
const STYLE_PARTS = ["ALPHA", "COLON", "SEMICOLON", "MINUS", "BRKT"]

/** The tokens a statement starts with, as Jison's parser lists them where it finds none of them. */
const STARTS = "'NEWLINE', 'EOF', 'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'direction_tb', 'direction_bt', "
  + "'direction_rl', 'direction_lr', 'REQUIREMENT', 'FUNCTIONAL_REQUIREMENT', 'INTERFACE_REQUIREMENT', "
  + "'PERFORMANCE_REQUIREMENT', 'PHYSICAL_REQUIREMENT', 'DESIGN_CONSTRAINT', 'ELEMENT', 'CLASSDEF', 'CLASS', 'STYLE', "
  + "'unqString', 'qString'"

/** A text's statements. A text the grammar doesn't allow fails as Jison's parser fails on it, at the place `place` gives. */
export const parse = (text: string, place = Grammar.placeIn(text)): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> => {
  const at = Jison.cursor(lex(text), place)

  /** A name, or what a field says: words, or what is between quotes. */
  const words = (): Result.Result<string, Grammar.Failure> => at.take("qString", "unqString")

  /** A name in a list of them, which may be a word as `class` and `style` read one. */
  const name = (): Result.Result<string, Grammar.Failure> => at.take("qString", "unqString", "ALPHA")

  /** What comes between a requirement's or an element's name and its body: the classes `:::` gives it, then `{`. */
  const opening = (): Result.Result<ReadonlyArray<string>, Grammar.Failure> =>
    Result.gen(function*() {
      let classes: ReadonlyArray<string> = []
      if (at.is("STYLE_SEPARATOR")) {
        at.next()
        classes = yield* at.commas(name)
      } else if (!at.is("STRUCT_START")) {
        return yield* at.unexpected("'STRUCT_START', 'STYLE_SEPARATOR'")
      }
      yield* at.take("STRUCT_START")
      yield* at.take("NEWLINE")
      return classes
    })

  /**
   * A body's fields, from the line after its `{` to its `}`, each read after its colon by what `fields` gives
   * for its keyword. Mermaid's grammar gives the fields to the diagram last to first, so of a field given twice
   * the first counts.
   */
  const body = <Fields>(fields: Readonly<Record<string, () => Result.Result<Fields, Grammar.Failure>>>): Result.Result<Partial<Fields>, Grammar.Failure> =>
    Result.gen(function*() {
      let said: Partial<Fields> = {}
      while (!at.is("STRUCT_STOP")) {
        if (at.is("NEWLINE")) {
          at.next()
          continue
        }
        const field = Record.get(fields, at.now().name)
        if (Option.isNone(field)) return yield* at.unexpected(Jison.expecting([...Object.keys(fields), "NEWLINE", "STRUCT_STOP"]))
        at.next()
        yield* at.take("COLONSEP")
        said = { ...(yield* field.value()), ...said }
        yield* at.take("NEWLINE")
      }
      at.next()
      return said
    })

  const requirement = (kind: Kind): Result.Result<Statement, Grammar.Failure> =>
    Result.gen(function*() {
      at.next()
      const id = yield* words()
      const classes = yield* opening()
      const fields = yield* body<RequirementFields>({
        ID: () => Result.map(words(), (number) => ({ number })),
        TEXT: () => Result.map(words(), (text) => ({ text })),
        RISK: () => Result.map(at.choose(RISKS), (risk) => ({ risk })),
        VERIFYMTHD: () => Result.map(at.choose(VERIFICATIONS), (verification) => ({ verification }))
      })
      return { is: "requirement", id, kind, classes, ...fields }
    })

  const element = (): Result.Result<Statement, Grammar.Failure> =>
    Result.gen(function*() {
      at.next()
      const id = yield* words()
      const classes = yield* opening()
      const fields = yield* body<ElementFields>({
        TYPE: () => Result.map(words(), (kind) => ({ kind })),
        DOCREF: () => Result.map(words(), (reference) => ({ reference }))
      })
      return { is: "element", id, classes, ...fields }
    })

  const direction = (way: Direction): Statement => {
    at.next()
    return { is: "direction", way }
  }

  /** A line's statement, or none where it says nothing of the diagram, as `accTitle` doesn't. */
  const statement = (): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
    Result.gen(function*() {
      switch (at.now().name) {
        case "acc_descr_multiline_value":
          at.next()
          return []
        case "acc_title":
          at.next()
          yield* at.take("acc_title_value")
          return []
        case "acc_descr":
          at.next()
          yield* at.take("acc_descr_value")
          return []
        case "direction_tb":
          return [direction("TB")]
        case "direction_bt":
          return [direction("BT")]
        case "direction_rl":
          return [direction("RL")]
        case "direction_lr":
          return [direction("LR")]
        case "REQUIREMENT":
          return [yield* requirement("requirement")]
        case "FUNCTIONAL_REQUIREMENT":
          return [yield* requirement("functional")]
        case "INTERFACE_REQUIREMENT":
          return [yield* requirement("interface")]
        case "PERFORMANCE_REQUIREMENT":
          return [yield* requirement("performance")]
        case "PHYSICAL_REQUIREMENT":
          return [yield* requirement("physical")]
        case "DESIGN_CONSTRAINT":
          return [yield* requirement("design-constraint")]
        case "ELEMENT":
          return [yield* element()]
        case "STYLE":
          at.next()
          return [{ is: "style", ids: yield* at.commas(name), styles: yield* at.commas(() => at.run(STYLE_PARTS)) }]
        case "CLASSDEF":
          at.next()
          return [{ is: "classDef", ids: yield* at.commas(name), styles: yield* at.commas(() => at.run(STYLE_PARTS)) }]
        case "CLASS":
          at.next()
          return [{ is: "class", ids: yield* at.commas(name), classes: yield* at.commas(name) }]
        case "unqString":
        case "qString": {
          const id = at.next().text
          if (at.is("STYLE_SEPARATOR")) {
            at.next()
            return [{ is: "class", ids: [id], classes: yield* at.commas(name) }]
          }
          if (!at.is("END_ARROW_L", "LINE")) return yield* at.unexpected("'STYLE_SEPARATOR', 'END_ARROW_L', 'LINE'")
          // `a - satisfies -> b` runs from a to b, and `a <- satisfies - b` from b to a.
          const forward = at.next().name === "LINE"
          const type = yield* at.choose(RELATIONS)
          yield* at.take(forward ? "END_ARROW_R" : "LINE")
          const other = yield* words()
          return [forward ? { is: "relation", from: id, to: other, type } : { is: "relation", from: other, to: id, type }]
        }
        default:
          return yield* at.unexpected(STARTS)
      }
    })

  return Result.gen(function*() {
    // The text starts at its type line, so what Mermaid's grammar allows before it never comes.
    if (!at.is("RD")) return yield* at.unexpected("'RD', 'acc_title', 'acc_descr', 'acc_descr_multiline_value'")
    at.next()
    yield* at.take("NEWLINE")
    const statements: Array<Statement> = []
    while (!at.is("EOF")) {
      if (at.is("NEWLINE")) at.next()
      else statements.push(...(yield* statement()))
    }
    return statements
  })
}
