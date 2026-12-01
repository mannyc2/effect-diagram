/**
 * The railroad diagram: a grammar drawn as tracks. Each rule is a name over a track that runs from a dot at
 * the left to a dot at the right, through terminals (text as written), nonterminals (a rule's name) and
 * specials, in sequence, as a choice of branches, skipped by an optional's bypass, or looped back by a
 * repetition. Mermaid writes grammars in four notations, and the model is the same for all of them.
 *
 * A rule's marks are named by its name (`rule:expr:track`), and a terminal's, a nonterminal's or a special's by its
 * kind and its words within its rule (`rule:expr:terminal:+`, `rule:expr:nonterminal:term`), as a loop's count is by
 * its text, never by its place, each numbered `#2` and on where two would share a name.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/render.ts, types.ts, common.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import type { Mark, Of, Segment, Words } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Measure from "../internal/text/Measure.ts"
import * as Problem from "../model/Problem.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Prose from "../internal/text/Prose.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * What a grammar is written in: Mermaid's own constructor calls, EBNF, ABNF (RFC 5234) or a PEG.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Notation = "railroad" | "ebnf" | "abnf" | "peg"

/**
 * The four notations a grammar is written in: Mermaid's own, EBNF, ABNF and PEG.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const NOTATIONS: ReadonlyArray<Notation> = ["railroad", "ebnf", "abnf", "peg"]

/**
 * A part of a rule's definition. `Name` is the rule names a nonterminal may name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node<Name extends string = string> =
  | Readonly<{ type: "terminal"; value: string }>
  | Readonly<{ type: "nonterminal"; name: Name }>
  | Readonly<{ type: "special"; text: string }>
  | Readonly<{ type: "sequence"; elements: ReadonlyArray<Node<Name>> }>
  | Readonly<{ type: "choice"; alternatives: ReadonlyArray<Node<Name>> }>
  | Readonly<{ type: "optional"; element: Node<Name> }>
  /** `max` left out means the count has no upper bound. */
  | Readonly<{ type: "repetition"; element: Node<Name>; min: number; max?: number | undefined }>

/**
 * One rule of the grammar: its name, and the definition drawn on its track.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Rule<Name extends string = string> = Readonly<{ name: string; definition: Node<Name> }>

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const NotationSchema = Schema.Literals(["railroad", "ebnf", "abnf", "peg"]).annotate({
    description: "The notation the grammar is written in, which is the one it is written back in: railroad (constructor calls), ebnf, abnf or peg"
  })
  const NodeSchema: Schema.Codec<Node, Node> = Schema.Union([
    Schema.Struct({ type: Schema.Literal("terminal"), value: Schema.String.annotate({ description: "The text that is written as it is" }) }).annotate(Part.named("terminal")),
    Schema.Struct({ type: Schema.Literal("nonterminal"), name: Schema.String.annotate({ description: "The name of the rule it stands for" }) }).annotate(Part.named("nonterminal")),
    Schema.Struct({ type: Schema.Literal("special"), text: Schema.String.annotate({ description: "A description of what can't be written as a rule, or a lookahead" }) }).annotate(Part.named("special")),
    Schema.Struct({
      type: Schema.Literal("sequence"),
      elements: Schema.Array(Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema)).annotate({ description: "What follows one another, left to right" })
    }).annotate(Part.named("sequence")),
    Schema.Struct({
      type: Schema.Literal("choice"),
      alternatives: Schema.Array(Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema)).annotate({ description: "Any one of these" })
    }).annotate(Part.named("choice")),
    Schema.Struct({ type: Schema.Literal("optional"), element: Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema) }).annotate(Part.named("optional")),
    Schema.Struct({
      type: Schema.Literal("repetition"),
      element: Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema),
      min: Schema.Finite.annotate({ description: "The fewest times it is written; 0 makes it skippable" }),
      max: Schema.optional(Schema.Finite.annotate({ description: "The most times it is written; left out, no limit" }))
    }).annotate(Part.named("repetition"))
  ])
  return Schema.Struct({
    notation: NotationSchema,
    ...Common.DiagramAcc,
    rules: Schema.Array(
      Schema.Struct({
        name: Schema.String.annotate({ description: "The rule's name" }),
        definition: NodeSchema
      }).annotate(Part.named("rule", { key: "name", steps: true }))
    ).annotate({ description: "Every rule, in order; a name written twice is drawn twice" })
  }).annotate({ title: "Railroad", description: "A grammar drawn as railroad diagrams, one track per rule" })
})()
export type Model = typeof Model.Type

// ---------------------------------------------------------------------------------------------- building

/**
 * A terminal: text as written, drawn in a box with round ends.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const terminal = (value: string): Node<never> => ({ type: "terminal", value })
/**
 * A nonterminal: the name of a rule, drawn in a box.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const nonterminal = <const Name extends string>(name: Name): Node<Name> => ({ type: "nonterminal", name })
/**
 * A special: words as written, drawn in a dashed box.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const special = (text: string): Node<never> => ({ type: "special", text })
/**
 * Parts one after another along the track.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const sequence = <const Name extends string = never>(...elements: ReadonlyArray<Node<Name>>): Node<Name> => ({ type: "sequence", elements })
/**
 * Parts drawn as branches, of which the track takes one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const choice = <const Name extends string = never>(...alternatives: ReadonlyArray<Node<Name>>): Node<Name> => ({ type: "choice", alternatives })
/**
 * A part the track can skip, by a bypass.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const optional = <const Name extends string = never>(element: Node<Name>): Node<Name> => ({ type: "optional", element })
/**
 * A part the track can take any number of times, or skip.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const zeroOrMore = <const Name extends string = never>(element: Node<Name>): Node<Name> => ({ type: "repetition", element, min: 0 })
/**
 * A part the track takes once or more, looping back to take it again.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const oneOrMore = <const Name extends string = never>(element: Node<Name>): Node<Name> => ({ type: "repetition", element, min: 1 })
/**
 * A part the track takes from `min` times to `max`, or to no limit where there's no `max`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const repeat = <const Name extends string = never>(element: Node<Name>, min: number, max?: number): Node<Name> => ({
  type: "repetition",
  element,
  min,
  ...(max === undefined ? {} : { max })
})

/**
 * What `make` takes: the notation, the title and the words a screen reader gives, and the rules by name, whose
 * nonterminals may name only these rules and the external ones.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Name extends string, External extends string> = Readonly<{
  notation?: Notation
  title?: string
  accTitle?: string
  accDescr?: string
  /** The rules by name, in order. A nonterminal may name only these and the external ones. */
  rules: Readonly<Record<Name, Node<NoInfer<Name> | NoInfer<External>>>>
  /** Names a rule refers to that it doesn't define, such as the core rules of ABNF: ALPHA, DIGIT. */
  external?: ReadonlyArray<External>
}>

