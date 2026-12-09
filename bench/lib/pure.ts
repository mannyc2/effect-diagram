/**
 * The PURE-mark rule (review 1, R1; s1's scripts/pure-marks.ts): every call that runs when a module loads gets
 * `/*#__PURE__*\/`, so a bundler drops what a page does not use. Module-level code is a variable's initializer,
 * `export default`, a class's `extends` clause and its static initializers. Inside it, every call and `new` needs a
 * mark, calls in a marked call's arguments too (Bun keeps a marked call when an argument calls something unmarked);
 * calls inside functions are left alone; a chain needs one mark at its start (its inner calls start where it does).
 * A statement that runs code at the top level (a bare call, an assignment) can't be marked: it is a finding too, as
 * is a tagged template there (Bun has no mark for one). Two shapes Bun 1.4.2 keeps however they are marked are
 * findings as well: a read of a call's result (`make().fields`, `make()[0]`; a chain that calls the member,
 * `make().annotate({})`, is dropped and passes), and a spread (`{ ...base }`, even of a literal; `[...xs]` and
 * `f(...xs)` unless what is spread is an array literal). So is a read off one of the module's own bindings (a local
 * `base.fields`, an imported `g.x`) or two levels into a namespace (`Ns.a.b`); a single-level namespace read
 * (`Schema.String`) passes, and so does a read off a global (`Number.MAX_SAFE_INTEGER`), which keeps no package code.
 * Parsed with TypeScript 5.9's JS API (bench/lib/ts.ts).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { type TypeScript, typescript } from "./ts.ts"

export interface Finding {
  readonly line: number
  readonly column: number
  readonly what: string
  readonly text: string
}

// The parser's nodes are typed loosely, as its module is (bench/lib/ts.ts).
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** Whether a mark stands right before the call's first token. */
const marked = (text: string, start: number): boolean =>
  /\/\*\s*[#@]__PURE__\s*\*\/\s*\(?\s*$/.test(String.slice(text, Math.max(0, start - 40), start))

/** One module's parse, and the findings so far, one a position. */
interface Scan {
  readonly ts: TypeScript
  readonly sf: Node
  readonly text: string
  readonly found: Map<number, Finding>
  /** The module's own bindings (declared or imported). */
  readonly bindings: Set<string>
  /** The module's namespace imports; any other name is a global. */
  readonly namespaces: Set<string>
}

const at = (s: Scan, node: Node, what: string): void => {
  const start = node.getStart(s.sf)
  if (s.found.has(start)) return
  const { line, character } = s.sf.getLineAndCharacterOfPosition(start)
  const head = Array.headNonEmpty(String.split(String.slice(s.text, start, start + 60), "\n"))
  s.found.set(start, { line: line + 1, column: character + 1, what, text: head })
}

const bind = (s: Scan, name: Node): void => {
  if (s.ts.isIdentifier(name)) s.bindings.add(name.text)
  else for (const element of name.elements ?? []) if (!s.ts.isOmittedExpression(element)) bind(s, element.name)
}

const bindAll = (s: Scan): void => {
  const ts = s.ts
  for (const statement of s.sf.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause !== undefined) {
      const { name, namedBindings } = statement.importClause
      if (name !== undefined) s.bindings.add(name.text)
      if (namedBindings !== undefined && ts.isNamespaceImport(namedBindings)) s.namespaces.add(namedBindings.name.text)
      else for (const element of namedBindings?.elements ?? []) s.bindings.add(element.name.text)
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) bind(s, declaration.name)
    } else if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) ||
        ts.isImportEqualsDeclaration(statement)) && statement.name !== undefined
    ) {
      s.bindings.add(statement.name.text)
    }
  }
}

/** The expression inside parentheses, `as`, `satisfies` and `!`. */
const bare = (ts: TypeScript, node: Node): Node =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)
    ? bare(ts, node.expression)
    : node

