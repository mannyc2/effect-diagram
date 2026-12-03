/**
 * Railroad, part 1 of 4: the model Schema. A grammar as its rules, each a name and a definition: one tree of
 * terminals, nonterminals and specials joined in sequences and choices, made optional or repeated, whatever notation
 * it was written in (`notation`, the one it is written back in: Mermaid's own constructor calls, EBNF, ABNF or PEG).
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/ir.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

export type Node =
  | { readonly type: "terminal"; readonly value: string }
  | { readonly type: "nonterminal"; readonly name: string }
  | { readonly type: "special"; readonly text: string }
  | { readonly type: "sequence"; readonly elements: ReadonlyArray<Node> }
  | { readonly type: "choice"; readonly alternatives: ReadonlyArray<Node> }
  | { readonly type: "optional"; readonly element: Node }
  | { readonly type: "repetition"; readonly element: Node; readonly min: number; readonly max?: number }

const said = (description: string) => ({ description })
const kid = /*#__PURE__*/ Schema.suspend((): Schema.Codec<Node> => Node)

export const Node: Schema.Codec<Node> = /*#__PURE__*/ (() =>
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("terminal"),
      value: Schema.String.annotate(said("Text as written"))
    }),
    Schema.Struct({
      type: Schema.Literal("nonterminal"),
      name: Schema.String.annotate(said("A rule's name"))
    }),
    Schema.Struct({
      type: Schema.Literal("special"),
      text: Schema.String.annotate(said("No rule's words"))
    }),
    Schema.Struct({ type: Schema.Literal("sequence"), elements: Schema.Array(kid) }),
    Schema.Struct({ type: Schema.Literal("choice"), alternatives: Schema.Array(kid) }),
    Schema.Struct({ type: Schema.Literal("optional"), element: kid }),
    Schema.Struct({
      type: Schema.Literal("repetition"),
      element: kid,
      min: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate(
        said("The fewest times; 0 skips it")
      ),
      max: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate(said("The most")))
    })
  ]).annotate({ identifier: "RailroadNode", description: "A piece of a definition" }))()

export const Notation = /*#__PURE__*/ Schema.Literals(["railroad", "ebnf", "abnf", "peg"])

export const Rule = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    name: Schema.String.annotate(said("The rule's name, as nonterminals name it")),
    definition: Node
  }).annotate({ identifier: "RailroadRule", description: "A rule: its name and what it stands for" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    notation: Schema.optionalKey(Notation.annotate(said("The notation written back: ebnf when absent"))),
    rules: Part.collection(Rule, { role: "group", label: "name" })
  }).annotate({ identifier: "Railroad", title: "Railroad diagram" }))()

export type Railroad = typeof Model.Type
