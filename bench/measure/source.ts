/**
 * What the examples and tests measures read in a source file, parsed with TypeScript 5.9: its imports, its string and
 * template texts, its test calls; and a Mermaid text's first line.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as String from "effect/String"
import { type TypeScript, typescript } from "../lib/ts.ts"
import type { Loose } from "./common.ts"

/** An import or re-export: its specifier, the names it binds, and a namespace or default binding. */
export interface Import {
  readonly specifier: string
  readonly named: ReadonlyArray<string>
  readonly namespace?: string
  readonly default?: string
}

/** A parsed source file. */
export interface Parsed {
  readonly text: string
  readonly imports: ReadonlyArray<Import>
  readonly strings: ReadonlyArray<string>
  /** Test calls by callee: `it`, `test`, or a property chain on one (it.effect, test.skip, ...). */
  readonly calls: ReadonlyArray<string>
}

/** The script kind a file's extension names. */
const kindOf = (ts: TypeScript, file: string) =>
  String.endsWith(file, ".tsx")
    ? ts.ScriptKind.TSX
    : String.endsWith(file, ".jsx")
    ? ts.ScriptKind.JSX
    : /\.[mc]?js$/.test(file)
    ? ts.ScriptKind.JS
    : ts.ScriptKind.TS

/** An import declaration's specifier, the names it binds, and its namespace or default binding. */
const importDeclaration = (ts: TypeScript, node: Loose): Import => {
  const clause = node.importClause
  const named: Array<string> = []
  let namespace: string | undefined
  let def: string | undefined
  if (clause?.name) def = clause.name.text
  const bindings = clause?.namedBindings
  if (bindings && ts.isNamespaceImport(bindings)) namespace = bindings.name.text
  if (bindings && ts.isNamedImports(bindings)) {
    for (const el of bindings.elements) named.push((el.propertyName ?? el.name).text)
  }
  return {
    specifier: node.moduleSpecifier.text,
    named,
    ...(namespace ? { namespace } : {}),
    ...(def ? { default: def } : {})
  }
}

/** A re-export's specifier, and the names it re-exports or its namespace. */
const exportDeclaration = (ts: TypeScript, node: Loose): Import => {
  const named: Array<string> = []
  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    for (const el of node.exportClause.elements) named.push((el.propertyName ?? el.name).text)
  }
  return {
    specifier: node.moduleSpecifier.text,
    named,
    ...(node.exportClause && ts.isNamespaceExport(node.exportClause)
      ? { namespace: node.exportClause.name.text }
      : {})
  }
}

/** A call's callee when it is `it`, `test`, or a property chain on one: `it.effect`, `test.skip`, ... */
const testCallee = (ts: TypeScript, node: Loose): string | undefined => {
  let callee = node.expression
  const chain: Array<string> = []
  while (ts.isPropertyAccessExpression(callee)) {
    chain.unshift(callee.name.text)
    callee = callee.expression
  }
  return ts.isIdentifier(callee) && (callee.text === "it" || callee.text === "test")
    ? Array.join([callee.text, ...chain], ".")
    : undefined
}

/** Every import, string and template text, and test call in a source file's tree. */
const read = (ts: TypeScript, sf: Loose) => {
  const imports: Array<Import> = []
  const strings: Array<string> = []
  const calls: Array<string> = []
  const visit = (node: Loose): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(importDeclaration(ts, node))
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(exportDeclaration(ts, node))
    }
    if (node.kind === ts.SyntaxKind.ImportKeyword && ts.isCallExpression(node.parent)) {
      const arg = node.parent.arguments[0]
      if (arg && ts.isStringLiteral(arg)) imports.push({ specifier: arg.text, named: [] })
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) strings.push(node.text)
    else if (ts.isTemplateExpression(node)) {
      strings.push(node.head.text + node.templateSpans.map((span: Loose) => `\${}${span.literal.text}`).join(""))
    }
    if (ts.isCallExpression(node)) {
      const callee = testCallee(ts, node)
      if (callee !== undefined) calls.push(callee)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { imports, strings, calls }
}

/** A source file parsed with TypeScript: its imports, string and template texts, and test calls. */
export const parseFile = Effect.fn("bench/measure/parseFile")(function*(file: string) {
  const ts = yield* typescript()
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kindOf(ts, file))
  return { text, ...read(ts, sf) } satisfies Parsed
})

/** A Mermaid text's first line: past a `---` front matter block, `%%` lines and blank lines. Needs two lines or more. */
export const mermaidHeader = (text: string): string | undefined => {
  const lines = String.split(text, "\n")
  if (lines.length < 2) return undefined
  const trimmed = (at: number): string | undefined => {
    const line = lines[at]
    return line === undefined ? undefined : String.trim(line)
  }
  let at = 0
  while (at < lines.length && trimmed(at) === "") at++
  if (trimmed(at) === "---") {
    at++
    while (at < lines.length && trimmed(at) !== "---") at++
    at++
  }
  while (at < lines.length && (trimmed(at) === "" || String.startsWith(trimmed(at) ?? "", "%%"))) at++
  return lines[at]
}