/**
 * A model from a spec, typed so a nonterminal that names no rule, and no external name, doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Name extends string, const External extends string = never>(spec: Spec<Name, External>): Model => {
  const rules: Array<Rule> = []
  for (const name in spec.rules) {
    if (Object.prototype.hasOwnProperty.call(spec.rules, name)) rules.push({ name, definition: spec.rules[name] })
  }
  return {
    notation: spec.notation ?? "ebnf",
    ...(spec.title === undefined ? {} : { title: spec.title }),
    ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
    ...(spec.accDescr === undefined ? {} : { accDescr: spec.accDescr }),
    rules
  }
}

// ---------------------------------------------------------------------------------------------- walking

/**
 * The parts of a node, each with the path to it from the node.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const parts = (node: Node): ReadonlyArray<readonly [Node, ReadonlyArray<string | number>]> => {
  switch (node.type) {
    case "sequence":
      return node.elements.map((element, index) => [element, ["elements", index]] as const)
    case "choice":
      return node.alternatives.map((alternative, index) => [alternative, ["alternatives", index]] as const)
    case "optional":
    case "repetition":
      return [[node.element, ["element"]]]
    default:
      return []
  }
}

// ---------------------------------------------------------------------------------------------- checks

const walk = (rule: Rule, ruleIndex: number, each: (node: Node, path: string) => void): void => {
  const stack: Array<readonly [Node, string]> = [[rule.definition, `rules[${ruleIndex}].definition`]]
  while (stack.length > 0) {
    const [node, path] = stack.pop() ?? [rule.definition, ""]
    each(node, path)
    for (const [child, step] of parts(node).slice().reverse()) {
      stack.push([child, step.reduce<string>((text, part) => (typeof part === "number" ? `${text}[${part}]` : `${text}.${part}`), path)])
    }
  }
}

/**
 * Everything wrong with the grammar, each problem with its fix: no rules, a rule with no name or named twice, an
 * empty sequence or choice, a nonterminal with no name, and a repetition's count that isn't whole or whose most is
 * below its least.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  if (model.rules.length === 0) {
    found.push(Problem.make({
      code: "no-rules",
      severity: "warning",
      path: "rules",
      what: "The grammar has no rules",
      why: "There is nothing to draw but its title",
      fix: "Add a rule, such as `digit = \"0\" | \"1\" ;`"
    }))
  }
  const names = model.rules.map((rule) => rule.name)
  const seen = new Set<string>()
  model.rules.forEach((rule, index) => {
    if (rule.name === "") {
      found.push(Problem.make({
        code: "rule-unnamed",
        path: `rules[${index}].name`,
        what: "A rule has no name",
        why: "A track with no name over it can't be told from the others, and nothing can refer to it",
        fix: "Give the rule a name"
      }))
    }
    if (seen.has(rule.name)) {
      found.push(Problem.make({
        code: "rule-twice",
        severity: "warning",
        path: `rules[${index}].name`,
        what: `The rule "${rule.name}" is written twice`,
        why: "Both are drawn, and a nonterminal that names it means the later one",
        fix: "Give each rule its own name, or join the two as a choice"
      }))
    }
    seen.add(rule.name)
    walk(rule, index, (node, path) => {
      switch (node.type) {
        case "sequence":
          if (node.elements.length === 0) {
            found.push(Problem.make({ code: "sequence-empty", path, what: "A sequence has nothing in it", why: "There is no track to draw", fix: "Put at least one element in it, or take it out" }))
          }
          break
        case "choice":
          if (node.alternatives.length === 0) {
            found.push(Problem.make({ code: "choice-empty", path, what: "A choice has no alternatives", why: "There is no branch to draw", fix: "Put at least one alternative in it, or take it out" }))
          }
          break
        case "nonterminal":
          if (node.name === "") {
            found.push(Problem.make({
              code: "nonterminal-unnamed",
              path,
              what: "A nonterminal has no name",
              why: "It names no rule, so it draws an empty box",
              fix: `Name a rule: ${Problem.quoted(names)}`
            }))
          }
          break
        case "repetition":
          if (!Number.isInteger(node.min) || node.min < 0 || (node.max !== undefined && (!Number.isInteger(node.max) || node.max < node.min))) {
            found.push(Problem.make({
              code: "repetition-count",
              path,
              what: `A repetition runs from ${node.min} to ${node.max === undefined ? "no limit" : node.max} times`,
              why: "A count is a whole number from 0, and the most can't be below the least",
              fix: "Give whole numbers with the least first, such as min 0 and no max for zero or more",
              change: Problem.set(`${path}.min`, Math.max(0, Math.floor(Number.isFinite(node.min) ? node.min : 0)))
            }))
          }
          break
        default:
          break
      }
    })
  })
  return found
}

// ---------------------------------------------------------------------------------------------- drawing

const enum Kind {
  Terminal,
  NonTerminal,
  Special,
  Sequence,
  Choice,
  Bypass,
  Loop,
  Folded
}

/** A laid-out element. Its track enters at the left edge and leaves at the right on one baseline, with `up` above it and `down` below. */
type Box = Readonly<{
  kind: Kind
  width: number
  up: number
  down: number
  kids: ReadonlyArray<Box>
  /** A count's text on a loop, or a terminal's, a nonterminal's or a special's kind and words, its mark's name. */
  text: string
  /** How far a bypass rises above the baseline, or a loop drops below it. */
  reach: number
  of: Of
  words?: Words | undefined
}>

