/**
 * Which test files run a mutant's code, for `bun run mutate` (bench/mutate.ts): the clean run serves every module of
 * `packages/*\/src` with a hit before each statement of a statement list (a block, a module, a `case`) and before the
 * body of each one-line arrow (`(x) => x + 1`), so each test file reports what it ran. A mutant's place is the
 * innermost of these around it; the tests that ran that place are its tests. Other code a statement holds without
 * running it (a default argument) counts as run with the statement, so a test is never left out that could reach the
 * mutant.
 *
 * The hits are kept on `globalThis` under a name no module uses; vitest isolates each test file (its default), so a
 * file's hits are its own, its imports' module-level statements included. Plain functions over the parser's module,
 * which the caller passes in: the clean run's vite plugin calls them under Node, bench/lib/mutants.ts under Bun.
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as String from "effect/String"
import type { TypeScript } from "./ts.ts"

/** The parser's nodes, typed as loosely as its module (bench/lib/ts.ts). */
type Node = TypeScript

/** The global the hits are kept on: module path (from the root) to the starts of the statements run. */
export const HITS = "__effectDiagramMutateHits"

/** The function each served module declares and calls with a statement's start. */
const HIT = "__effectDiagramMutateHit"

/** Code the checker alone reads, which no test runs. */
const declaresOnly = (ts: TypeScript, node: Node): boolean =>
  ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
  (ts.isFunctionDeclaration(node) && node.body === undefined) ||
  Array.some(node.modifiers ?? [], (m: Node) => m.kind === ts.SyntaxKind.DeclareKeyword)

/** A statement in a statement list, which a hit can stand before. */
export const listed = (ts: TypeScript, node: Node): boolean => {
  const parent = node.parent
  return parent !== undefined && !declaresOnly(ts, node) &&
    (ts.isSourceFile(parent) || ts.isBlock(parent) || ts.isModuleBlock(parent) || ts.isCaseOrDefaultClause(parent)) &&
    Array.contains(parent.statements, node)
}

/** The body of a one-line arrow, which runs only when the arrow is called. */
const isBody = (ts: TypeScript, node: Node): boolean =>
  node.parent !== undefined && ts.isArrowFunction(node.parent) && node.parent.body === node && !ts.isBlock(node)

/** Code a hit is counted for: a listed statement, or a one-line arrow's body. */
export const isPlace = (ts: TypeScript, node: Node): boolean => listed(ts, node) || isBody(ts, node)

/** A module's places, in source order. */
const placesOf = (ts: TypeScript, sf: Node): ReadonlyArray<Node> => {
  const found: Array<Node> = []
  const visit = (node: Node): void => {
    if (isPlace(ts, node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return Array.sort(found, Order.mapInput(Order.Number, (node: Node) => node.getStart(sf)))
}

/** The starts of a module's places, in source order. */
export const starts = (ts: TypeScript, sf: Node): ReadonlyArray<number> =>
  Array.map(placesOf(ts, sf), (node) => node.getStart(sf))

const byPlace: Order.Order<readonly [number, string]> = Order.mapInput(Order.Number, ([at]) => at)

/**
 * The module's text with a hit before each place and the hit's function declared at its end (a function declaration,
 * so a hit runs even before the module's body does, through an import cycle). `file` is the module's path from the
 * root, the key its hits are kept under. A statement's hit starts with a name and ends with `;`, and a body's stands
 * with it in parentheses, so no code around them reads differently.
 */
export const instrument = (ts: TypeScript, file: string, text: string): string => {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const added = Array.sort(
    Array.flatMap(placesOf(ts, sf), (node): ReadonlyArray<readonly [number, string]> => {
      const at = node.getStart(sf)
      return isBody(ts, node) ? [[at, `(${HIT}(${at}),`], [node.end, ")"]] : [[at, `${HIT}(${at});`]]
    }),
    byPlace
  )
  const pieces = Array.map(
    Array.zip(Array.prepend(added, [0, ""] as const), Array.append(Array.map(added, ([at]) => at), text.length)),
    ([[from, hit], to]) => `${hit}${String.slice(text, from, to)}`
  )
  const key = String.replaceAll(String.replaceAll(file, "\\", "\\\\"), "\"", "\\\"")
  return `${Array.join(pieces, "")}\nfunction ${HIT}(at) { const all = (globalThis.${HITS} ??= new Map()); ` +
    `let own = all.get("${key}"); if (own === undefined) { own = new Set(); all.set("${key}", own) } own.add(at) }\n`
}
