/**
 * The mutants of `bun run mutate` (bench/mutate.ts): classic one-token changes to a module's runtime code, each a span
 * of its text and the text that replaces it. Parsed with TypeScript 5.9's JS API (bench/lib/ts.ts), so only code is
 * changed: comments (doc comments, `/*#__PURE__*\/` marks) are no nodes, and nothing inside a type, an interface, a
 * type alias or an ambient declaration is visited.
 *
 *   arithmetic   `+` ↔ `-`, `*` ↔ `/`, `%` → `*`, and their assignments (`+=` ↔ `-=`, ...); never a string's `+`
 *   equality     `===` ↔ `!==`, `==` ↔ `!=`
 *   comparison   `<` → `>=`, `<=` → `>`, `>` → `<=`, `>=` → `<`
 *   boundary     `<` ↔ `<=`, `>` ↔ `>=`
 *   logical      `&&` ↔ `||`, `??` → `&&`
 *   negation     `!x` → `x`
 *   boolean      `true` ↔ `false`
 *   conditional  an `if`, loop or `?:` condition forced `true`, then `false` (a literal condition is left alone)
 *   numeric      a number literal ±1 (a negative result in parentheses)
 *   return       `return x` → `return undefined`; a bare `return` that is not its function's last statement removed
 *
 * A package's mutants are its files' in path order, each file's in source order; a sample of them is a seeded shuffle's
 * first N, so a seed and a size name the same mutants on any machine.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { listed } from "./mutate-cover.ts"
import { type TypeScript, typescript } from "./ts.ts"

/** The parser's nodes, typed as loosely as its module (bench/lib/ts.ts). */
type Node = TypeScript

export type Operator =
  | "arithmetic"
  | "equality"
  | "comparison"
  | "boundary"
  | "logical"
  | "negation"
  | "boolean"
  | "conditional"
  | "numeric"
  | "return"

/**
 * One mutant: `original` at [start, end) of `file`'s text becomes `replacement`. Line and column count from 1;
 * `statement` is where the innermost listed statement around it starts (bench/lib/mutate-cover.ts), whose tests are
 * the mutant's.
 */
export interface Mutant {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly start: number
  readonly end: number
  readonly operator: Operator
  readonly original: string
  readonly replacement: string
  readonly statement: number
}

/** Each binary operator's swaps, by operator, as [operator, replacement] pairs. */
const BINARY: Readonly<Record<string, ReadonlyArray<readonly [Operator, string]>>> = {
  "+": [["arithmetic", "-"]],
  "-": [["arithmetic", "+"]],
  "*": [["arithmetic", "/"]],
  "/": [["arithmetic", "*"]],
  "%": [["arithmetic", "*"]],
  "+=": [["arithmetic", "-="]],
  "-=": [["arithmetic", "+="]],
  "*=": [["arithmetic", "/="]],
  "/=": [["arithmetic", "*="]],
  "===": [["equality", "!=="]],
  "!==": [["equality", "==="]],
  "==": [["equality", "!="]],
  "!=": [["equality", "=="]],
  "<": [["comparison", ">="], ["boundary", "<="]],
  "<=": [["comparison", ">"], ["boundary", "<"]],
  ">": [["comparison", "<="], ["boundary", ">="]],
  ">=": [["comparison", "<"], ["boundary", ">"]],
  "&&": [["logical", "||"]],
  "||": [["logical", "&&"]],
  "??": [["logical", "&&"]]
}

/** One file's parse and the mutants found so far. */
interface Scan {
  readonly ts: TypeScript
  readonly sf: Node
  readonly file: string
  readonly text: string
  readonly found: Array<Mutant>
  /** Where the innermost listed statement around the node being visited starts. */
  statement: number
}

const add = (s: Scan, start: number, end: number, operator: Operator, replacement: string): void => {
  const { line, character } = s.sf.getLineAndCharacterOfPosition(start)
  s.found.push({
    file: s.file,
    line: line + 1,
    column: character + 1,
    start,
    end,
    operator,
    original: String.slice(s.text, start, end),
    replacement,
    statement: s.statement
  })
}

/** Code with no runtime meaning: a type, or a declaration only the checker reads. */
const typeOnly = (ts: TypeScript, node: Node): boolean =>
  ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
  ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ||
  Array.some(node.modifiers ?? [], (m: Node) => m.kind === ts.SyntaxKind.DeclareKeyword)

/** A string's `+`: either side a string literal or a template. */
const concatenates = (ts: TypeScript, node: Node): boolean =>
  Array.some(
    [node.left, node.right],
    (side: Node) =>
      ts.isStringLiteral(side) || ts.isNoSubstitutionTemplateLiteral(side) || ts.isTemplateExpression(side)
  )

const binary = (s: Scan, node: Node): void => {
  const token = node.operatorToken
  const text = s.ts.tokenToString(token.kind) ?? ""
  if ((text === "+" || text === "+=") && concatenates(s.ts, node)) return
  for (const [operator, replacement] of BINARY[text] ?? []) {
    add(s, token.getStart(s.sf), token.end, operator, replacement)
  }
}