type Metrics = Readonly<{
  measure: Measure.Measure
  size: number
  padding: number
  height: number
  /** Space between elements of a sequence, and between stacked branches. */
  gap: number
  sep: number
  arc: number
}>

const LEAD = 12
const HEAD_GAP = 6
const RULE_GAP = 18
const COUNT_SIZE = 12
const ARROW = 7
const KAPPA = 0.5523

const even = (value: number): number => Math.ceil(value / 2) * 2

const CONTROL = /[\n\r\t]/g

/** A text as it is shown: control characters written out. */
const shown = (text: string): string => text.replace(CONTROL, (c) => (c === "\n" ? "\\n" : c === "\r" ? "\\r" : "\\t"))

const wordsOf = (text: string, size: number, measure: Measure.Measure, style: Readonly<{ mono?: boolean | undefined; italic?: boolean | undefined }>): Words => {
  const width = measure(text, { size, ...(style.mono === true ? { mono: true } : {}), ...(style.italic === true ? { italic: true } : {}) })
  const lineHeight = Math.round(size * 1.3 * 10) / 10
  return {
    size,
    lineHeight,
    align: "middle",
    lines: [{ runs: [{ text, ...(style.italic === true ? { italic: true } : {}) }], width, baseline: (lineHeight + size * 0.7) / 2 }],
    width,
    height: lineHeight,
    ...(style.mono === true ? { mono: true } : {})
  }
}

