/**
 * The PURE-mark rule (review 1, R1; s1's scripts/pure-marks.ts): every call that runs when a module loads gets
 * `/*#__PURE__*\/`, so a bundler drops what a page does not use. Module-level code is a variable's initializer,
 * `export default`, a class's `extends` clause and its static initializers. Inside it, every call and `new` needs a
 * mark, calls in a marked call's arguments too (Bun keeps a marked call when an argument calls something unmarked);
 * calls inside functions are left alone; a chain needs one mark at its start (its inner calls start where it does).
 * A statement that runs code at the top level (a bare call, an assignment) can't be marked: it is a finding too, as
 * is a tagged template there (Bun has no mark for one). Parsed with TypeScript 5.9's JS API (bench/lib/ts.ts).
 */
import { typescript } from "./ts.ts"

export interface Finding {
  readonly line: number
  readonly column: number
  readonly what: string
  readonly text: string
}

/** Whether a mark stands right before the call's first token. */
const marked = (text: string, start: number): boolean =>
  /\/\*\s*[#@]__PURE__\s*\*\/\s*\(?\s*$/.test(text.slice(Math.max(0, start - 40), start))

export const findings = async (file: string, text: string): Promise<ReadonlyArray<Finding>> => {
  const ts = await typescript()
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const found = new Map<number, Finding>()
  const at = (node: any, what: string): void => {
    const start = node.getStart(sf)
    if (found.has(start)) return
    const { line, character } = sf.getLineAndCharacterOfPosition(start)
    found.set(start, {
      line: line + 1,
      column: character + 1,
      what,
      text: text.slice(start, start + 60).split("\n")[0]!
    })
  }
  const visit = (node: any): void => {
    if (ts.isFunctionLike(node) || ts.isClassExpression(node)) return
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && !marked(text, node.getStart(sf))) {
      at(node, "module-level call without /*#__PURE__*/")
    }
    if (ts.isTaggedTemplateExpression(node)) at(node, "module-level tagged template (no mark keeps it droppable)")
    ts.forEachChild(node, visit)
  }
  const classAt = (node: any): void => {
    for (const clause of node.heritageClauses ?? []) for (const type of clause.types) visit(type.expression)
    for (const member of node.members ?? []) {
      const isStatic = (member.modifiers ?? []).some((m: any) => m.kind === ts.SyntaxKind.StaticKeyword)
      if (ts.isPropertyDeclaration(member) && isStatic && member.initializer !== undefined) visit(member.initializer)
      if (ts.isClassStaticBlockDeclaration(member)) at(member, "static block runs at module load")
    }
  }
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.initializer !== undefined) visit(declaration.initializer)
      }
    } else if (ts.isClassDeclaration(statement)) {
      classAt(statement)
    } else if (ts.isExportAssignment(statement)) {
      visit(statement.expression)
    } else if (
      ts.isExpressionStatement(statement) || ts.isIfStatement(statement) || ts.isIterationStatement(statement, false) ||
      ts.isTryStatement(statement) || ts.isSwitchStatement(statement) || ts.isLabeledStatement(statement) ||
      ts.isThrowStatement(statement) || ts.isBlock(statement)
    ) {
      at(statement, "statement runs code at module load")
    }
  }
  return [...found.values()].sort((a, b) => a.line - b.line || a.column - b.column)
}
