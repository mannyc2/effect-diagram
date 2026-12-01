/**
 * The names the package exports, read by the rule the docs page reads them by (apps/sketches/diagram-docs/exported.ts):
 * each entry point of package.json, the names it exports and, for a namespace it exports, the names that namespace
 * holds, one level down, each with the doc comment it carries where it is declared. `test/exports.test.ts` holds each
 * to a first sentence, and `scripts/conventions.ts` to Effect's tags. TypeScript parses the source, through its API.
 */
import { Effect, FileSystem, Path, type PlatformError } from "effect"
import {
  isClassDeclaration,
  isEnumDeclaration,
  isExportAssignment,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isInterfaceDeclaration,
  isModuleDeclaration,
  isNamespaceExport,
  isNamespaceImport,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableStatement,
  type Node,
  type Statement,
  SyntaxKind
} from "typescript/ast"
import { API } from "typescript/sync"

/** A comment between statements: a line comment's words after its slashes, or a block comment's inside its marks. */
export type Comment = Readonly<{ line: boolean; value: string; start: number; end: number }>

/** A statement, with where its first word starts. */
export type Placed = Readonly<{ node: Statement; start: number; end: number }>

/** A module as the rule reads it: its text, its statements and the comments between them. */
export type Module = Readonly<{ text: string; statements: ReadonlyArray<Placed>; comments: ReadonlyArray<Comment> }>

/**
 * An exported name, the first sentence it says, empty where it says none, and the lines of the doc comment it says it
 * in, with where that is: the file and line of its declaration, or the file of a namespace's module. A type gives way
 * to a value of its name. A namespace an entry exports has its own names as `members`.
 */
export type Row = Readonly<{ name: string; says: string; doc: ReadonlyArray<string>; at?: string | undefined; type: boolean; members?: ReadonlyArray<Row> }>

/** An entry point by its import path, the first sentence it says of itself, and the names it exports. */
export type Entry = Readonly<{ entry: string; says: string; rows: ReadonlyArray<Row> }>

// ------------------------------------------------------------------------------------------ the words

/** The comments in text that holds nothing else, such as the space before a statement's first word. */
const commentsIn = (text: string, from: number, to: number): ReadonlyArray<Comment> =>
  [...text.slice(from, to).matchAll(/\/\/[^\n\r]*|\/\*[\s\S]*?\*\//g)].map((found) => {
    const start = from + found.index
    const line = found[0].startsWith("//")
    return { line, value: found[0].slice(2, line ? undefined : -2), start, end: start + found[0].length }
  })

/** A comment's lines, with a doc comment's stars and the comment's own marks taken off. */
export const linesOf = (comments: ReadonlyArray<Comment>): ReadonlyArray<string> =>
  comments.flatMap((comment) =>
    comment.line
      ? [comment.value]
      : comment.value
          .replace(/^\*/, "")
          .split("\n")
          .map((line) => line.replace(/^\s*\*?/, ""))
  )

/**
 * The first sentence of the first paragraph: up to a full stop outside backticks with a space or the end after it. A
 * paragraph ends at a blank line, a list or an indented line of code; one that ends on a colon ends with a full stop.
 */
export const firstSentence = (lines: ReadonlyArray<string>): string => {
  const kept: Array<string> = []
  for (const line of lines) {
    if (line.trim() === "" || /^\s*- /.test(line) || /^\s{3,}\S/.test(line)) {
      if (kept.length > 0) break
      continue
    }
    kept.push(line.trim())
  }
  const text = kept.join(" ").replace(/\s+/g, " ").trim()
  let isCode = false
  for (let at = 0; at < text.length; at++) {
    const char = text[at]
    if (char === "`") isCode = !isCode
    else if (!isCode && char === "." && (at + 1 === text.length || text[at + 1] === " ") && !/\b(e\.g|i\.e|etc)$/.test(text.slice(0, at))) {
      return text.slice(0, at + 1)
    }
  }
  return text.replace(/:$/, ".")
}

/** Whether two places in the text are on one line or the next, with only spaces between: no blank line. */
const isNext = (text: string, from: number, to: number): boolean => from <= to && text.slice(from, to).trim() === "" && !/\n\s*\n/.test(text.slice(from, to))

/** The comment a statement at `start` carries: the doc comment just before it, or the run of line comments just before it. */
export const docBefore = (module: Module, start: number): ReadonlyArray<Comment> => {
  const before = module.comments.filter((comment) => comment.end <= start)
  const last = before.at(-1)
  if (last === undefined || !isNext(module.text, last.end, start)) return []
  if (!last.line) return last.value.startsWith("*") ? [last] : []
  const run: Array<Comment> = [last]
  for (let index = before.length - 2; index >= 0; index--) {
    const comment = before[index]
    const next = run[0]
    if (comment === undefined || next === undefined || !comment.line || !isNext(module.text, comment.end, next.start)) break
    run.unshift(comment)
  }
  return run
}

