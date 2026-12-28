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
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const MAX_DEPTH = 64

export type Node =
  | { readonly type: "terminal"; readonly value: string }
  | { readonly type: "nonterminal"; readonly name: string }
  | { readonly type: "special"; readonly text: string }
  | { readonly type: "sequence"; readonly elements: ReadonlyArray<Node> }
  | { readonly type: "choice"; readonly alternatives: ReadonlyArray<Node> }
  | { readonly type: "optional"; readonly element: Node }
  | { readonly type: "repetition"; readonly element: Node; readonly min: number; readonly max?: number }

const kid = /*#__PURE__*/ Schema.suspend((): Schema.Codec<Node> => Node)

const validRepeat = /*#__PURE__*/ Schema.makeFilter(
  (r: { readonly min: number; readonly max?: number }) =>
    r.max === undefined || r.min <= r.max || `repetition min (${r.min}) exceeds max (${r.max})`,
  { expected: "a repetition with min <= max" }
)

const withinDepth = /*#__PURE__*/ Schema.makeFilter((root: Node) => {
  const stack: Array<readonly [Node, number]> = [[root, 0]]
  while (stack.length > 0) {
    const top = stack.pop()
    if (top === undefined) break
    const [node, depth] = top
    if (depth > MAX_DEPTH) return `definition exceeds maximum depth ${MAX_DEPTH}`
    if (node.type === "sequence") { for (const e of node.elements) stack.push([e, depth + 1]) }
    else if (node.type === "choice") { for (const a of node.alternatives) stack.push([a, depth + 1]) }
    else if (node.type === "optional" || node.type === "repetition") stack.push([node.element, depth + 1])
  }
  return true
})

export const Node: Schema.Codec<Node> = /*#__PURE__*/ (() =>
  Schema.Union([
    Schema.Struct({ type: Schema.Literal("terminal"), value: M.text("Text as written") }),
    Schema.Struct({ type: Schema.Literal("nonterminal"), name: M.text("A rule's name") }),
    Schema.Struct({ type: Schema.Literal("special"), text: M.text("No rule's words") }),
    Schema.Struct({ type: Schema.Literal("sequence"), elements: Schema.Array(kid) }),
    Schema.Struct({ type: Schema.Literal("choice"), alternatives: Schema.Array(kid) }),
    Schema.Struct({ type: Schema.Literal("optional"), element: kid }),
    Schema.Struct({
      type: Schema.Literal("repetition"),
      element: kid,
      min: M.intRange(0, undefined, "The fewest times; 0 skips it"),
      max: M.optInt(1, undefined, "The most")
    }).check(validRepeat)
  ]).annotate({ identifier: "RailroadNode", description: "A piece of a definition" }))()

export const Notation = /*#__PURE__*/ Schema.Literals(["railroad", "ebnf", "abnf", "peg"])
/** The notation a diagram is written back in when `notation` is absent. */
export const NOTATION = "ebnf"

export const Rule = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    name: M.text("The rule's name, as nonterminals name it"),
    definition: Node.check(withinDepth)
  }, ["RailroadRule", "A rule: its name and what it stands for"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    notation: M.opt(Notation.annotate(M.said(`The notation written back: ${NOTATION} when absent`))),
    rules: Part.collection(Rule, { role: "group", label: "name", order: true })
  }, { identifier: "Railroad", title: "Railroad diagram" }))()

export interface Railroad extends M.Of<typeof _Model> {}
export type Notation = typeof Notation.Type
export type Rule = typeof Rule.Type
export const Model: Schema.Codec<Railroad, unknown> = _Model