const isLiteral = (ts: TypeScript, node: Node): boolean =>
  node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword

/** A condition forced each way, unless it is a literal already (the boolean operator has that one). */
const condition = (s: Scan, node: Node): void => {
  if (node === undefined || isLiteral(s.ts, node)) return
  const start = node.getStart(s.sf)
  const end = node.end
  add(s, start, end, "conditional", "true")
  add(s, start, end, "conditional", "false")
}

/** A number's text after ±1, in parentheses when negative so `0 ** 2` stays valid as `(-1) ** 2`. */
const shifted = (value: number): string => value < 0 ? `(${value})` : `${value}`

const numeric = (s: Scan, node: Node): void => {
  if (s.ts.isPropertyName(node) && node.parent?.name === node) return
  const value = Option.filter(Number.parse(String.replaceAll(node.text, "_", "")), globalThis.Number.isFinite)
  if (Option.isNone(value)) return
  const start = node.getStart(s.sf)
  const end = node.end
  add(s, start, end, "numeric", shifted(value.value + 1))
  add(s, start, end, "numeric", shifted(value.value - 1))
}

/** A bare `return` that ends its function's body changes nothing when removed. */
const lastOfBody = (s: Scan, node: Node): boolean => {
  const block = node.parent
  return s.ts.isBlock(block) && s.ts.isFunctionLike(block.parent) &&
    Option.exists(Array.last(block.statements), (last) => last === node)
}

const returned = (s: Scan, node: Node): void => {
  const start = node.getStart(s.sf)
  const end = node.end
  if (node.expression === undefined) {
    if (!lastOfBody(s, node)) add(s, start, end, "return", ";")
    return
  }
  if (s.ts.isIdentifier(node.expression) && node.expression.text === "undefined") return
  add(s, node.expression.getStart(s.sf), node.expression.end, "return", "undefined")
}

const visit = (s: Scan, node: Node): void => {
  const ts = s.ts
  if (typeOnly(ts, node)) return
  const outer = s.statement
  if (listed(ts, node)) s.statement = node.getStart(s.sf)
  if (ts.isBinaryExpression(node)) binary(s, node)
  else if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    add(s, node.getStart(s.sf), node.operand.getStart(s.sf), "negation", "")
  } else if (isLiteral(ts, node)) {
    add(s, node.getStart(s.sf), node.end, "boolean", node.kind === ts.SyntaxKind.TrueKeyword ? "false" : "true")
  } else if (ts.isNumericLiteral(node)) numeric(s, node)
  else if (ts.isReturnStatement(node)) returned(s, node)
  else if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
    condition(s, node.expression)
  } else if (ts.isForStatement(node) || ts.isConditionalExpression(node)) condition(s, node.condition)
  ts.forEachChild(node, (child: Node) => visit(s, child))
  s.statement = outer
}

const bySpan: Order.Order<Mutant> = Order.combine(
  Order.mapInput(Order.Number, (m: Mutant) => m.start),
  Order.mapInput(Order.Number, (m: Mutant) => m.end)
)

/** A module's mutants in source order (a span's mutants in the order its operator lists them). */
export const mutantsOf = Effect.fn("bench/mutants/mutantsOf")(function*(file: string, text: string) {
  const ts = yield* typescript()
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const s: Scan = { ts, sf, file, text, found: [], statement: -1 }
  ts.forEachChild(sf, (child: Node) => visit(s, child))
  return Array.sort(s.found, bySpan)
})

/** The module's text with the mutant in place. */
export const apply = (text: string, m: Mutant): string =>
  `${String.slice(text, 0, m.start)}${m.replacement}${String.slice(text, m.end)}`

/** Mulberry32: a small seeded generator of numbers in [0, 1), the same on every machine. */
const generator = (seed: number): () => number => {
  const state = { a: seed >>> 0 }
  return () => {
    state.a = (state.a + 0x6d2b79f5) >>> 0
    const t1 = Math.imul(state.a ^ (state.a >>> 15), state.a | 1)
    const t2 = (t1 + Math.imul(t1 ^ (t1 >>> 7), t1 | 61)) ^ t1
    return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The first `size` of a seeded Fisher-Yates shuffle, back in the order given; all of them, in that order, when `size`
 * is at least their number.
 */
export const sample = <A>(all: ReadonlyArray<A>, size: number, seed: number): ReadonlyArray<A> => {
  if (size >= all.length) return all
  const next = generator(seed)
  const order = Array.range(0, all.length - 1)
  for (let i = 0; i < size; i++) {
    const j = i + Math.floor(next() * (all.length - i))
    const a = order[i]!
    const b = order[j]!
    order[i] = b
    order[j] = a
  }
  const kept = Array.sort(Array.take(order, size), Order.Number)
  return Array.map(kept, (i) => all[i]!)
}