/**
 * What a module says of itself: the last doc comment before its first statement, or else the first run of line
 * comments there, or else a run of line comments that stands alone after its imports, with a blank line after it.
 */
export const moduleDoc = (module: Module): ReadonlyArray<string> => {
  const first = module.statements[0]?.start ?? module.text.length
  const head = module.comments.filter((comment) => comment.end <= first)
  const doc = head.filter((comment) => !comment.line && comment.value.startsWith("*")).at(-1)
  if (doc !== undefined) return linesOf([doc])
  const runFrom = (comments: ReadonlyArray<Comment>): ReadonlyArray<Comment> => {
    const run: Array<Comment> = []
    for (const comment of comments) {
      const last = run.at(-1)
      if (!comment.line || (last !== undefined && !isNext(module.text, last.end, comment.start))) break
      run.push(comment)
    }
    return run
  }
  const leading = runFrom(head)
  if (leading.length > 0) return linesOf(leading)
  const imports = module.statements.filter(({ node }) => isImportDeclaration(node)).at(-1)
  const next = module.statements.find(({ start }) => imports !== undefined && start > imports.end)
  if (imports === undefined || next === undefined) return []
  const after = runFrom(module.comments.filter((comment) => comment.start > imports.end && comment.end <= next.start))
  const end = after.at(-1)?.end
  return end !== undefined && !isNext(module.text, end, next.start) ? linesOf(after) : []
}

// ------------------------------------------------------------------------------------------ the code

/** The names a statement declares, each with the node that declares it: a `const`'s, or a declaration's own. */
const declared = (node: Statement): ReadonlyArray<Readonly<{ name: string; node: Node }>> => {
  if (isVariableStatement(node)) return node.declarationList.declarations.flatMap((each) => (isIdentifier(each.name) ? [{ name: each.name.text, node: each }] : []))
  const named =
    isFunctionDeclaration(node) || isClassDeclaration(node) || isInterfaceDeclaration(node) || isTypeAliasDeclaration(node) || isEnumDeclaration(node) || isModuleDeclaration(node) || isImportEqualsDeclaration(node)
      ? node.name
      : undefined
  return named !== undefined && isIdentifier(named) ? [{ name: named.text, node }] : []
}

/** The line a place in a module's text is on, counting from 1. */
const lineOf = (module: Module, at: number): number => module.text.slice(0, at).split("\n").length

/** Whether a statement is written with a keyword before it, such as `export`. */
const carries = (node: Statement, keyword: SyntaxKind): boolean =>
  (isVariableStatement(node) || isFunctionDeclaration(node) || isClassDeclaration(node) || isInterfaceDeclaration(node) || isTypeAliasDeclaration(node) || isEnumDeclaration(node) || isModuleDeclaration(node)) &&
  node.modifiers?.some((modifier) => modifier.kind === keyword) === true

/** A local name's declaration in a module, with the statement that holds it, or the import that brings it in. `imported` is undefined for a namespace. */
type Found = Readonly<{ at: "declared"; node: Node; statement: Placed }> | Readonly<{ at: "imported"; from: string; imported: string | undefined }>

/** Where a module declares or imports a name. */
const find = (module: Module, local: string): Found | undefined => {
  for (const statement of module.statements) {
    const { node } = statement
    if (isImportDeclaration(node)) {
      const from = isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : ""
      const clause = node.importClause
      if (clause?.name?.text === local) return { at: "imported", from, imported: "default" }
      const bindings = clause?.namedBindings
      if (bindings === undefined) continue
      if (isNamespaceImport(bindings)) {
        if (bindings.name.text === local) return { at: "imported", from, imported: undefined }
        continue
      }
      const specifier = bindings.elements.find((each) => each.name.text === local)
      if (specifier !== undefined) return { at: "imported", from, imported: specifier.propertyName?.text ?? local }
      continue
    }
    const found = declared(node).find(({ name }) => name === local)
    if (found !== undefined) return { at: "declared", node: found.node, statement }
  }
  return undefined
}

/**
 * The file a request for the package's own name gives, by the package.json nearest above the module that asks: the
 * file its entry's source condition names. Another package's name isn't followed.
 */