/** Whether a member access is what a call calls (a chain), rather than a value read. */
const called = (ts: TypeScript, node: Node): boolean => {
  let child = node
  while (ts.isParenthesizedExpression(child.parent) || ts.isNonNullExpression(child.parent)) child = child.parent
  return (ts.isCallExpression(child.parent) || ts.isNewExpression(child.parent)) && child.parent.expression === child
}

/** A value read at module level: off a call's result, off one of the module's bindings, or two levels in. */
const read = (s: Scan, node: Node): void => {
  const ts = s.ts
  const object = bare(ts, node.expression)
  const where = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression
  const inner = ts.isPropertyAccessExpression(object) || ts.isElementAccessExpression(object)
    ? bare(ts, object.expression)
    : undefined
  if (ts.isCallExpression(object) || ts.isNewExpression(object)) {
    at(s, where, "module-level read of a call's result (Bun keeps it, marked or not)")
  } else if (ts.isIdentifier(object) && s.bindings.has(object.text)) {
    at(s, where, "module-level read off a local or imported binding (Bun keeps it)")
  } else if (inner !== undefined && ts.isIdentifier(inner) && s.namespaces.has(inner.text)) {
    at(s, where, "module-level read two levels into a namespace (Bun keeps it)")
  }
}

const visit = (s: Scan, node: Node): void => {
  const ts = s.ts
  if (ts.isFunctionLike(node) || ts.isClassExpression(node)) return
  if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && !marked(s.text, node.getStart(s.sf))) {
    at(s, node, "module-level call without /*#__PURE__*/")
  }
  if (ts.isTaggedTemplateExpression(node)) at(s, node, "module-level tagged template (no mark keeps it droppable)")
  if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && !called(ts, node)) read(s, node)
  if (ts.isSpreadAssignment(node)) at(s, node, "module-level object spread (Bun keeps it, even of a literal)")
  if (ts.isSpreadElement(node) && !ts.isArrayLiteralExpression(bare(ts, node.expression))) {
    at(s, node, "module-level spread of a non-literal (Bun keeps it)")
  }
  ts.forEachChild(node, (child: Node) => visit(s, child))
}

const classAt = (s: Scan, node: Node): void => {
  for (const clause of node.heritageClauses ?? []) for (const type of clause.types) visit(s, type.expression)
  for (const member of node.members ?? []) {
    const isStatic = Array.some(member.modifiers ?? [], (m: Node) => m.kind === s.ts.SyntaxKind.StaticKeyword)
    if (s.ts.isPropertyDeclaration(member) && isStatic && member.initializer !== undefined) {
      visit(s, member.initializer)
    }
    if (s.ts.isClassStaticBlockDeclaration(member)) at(s, member, "static block runs at module load")
  }
}

/** A statement that runs code when the module loads, which no mark can drop. */
const runs = (ts: TypeScript, statement: Node): boolean =>
  ts.isExpressionStatement(statement) || ts.isIfStatement(statement) || ts.isIterationStatement(statement, false) ||
  ts.isTryStatement(statement) || ts.isSwitchStatement(statement) || ts.isLabeledStatement(statement) ||
  ts.isThrowStatement(statement) || ts.isBlock(statement)

const byPlace: Order.Order<Finding> = Order.combine(
  Order.mapInput(Order.Number, (f: Finding) => f.line),
  Order.mapInput(Order.Number, (f: Finding) => f.column)
)

/** The rule's findings in one module's text, in source order. */
export const findings = Effect.fn("bench/pure/findings")(function*(file: string, text: string) {
  const ts = yield* typescript()
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const s: Scan = { ts, sf, text, found: new Map(), bindings: new Set(), namespaces: new Set() }
  bindAll(s)
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.initializer !== undefined) visit(s, declaration.initializer)
      }
    } else if (ts.isClassDeclaration(statement)) {
      classAt(s, statement)
    } else if (ts.isExportAssignment(statement)) {
      visit(s, statement.expression)
    } else if (runs(ts, statement)) {
      at(s, statement, "statement runs code at module load")
    }
  }
  return Array.sort(s.found.values(), byPlace)
})