const leaf = (kind: Kind, text: string, style: Readonly<{ mono?: boolean | undefined; italic?: boolean | undefined }>, of: Of, m: Metrics, name = text): Box => {
  const half = m.height / 2
  const words = wordsOf(text, m.size, m.measure, style)
  return { kind, width: Math.max(even(words.width + 2 * m.padding), m.height), up: half, down: half, kids: [], text: `${["terminal", "nonterminal", "special"][kind]}:${Parts.escaped(name)}`, reach: 0, of, words }
}

const countText = (min: number, max: number | undefined): string => {
  if (max === undefined && min <= 1) return ""
  const text = (value: number): string => (Number.isFinite(value) ? String(value) : "∞")
  if (max === undefined) return `≥${text(min)}×`
  if (min === max) return `${text(min)}×`
  return min === 0 ? `≤${text(max)}×` : `${text(min)}–${text(max)}×`
}

/** Where the next branch of a choice sits below the baseline, given the one above it. */
const below = (offset: number, above: Box, branch: Box, m: Metrics): number => Math.max(offset + above.down + m.sep + branch.up, 2 * m.arc)

const bypass = (kid: Box, m: Metrics, of: Of): Box => {
  const reach = Math.max(kid.up + m.sep, 2 * m.arc)
  return { kind: Kind.Bypass, width: kid.width + 4 * m.arc, up: reach, down: kid.down, kids: [kid], text: "", reach, of }
}

type Item = Readonly<{ node: Node; of: Of }>

const reverse = <T>(list: Array<T>, from: number): void => {
  for (let i = from, j = list.length - 1; i < j; i++, j--) {
    const a = list[i]
    const b = list[j]
    if (a !== undefined && b !== undefined) {
      list[i] = b
      list[j] = a
    }
  }
}