const ownEntry = Effect.fnUntraced(function*(from: string, request: string): Effect.fn.Return<string | undefined, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  let dir = path.dirname(from)
  while (!(yield* fs.exists(path.join(dir, "package.json")))) {
    if (path.dirname(dir) === dir) return undefined
    dir = path.dirname(dir)
  }
  const manifest: Readonly<{ name?: string; exports?: Readonly<Record<string, Target>> }> = JSON.parse(yield* fs.readFileString(path.join(dir, "package.json")))
  const name = manifest.name ?? ""
  if (name === "" || (request !== name && !request.startsWith(`${name}/`))) return undefined
  const target = manifest.exports?.[`.${request.slice(name.length)}`]
  const file = typeof target === "string" ? target : target?.["@effect-diagram/source"]
  return file === undefined || !file.endsWith(".ts") ? undefined : path.join(dir, file)
})

/** The file a module request names, from the module that asks: the file it names, or with .ts added, or a folder's index.ts, or the package's own entry by its name. */
const resolved = Effect.fnUntraced(function*(from: string, request: string): Effect.fn.Return<string | undefined, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  if (!request.startsWith(".")) return yield* ownEntry(from, request)
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const target = path.resolve(path.dirname(from), request)
  if (/\.[cm]?[jt]s$/.test(target)) return target
  return (yield* fs.exists(`${target}.ts`)) ? `${target}.ts` : `${target}/index.ts`
})

/** The module a re-export names, where the statement has one. */
const requestOf = (node: Statement): string | undefined =>
  isExportDeclaration(node) && node.moduleSpecifier !== undefined && isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : undefined

// ------------------------------------------------------------------------------------------ the modules

export type ModuleReader = (file: string) => Effect.Effect<Module, PlatformError.PlatformError, FileSystem.FileSystem>

/** Reads each module once, by its file, as TypeScript parses it. */
export const reader = (api: API): ModuleReader => {
  const known = new Map<string, Module>()
  return Effect.fnUntraced(function*(file: string) {
    const found = known.get(file)
    if (found !== undefined) return found
    const fs = yield* FileSystem.FileSystem
    const source = api.createSourceFile(file, yield* fs.readFileString(file)).sourceFile
    const { text } = source
    const statements = source.statements.map((node) => ({ node, start: node.getStart(source), end: node.end }))
    // The comments outside the statements: the ones before each, and the ones after the last.
    const comments = [...statements.flatMap(({ node, start }) => commentsIn(text, node.pos, start)), ...commentsIn(text, statements.at(-1)?.end ?? 0, text.length)]
    const module = { text, statements, comments }
    known.set(file, module)
    return module
  })
}

/**
 * What a module exports, in the order it writes them, a name once: a value and a type of one name are one row. A
 * namespace lists its own exports while `depth` is above 0, as the page reads an entry with a depth of 1.
 */
const exportsOf = (
  read: ModuleReader,
  file: string,
  depth: number
): Effect.Effect<ReadonlyArray<Row>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const module = yield* read(file)
    const rows: Array<Row> = []
    const add = (row: Row) => {
      const index = rows.findIndex((each) => each.name === row.name)
      const known = rows[index]
      if (known === undefined) rows.push(row)
      else if (known.type) rows[index] = row.says === "" ? { ...row, says: known.says, doc: known.doc, at: known.at } : row
    }
    const unread = (name: string): Row => ({ name, says: "", doc: [], type: false })
    const namespace = (name: string, target: string | undefined): Effect.Effect<Row, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
      Effect.gen(function*() {
        if (target === undefined) return unread(name)
        const doc = moduleDoc(yield* read(target))
        const members = depth > 0 ? yield* exportsOf(read, target, depth - 1) : undefined
        return { name, says: firstSentence(doc), doc, at: target, type: false, ...(members === undefined ? {} : { members }) }
      })
    // `export default` of an expression, or of a declaration with no name: what the statement says of it, or else the module.
    const byDefault = (start: number): Row => {
      const said = linesOf(docBefore(module, start))
      const doc = said.length > 0 ? said : moduleDoc(module)
      return { name: "default", says: firstSentence(doc), doc, at: `${file}:${lineOf(module, start)}`, type: false }
    }
    // A name found in a module, followed through its imports and re-exports to where it's declared.
    const named = (owner: string, local: string, exported: string): Effect.Effect<Row, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
      Effect.gen(function*() {
        const owned = yield* read(owner)
        const found = find(owned, local)
        if (found === undefined) {
          for (const { node } of owned.statements) {
            const request = requestOf(node)
            const clause = isExportDeclaration(node) ? node.exportClause : undefined
            const from = request === undefined ? undefined : yield* resolved(owner, request)
            if (from === undefined) continue
            // `export * from`: the name, where that module has it.
            if (clause === undefined) {
              const row = yield* named(from, local, exported)
              if (row.at !== undefined) return row
              continue
            }
            if (isNamespaceExport(clause)) {
              if (clause.name.text === local) return yield* namespace(exported, from)
              continue
            }
            const specifier = clause.elements.find((each) => each.name.text === local)
            if (specifier !== undefined) return yield* named(from, specifier.propertyName?.text ?? local, exported)
          }
          return unread(exported)
        }
        if (found.at === "imported") {
          const from = yield* resolved(owner, found.from)
          if (from === undefined) return unread(exported)
          return found.imported === undefined ? yield* namespace(exported, from) : yield* named(from, found.imported, exported)
        }
        const doc = linesOf(docBefore(owned, found.statement.start))
        return { name: exported, says: firstSentence(doc), doc, at: `${owner}:${lineOf(owned, found.statement.start)}`, type: isTypeAliasDeclaration(found.node) || isInterfaceDeclaration(found.node) }
      })
    for (const { node, start } of module.statements) {
      if (isExportDeclaration(node)) {
        const request = requestOf(node)
        const target = request === undefined ? undefined : yield* resolved(file, request)
        const clause = node.exportClause
        // `export * from`: all that module exports.
        if (clause === undefined) {
          for (const row of target === undefined ? [] : yield* exportsOf(read, target, depth)) add(row)
        } else if (isNamespaceExport(clause)) {
          add(yield* namespace(clause.name.text, target))
        } else {
          for (const specifier of clause.elements) {
            const exported = specifier.name.text
            const local = specifier.propertyName?.text ?? exported
            add(request === undefined ? yield* named(file, local, exported) : target === undefined ? unread(exported) : yield* named(target, local, exported))
          }
        }
      } else if (isExportAssignment(node)) {
        if (!node.isExportEquals) add(byDefault(start))
      } else if (carries(node, SyntaxKind.ExportKeyword)) {
        const names = declared(node).map(({ name }) => name)
        if (!carries(node, SyntaxKind.DefaultKeyword)) {
          for (const name of names) add(yield* named(file, name, name))
        } else {
          add(names[0] === undefined ? byDefault(start) : yield* named(file, names[0], "default"))
        }
      }
    }
    return rows
  })

type Target = string | Readonly<Record<string, string>>

/** A stylesheet's first comment, as what it says of itself. */
const stylesheetDoc = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(file)
  return (/^\s*\/\*([\s\S]*?)\*\//.exec(text)?.[1] ?? "").split("\n").map((line) => line.replace(/^\s*\*?/, ""))
})

/** The first file, by name, that a pattern such as src/parts/*.ts takes in `folder`, or none. */
const firstOf = Effect.fnUntraced(function*(folder: string, pattern: string) {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const [before = "", after = ""] = pattern.split("*")
  const dir = path.dirname(pattern)
  const entries = yield* fs.readDirectory(path.join(folder, dir))
  const first = entries
    .filter((each) => `${dir}/${each}`.startsWith(before) && each.endsWith(after))
    .map((each) => each.slice(0, each.length - after.length))
    .sort()[0]
  return first === undefined ? undefined : path.join(folder, `${before}${first}${after}`)
})

/**
 * Every entry point of the package in `folder`, in package.json's order, read from the file its `@effect-diagram/source`
 * condition names, and an entry that is a pattern, such as parts/*, from its first file.
 */
const entryPoints = Effect.fnUntraced(function*(read: ModuleReader, folder: string) {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const manifest: Readonly<{ name: string; exports: Readonly<Record<string, Target>> }> = JSON.parse(yield* fs.readFileString(path.join(folder, "package.json")))
  return yield* Effect.forEach(
    Object.entries(manifest.exports),
    Effect.fnUntraced(function*([key, target]): Effect.fn.Return<Entry, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
      const file = (typeof target === "string" ? target : (target["@effect-diagram/source"] ?? target["default"] ?? "")).replace(/^\.\//, "")
      const entry = key === "." ? manifest.name : `${manifest.name}/${key.replace(/^\.\//, "")}`
      if (file.endsWith(".css")) return { entry, says: firstSentence(yield* stylesheetDoc(path.join(folder, file))), rows: [] }
      const targetPath = file.includes("*") ? yield* firstOf(folder, file) : path.join(folder, file)
      if (targetPath === undefined) return { entry, says: "", rows: [] }
      return { entry, says: firstSentence(moduleDoc(yield* read(targetPath))), rows: yield* exportsOf(read, targetPath, 1) }
    })
  )
})

/** The entry points of the package in `folder`, read with a TypeScript of their own, which stops once they're read. */
export const entriesOf = Effect.fnUntraced(function*(folder: string) {
  return yield* Effect.scoped(Effect.gen(function*() {
    const api = yield* Effect.acquireRelease(
      Effect.sync(() => new API({ cwd: folder })),
      (owned) => Effect.sync(() => owned.close())
    )
    return yield* entryPoints(reader(api), folder)
  }))
})