/**
 * Rebuilds a tree bottom-up without recursion, so nesting is bounded by memory and not by the stack.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fold = <T, R>(root: T, children: (node: T) => ReadonlyArray<T>, build: (node: T, results: ReadonlyArray<R>) => R): R => {
  type Frame = { node: T; list: ReadonlyArray<T>; done: Array<R> }
  let top: Frame = { node: root, list: children(root), done: [] }
  const stack: Array<Frame> = []
  for (;;) {
    if (top.done.length < top.list.length) {
      const child = top.list[top.done.length]
      if (child !== undefined) {
        stack.push(top)
        top = { node: child, list: children(child), done: [] }
        continue
      }
    }
    const value = build(top.node, top.done)
    const parent = stack.pop()
    if (parent === undefined) return value
    parent.done.push(value)
    top = parent
  }
}

const emptyBox = (of: Of): Box => ({ kind: Kind.Sequence, width: 0, up: 0, down: 0, kids: [], text: "", reach: 0, of })

const measureRule = (root: Node, base: Of, m: Metrics, room: number): Box => {
  const cache = new Map<Item, ReadonlyArray<Item>>()
  const children = (item: Item): ReadonlyArray<Item> => {
    const known = cache.get(item)
    if (known !== undefined) return known
    const made = parts(item.node).map(([node, step]) => ({ node, of: [...item.of, ...step] }))
    cache.set(item, made)
    return made
  }
  const rootItem: Item = { node: root, of: base }
  const budgets = new Map<Item, number>()
  const pending: Array<readonly [Item, number]> = [[rootItem, room]]
  for (let i = 0; room !== Infinity && i < pending.length; i++) {
    const entry = pending[i]
    if (entry === undefined) continue
    const [item, width] = entry
    budgets.set(item, width)
    const node = item.node
    // A sequence that folds puts its rows inside rails, so its parts are sized for those rows.
    const around = node.type === "choice" || node.type === "optional"
      ? 4 * m.arc
      : node.type === "repetition"
      ? (node.min === 0 ? 6 : 2) * m.arc
      : node.type === "sequence"
      ? 6 * m.arc
      : 0
    for (const child of children(item)) pending.push([child, Math.max(40, width - around)])
  }
  return fold<Item, Box>(rootItem, children, (item, kids) => {
    const node = item.node
    const of = item.of
    const available = budgets.get(item) ?? Infinity
    switch (node.type) {
      case "terminal": {
        const text = shown(node.value)
        return leaf(Kind.Terminal, /^ +$/.test(text) ? "␣".repeat(text.length) : text, { mono: true }, of, m, text)
      }
      case "nonterminal":
        return leaf(Kind.NonTerminal, shown(node.name), {}, of, m)
      case "special":
        return leaf(Kind.Special, `? ${shown(node.text)} ?`, { italic: true }, of, m, shown(node.text))
      case "sequence": {
        let width = Math.max(0, kids.length - 1) * m.gap
        let up = 0
        let down = 0
        for (const kid of kids) {
          width += kid.width
          up = Math.max(up, kid.up)
          down = Math.max(down, kid.down)
        }
        const whole: Box = { kind: Kind.Sequence, width, up, down, kids, text: "", reach: 0, of }
        if (width <= available || kids.length < 2) return whole
        const rows: Array<Box> = []
        let row: Array<Box> = []
        let rowW = 0
        const flush = (): void => {
          let rowUp = 0
          let rowDown = 0
          for (const kid of row) {
            rowUp = Math.max(rowUp, kid.up)
            rowDown = Math.max(rowDown, kid.down)
          }
          rows.push({ kind: Kind.Sequence, width: rowW, up: rowUp, down: rowDown, kids: row, text: "", reach: 0, of })
          row = []
          rowW = 0
        }
        for (const kid of kids) {
          if (row.length > 0 && rowW + m.gap + kid.width > Math.max(40, available - 6 * m.arc)) flush()
          rowW += (row.length > 0 ? m.gap : 0) + kid.width
          row.push(kid)
        }
        flush()
        const first = rows[0]
        const last = rows[rows.length - 1]
        if (rows.length < 2 || first === undefined || last === undefined) return whole
        let foldedWidth = 0
        let offset = 0
        for (let i = 0; i < rows.length; i++) {
          const current = rows[i]
          if (current === undefined) continue
          foldedWidth = Math.max(foldedWidth, current.width)
          const prev = rows[i - 1]
          if (prev !== undefined) offset += prev.down + Math.max(m.sep, 2 * m.arc) + current.up
        }
        return { kind: Kind.Folded, width: foldedWidth + 6 * m.arc, up: first.up, down: offset + last.down, kids: rows, text: "", reach: 0, of }
      }
      case "choice": {
        let inner = 0
        let offset = 0
        for (let i = 0; i < kids.length; i++) {
          const current = kids[i]
          if (current === undefined) continue
          inner = Math.max(inner, current.width)
          const prev = kids[i - 1]
          if (prev !== undefined) offset = below(offset, prev, current, m)
        }
        const last = kids[kids.length - 1]
        return {
          kind: Kind.Choice,
          width: inner + 4 * m.arc,
          up: kids[0]?.up ?? 0,
          down: last === undefined ? 0 : offset + last.down,
          kids,
          text: "",
          reach: 0,
          of
        }
      }
      case "optional":
        return bypass(kids[0] ?? emptyBox(of), m, of)
      case "repetition": {
        const kid = kids[0] ?? emptyBox(of)
        const min = node.min
        const max = node.max
        if (min === 1 && max === 1) return kid
        const text = countText(min, max)
        const reach = Math.max(kid.down + m.sep, 2 * m.arc)
        const label = text === "" ? 0 : even(m.measure(text, { size: COUNT_SIZE }))
        const loop: Box = {
          kind: Kind.Loop,
          width: Math.max(kid.width, label) + 2 * m.arc,
          up: kid.up,
          down: reach + (text === "" ? ARROW / 2 + 1 : COUNT_SIZE + 6),
          kids: [kid],
          text,
          reach,
          of
        }
        return min === 0 ? bypass(loop, m, of) : loop
      }
    }
  })
}

/** Segments written the way a track is: lines along an axis, and quarter turns between them. */
class Pen {
  readonly segments: Array<Segment> = []
  x = 0
  y = 0

  constructor(readonly arc: number) {}

  m(x: number, y: number): this {
    this.segments.push(["M", x, y])
    this.x = x
    this.y = y
    return this
  }

  h(x: number): this {
    this.segments.push(["L", x, this.y])
    this.x = x
    return this
  }

  v(y: number): this {
    this.segments.push(["L", this.x, y])
    this.y = y
    return this
  }

  /** A quarter of a circle of the arc's radius, leaving along `from` and arriving along `to`. */
  turn(from: readonly [number, number], to: readonly [number, number]): this {
    const a = this.arc
    const ex = this.x + a * (from[0] + to[0])
    const ey = this.y + a * (from[1] + to[1])
    this.segments.push(["C", this.x + KAPPA * a * from[0], this.y + KAPPA * a * from[1], ex - KAPPA * a * to[0], ey - KAPPA * a * to[1], ex, ey])
    this.x = ex
    this.y = ey
    return this
  }
}

const EAST = [1, 0] as const
const WEST = [-1, 0] as const
const NORTH = [0, -1] as const
const SOUTH = [0, 1] as const

const pictureTitle = (model: Model): string => [model.title, model.accTitle].find((title) => title !== undefined && title.trim() !== "") ?? "Railroad diagram"

const placeRule = (
  key: string,
  box: Box,
  left: number,
  baseline: number,
  m: Metrics,
  track: Pen,
  arrows: Array<Segment>,
  nodes: Array<Mark>
): void => {
  const arc = m.arc
  const line = (x1: number, y: number, x2: number): void => {
    if (x2 > x1) track.m(x1, y).h(x2)
  }
  const stack: Array<Readonly<{ box: Box; x: number; y: number }>> = [{ box, x: left, y: baseline }]
  while (stack.length > 0) {
    const entry = stack.pop()
    if (entry === undefined) break
    const { box: current, x, y } = entry
    const kids = current.kids
    const right = x + current.width
    switch (current.kind) {
      case Kind.Sequence: {
        let kx = right
        for (let i = kids.length - 1; i >= 0; i--) {
          const kid = kids[i]
          if (kid === undefined) continue
          kx -= kid.width
          stack.push({ box: kid, x: kx, y })
          if (i > 0) line(kx - m.gap, y, kx)
          kx -= m.gap
        }
        break
      }
      case Kind.Folded: {
        const begin = x + 2 * arc
        const from = stack.length
        let offset = 0
        line(x, y, begin)
        for (let i = 0; i < kids.length; i++) {
          const kid = kids[i]
          if (kid === undefined) continue
          const ky = y + offset
          stack.push({ box: kid, x: begin, y: ky })
          const next = kids[i + 1]
          if (next !== undefined) {
            const nextOffset = offset + kid.down + Math.max(m.sep, 2 * arc) + next.up
            const mid = y + offset + kid.down + Math.max(m.sep, 2 * arc) / 2
            track.m(begin + kid.width, ky).h(right - 2 * arc).v(mid).h(x + arc).v(y + nextOffset).h(begin)
            arrows.push(["M", begin - ARROW, y + nextOffset - ARROW / 2], ["L", begin, y + nextOffset], ["L", begin - ARROW, y + nextOffset + ARROW / 2], ["Z"])
            offset = nextOffset
          } else {
            track.m(begin + kid.width, ky).h(right - arc).v(y).h(right)
          }
        }
        reverse(stack, from)
        break
      }
      case Kind.Choice: {
        const inner = current.width - 4 * arc
        const railIn = x + arc
        const railOut = right - arc
        const from = stack.length
        let offset = 0
        for (let i = 0; i < kids.length; i++) {
          const kid = kids[i]
          if (kid === undefined) continue
          const prev = kids[i - 1]
          if (prev !== undefined) offset = below(offset, prev, kid, m)
          const ky = y + offset
          const kx = x + 2 * arc + (inner - kid.width) / 2
          const last = i === kids.length - 1
          if (i === 0) {
            line(x, y, kx)
            line(kx + kid.width, y, right)
          } else {
            if (last) track.m(x, y).turn(EAST, SOUTH).v(ky - arc)
            else track.m(railIn, ky - arc)
            track.turn(SOUTH, EAST)
            if (kx > railIn + arc) track.h(kx)
            track.m(kx + kid.width, ky)
            if (kx > railIn + arc) track.h(railOut - arc)
            track.turn(EAST, NORTH)
            if (last) track.v(y + arc).turn(NORTH, EAST)
          }
          stack.push({ box: kid, x: kx, y: ky })
        }
        reverse(stack, from)
        break
      }
      case Kind.Bypass: {
        const kid = kids[0]
        if (kid === undefined) break
        const kx = x + 2 * arc
        line(x, y, kx)
        line(kx + kid.width, y, right)
        track.m(x, y).turn(EAST, NORTH).v(y - current.reach + arc).turn(NORTH, EAST).h(right - 2 * arc).turn(EAST, SOUTH).v(y - arc).turn(SOUTH, EAST)
        stack.push({ box: kid, x: kx, y })
        break
      }
      case Kind.Loop: {
        const kid = kids[0]
        if (kid === undefined) break
        const kx = x + (current.width - kid.width) / 2
        const loopY = y + current.reach
        const middle = x + current.width / 2
        line(x, y, kx)
        line(kx + kid.width, y, right)
        track.m(x + arc, y).turn(WEST, SOUTH).v(loopY - arc).turn(SOUTH, EAST).h(right - arc).turn(EAST, NORTH).v(y + arc).turn(NORTH, WEST)
        arrows.push(["M", middle - ARROW / 2, loopY], ["L", middle + ARROW / 2, loopY - ARROW / 2], ["L", middle + ARROW / 2, loopY + ARROW / 2], ["Z"])
        if (current.text !== "") {
          const countWidth = m.measure(current.text, { size: COUNT_SIZE })
          const countWords = wordsOf(current.text, COUNT_SIZE, m.measure, {})
          nodes.push({
            id: `${key}:count:${current.text}`,
            role: "count",
            of: [...current.of, "max"],
            shape: { type: "text", x: r(middle - countWidth / 2), y: r(loopY + 3), width: r(countWidth), height: r(countWords.height) },
            words: countWords,
            ink: "muted"
          })
        }
        stack.push({ box: kid, x: kx, y })
        break
      }
      default: {
        const words = current.words
        const shape = { type: "box" as const, x: r(x), y: r(y - m.height / 2), width: r(current.width), height: m.height }
        const id = `${key}:${current.text}`
        if (current.kind === Kind.Terminal) {
          nodes.push({ id, role: "terminal", of: current.of, shape: { ...shape, radius: m.height / 2 }, fill: "raised", stroke: "line", strokeWidth: 1.25, words, ink: "fg", press: true })
        } else if (current.kind === Kind.NonTerminal) {
          nodes.push({ id, role: "nonterminal", of: current.of, shape: { ...shape, radius: 6 }, fill: "bg", stroke: "line", strokeWidth: 1.25, words, ink: "fg", press: true })
        } else {
          nodes.push({ id, role: "special", of: current.of, shape: { ...shape, radius: 6 }, fill: "bg", stroke: "line", strokeWidth: 1.25, dash: "dashed", words, ink: "muted", press: true })
        }
      }
    }
  }
}

const drawAt = (model: Model, options: Type.Drawing | undefined, tight: boolean): Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }> => {
  const base = options?.size ?? 16
  const size = Math.round(base * 0.875)
  const headSize = base
  const measure = options?.measure ?? Measure.DEFAULT
  const lineHeight = Math.round(size * 1.5)
  const m: Metrics = {
    measure,
    size,
    padding: 12,
    height: even(lineHeight + 9),
    gap: Math.min(16, tight ? 12 : Infinity),
    sep: 10,
    arc: Math.min(10, tight ? 6 : Infinity)
  }
  const radius = 4
  const arc = m.arc
  const marks: Array<Mark> = []
  // The title is said as written, as every railroad label is, so it is set as one, bold.
  const titleSize = base
  const title = model.title === undefined || model.title === ""
    ? undefined
    : Frame.of({ ...wordsOf(model.title, titleSize, measure, {}), weight: Frame.WEIGHT, width: measure(model.title, { size: titleSize, weight: Frame.WEIGHT }) })
  const titleHeight = title?.height ?? 0
  const headHeight = Math.round(headSize * 1.5)

  let width = title?.words.width ?? 0
  let top = Frame.PAD + titleHeight
  let bottom = Frame.PAD + (title?.words.height ?? 0)
  const rulesOut: Array<Mark> = []
  const room = options?.room === undefined ? 320 : options.room
  const names = Parts.named(model.rules.map((rule) => rule.name))
  model.rules.forEach((rule, ruleIndex) => {
    const key = `rule:${names[ruleIndex]}`
    const box = measureRule(rule.definition, ["rules", ruleIndex, "definition"], m, tight ? Math.max(80, room - 2 * Frame.PAD - 4 * radius - 2 * LEAD - 1) : Infinity)
    const baseline = top + headHeight + HEAD_GAP + box.up
    const start = Frame.PAD + 2 * radius
    const left = start + LEAD
    const end = left + box.width + LEAD
    const track = new Pen(arc)
    const arrows: Array<Segment> = []
    const nodes: Array<Mark> = []
    if (left > start) track.m(start, baseline).h(left)
    if (end > left + box.width) track.m(left + box.width, baseline).h(end)
    placeRule(key, box, left, baseline, m, track, arrows, nodes)

    const name = shown(rule.name)
    const nameWords = { ...wordsOf(name, headSize, measure, {}), weight: 600, align: "start" as const }
    const nameWidth = measure(name, { size: headSize, weight: 600 })
    rulesOut.push({
      id: `${key}:name`,
      role: "rule-name",
      of: ["rules", ruleIndex, "name"],
      shape: { type: "text", x: Frame.PAD, y: r(top + (headHeight - nameWords.height) / 2), width: r(nameWidth), height: r(nameWords.height) },
      words: { ...nameWords, width: nameWidth, lines: nameWords.lines.map((line) => ({ ...line, width: nameWidth })) },
      ink: "fg"
    })
    rulesOut.push({ id: `${key}:track`, role: "track", of: ["rules", ruleIndex, "definition"], shape: { type: "path", segments: track.segments }, stroke: "line", strokeWidth: 1.25 })
    if (arrows.length > 0) rulesOut.push({ id: `${key}:arrows`, role: "arrow", of: ["rules", ruleIndex, "definition"], shape: { type: "path", segments: arrows }, fill: "line" })
    rulesOut.push({ id: `${key}:start`, role: "marker", kind: "start", of: ["rules", ruleIndex], shape: { type: "ellipse", cx: Frame.PAD + radius, cy: baseline, rx: radius, ry: radius }, fill: "line" })
    rulesOut.push({ id: `${key}:end`, role: "marker", kind: "end", of: ["rules", ruleIndex], shape: { type: "ellipse", cx: end + radius, cy: baseline, rx: radius, ry: radius }, fill: "line" })
    // Two parts of a rule that say the same are numbered in the order the rule writes them.
    const ids = Parts.numbered(nodes.map((node) => node.id))
    rulesOut.push(...nodes.map((node, i) => ({ ...node, id: ids[i] ?? node.id })))
    width = Math.max(width, end + 2 * radius - Frame.PAD, nameWidth)
    bottom = baseline + box.down
    top = bottom + m.sep + RULE_GAP
  })

  const totalWidth = Math.ceil(width + 2 * Frame.PAD)
  const totalHeight = Math.ceil(bottom + Frame.PAD)
  marks.push(...Frame.marks(title, totalWidth))
  marks.push(...rulesOut)
  return { marks, width: totalWidth, height: totalHeight }
}

/**
 * The railroad diagram's forms by room: loose, and tight, its tracks drawn closer, in a room at least a pixel wide, as
 * a room of none draws it loose.
 */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "loose", set: {} }, { name: "tight", when: { from: 1 }, set: {} }]

const draw: Type.Type<Model>["draw"] = (model, options) => {
  const chosen = drawAt(model, options, options?.form === "tight")
  return {
    title: pictureTitle(model),
    width: chosen.width,
    height: chosen.height,
    marks: chosen.marks,
    ...(model.accDescr === undefined ? {} : { description: model.accDescr })
  }
}

// ---------------------------------------------------------------------------------------------- words

const times = (min: number, max: number | undefined): string => {
  if (max === undefined) return min === 0 ? "zero or more times" : min === 1 ? "one or more times" : `${min} or more times`
  if (min === max) return min === 1 ? "once" : `exactly ${min} times`
  return min === 0 ? `at most ${max} times` : `${min} to ${max} times`
}

/**
 * A node said as a phrase. A part that is more than a word is put in brackets where it sits inside another.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const phrase = (node: Node, inner = false): string => {
  switch (node.type) {
    case "terminal":
      return `"${node.value}"`
    case "nonterminal":
      return node.name
    case "special":
      return `(${node.text})`
    case "sequence": {
      const text = node.elements.map((element) => phrase(element, true)).join(", then ")
      return inner && node.elements.length > 1 ? `(${text})` : text
    }
    case "choice": {
      const items = node.alternatives.map((alternative) => phrase(alternative, true))
      const text = items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`
      return items.length > 1 ? `one of ${text}` : text
    }
    case "optional":
      return `optionally ${phrase(node.element, true)}`
    case "repetition":
      return `${phrase(node.element, true)} ${times(node.min, node.max)}`
  }
}

/**
 * The railroad diagram as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "railroad",
  title: pictureTitle,
  check,
  draw,
  forms: () => FORMS,
  describe: (model) => {
    const notation = { railroad: "Mermaid's own notation", ebnf: "EBNF", abnf: "ABNF", peg: "a parsing expression grammar" }[model.notation]
    const lines = [Prose.heading(pictureTitle(model)), ""]
    if (model.accDescr !== undefined) lines.push(model.accDescr, "")
    lines.push(`A grammar of ${model.rules.length} rule${model.rules.length === 1 ? "" : "s"}, written in ${notation}.`, "")
    for (const rule of model.rules) lines.push(`- ${rule.name} is ${phrase(rule.definition)}.`)
    return lines.join("\n")
  }
})
