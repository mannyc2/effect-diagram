/**
 * The conventions scan (REWRITE.md at f57f40e5a, step 1): where the package's code isn't yet in Effect's shape, counted, with
 * counts that only fall. Each row is held to what `scripts/conventions.json` keeps for it, as `scripts/lint.ts` holds
 * a rule: more findings than are kept fails, and fewer fails too until the
 * count is lowered, so what a mend saves can't be spent later. It reads the source through TypeScript's API, which
 * runs under Node, so `test/Conventions.test.ts` runs it, and lists a row's findings, each with its file and line,
 * where the row's count rose.
 *
 * The rows:
 * - `tags`: an exported name without Effect's `@category`, `@since` and `@stability` tags in its doc comment, or a
 *   namespace whose module's header has no `@since`, read by the docs page's rule (`scripts/exported.ts`): each
 *   entry point's names and each namespace's, one level down, each declaration once.
 * - `dual`: a function of a public module whose first parameter is one of the core's values (a `Mark`, a `Picture`, a
 *   `View` or a `Type`), which takes more than one argument and isn't written with `Function.dual`.
 * - `optional`: an optional field of an option in a public module, a type named `…Options` or the object type of a
 *   function's parameter, whose type doesn't say `| undefined`, so a caller can't pass on an option it was given.
 * - `gen`: a function whose whole body is one `Effect.gen`, where `Effect.fn` would name it and say it once.
 * - `guards`: an object test written by hand, `typeof x === "object" && x !== null` in either order, where
 *   `Predicate.isObject`, `isObjectOrArray` or `hasProperty` says it.
 * - `tacit`: a function passed by its name alone to one of Effect's `map`, `flatMap`, `tap`, `mapError`, `catch`,
 *   `catchTag` or `forEach`, where an arrow says which argument it takes.
 * - `env`: a read of the environment, `process.env`, or an import of Effect's `Config` or `ConfigProvider`, where a
 *   package takes values and the app reads its environment: a bin takes its settings as flags, as the MCP server
 *   takes `--fonts`.
 *
 * A public module is one outside `src/internal`.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Option, Path } from "effect"
import { Command, Flag } from "effect/cli"
import {
  isArrowFunction,
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isPropertyAccessExpression,
  isPropertySignatureDeclaration,
  isQualifiedName,
  isStringLiteral,
  isTypeReferenceNode,
  isUnionTypeNode,
  isVariableStatement,
  type Node,
  type SourceFile,
  SyntaxKind
} from "typescript/ast"
import { API } from "typescript/sync"
import { entriesOf, type Row } from "./exported.ts"

/** The rows the scan counts, in the order it says them. */
export const ROWS = ["tags", "dual", "optional", "gen", "guards", "tacit", "env"] as const

export type Name = (typeof ROWS)[number]

/** Each row's findings, as `<file>:<line>` and what is found there. */
export type Found = Readonly<Record<Name, ReadonlyArray<string>>>

/** The core's values a data-first function is written over. */
const CORE = new Set(["Mark", "Picture", "View", "Type"])

/** The combinators a callback is passed to. */
const COMBINATORS = new Set(["map", "flatMap", "tap", "mapError", "catch", "catchTag", "forEach"])

const TAGS = ["@category", "@since", "@stability"] as const

/** Effect's modules that read a setting from the environment, by the names they're imported by. */
const CONFIG = new Set(["Config", "ConfigProvider"])

/** Every `.ts` file under a folder, from it, sorted. */
const filesIn = Effect.fnUntraced(function*(folder: string) {
  const fs = yield* FileSystem.FileSystem
  const names = yield* fs.readDirectory(folder, { recursive: true })
  return names.filter((file) => file.endsWith(".ts")).sort()
})

/** Every node under one, the node itself first. */
const walk = (node: Node, visit: (node: Node) => void): void => {
  visit(node)
  node.forEachChild((child) => {
    walk(child, visit)
    return undefined
  })
}

/**
 * Whether an optional field is an option: a field of a type named `…Options`, or of an object type that a function's
 * parameter is written with, through `Readonly<…>`, `&` and `|`.
 */
const isOption = (field: Node): boolean => {
  for (let node = field.parent; node !== undefined; node = node.parent) {
    if (node.kind === SyntaxKind.Parameter) return true
    if (node.kind === SyntaxKind.TypeAliasDeclaration || node.kind === SyntaxKind.InterfaceDeclaration) {
      const name = (node as Node & Readonly<{ name: Node }>).name
      return isIdentifier(name) && name.text.endsWith("Options")
    }
    if (![SyntaxKind.TypeLiteral, SyntaxKind.TypeReference, SyntaxKind.IntersectionType, SyntaxKind.UnionType, SyntaxKind.ParenthesizedType].includes(node.kind)) return false
  }
  return false
}

/** Whether a type says `undefined`, alone or in a union. */
const saysUndefined = (type: Node | undefined): boolean =>
  type !== undefined && (type.kind === SyntaxKind.UndefinedKeyword || (isUnionTypeNode(type) && type.types.some((each) => each.kind === SyntaxKind.UndefinedKeyword)))

/** The last name of a type reference, `Picture` of `Mark.Picture`, or nothing where the type is no reference. */
const referenced = (type: Node | undefined): string | undefined => {
  if (type === undefined || !isTypeReferenceNode(type)) return undefined
  const name = type.typeName
  return isIdentifier(name) ? name.text : isQualifiedName(name) ? name.right.text : undefined
}

/** Whether a call is `Effect.<name>(…)`, with the name one of those given. */
const callsEffect = (node: Node, names: ReadonlySet<string>): boolean =>
  isCallExpression(node) &&
  isPropertyAccessExpression(node.expression) &&
  isIdentifier(node.expression.expression) &&
  node.expression.expression.text === "Effect" &&
  names.has(node.expression.name.text)

/** Whether a body is `Effect.gen(…)`, with `.pipe(…)` after it or not. */
const onlyGen = (body: Node): boolean => {
  if (callsEffect(body, new Set(["gen"]))) return true
  return isCallExpression(body) && isPropertyAccessExpression(body.expression) && body.expression.name.text === "pipe" && callsEffect(body.expression.expression, new Set(["gen"]))
}

const GUARD = /([A-Za-z_.$]+ !== null && typeof [A-Za-z_.$]+ === "object")|(typeof [A-Za-z_.$[\]"]+ === "object" && [A-Za-z_.$[\]"]+ !== null)/g

/** What one source file holds of the code rows. */
const scanFile = (file: string, source: SourceFile, text: string, isPublic: boolean): Omit<Found, "tags"> => {
  const lineOf = (node: Node): number => text.slice(0, node.getStart(source)).split("\n").length
  const dual: Array<string> = []
  const optional: Array<string> = []
  const gen: Array<string> = []
  const tacit: Array<string> = []
  const env: Array<string> = []
  if (isPublic) {
    for (const statement of source.statements) {
      if (!isVariableStatement(statement) || statement.modifiers?.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword) !== true) continue
      for (const declaration of statement.declarationList.declarations) {
        const value = declaration.initializer
        if (value === undefined || !isArrowFunction(value) || value.parameters.length < 2) continue
        const first = referenced(value.parameters[0]?.type)
        if (first !== undefined && CORE.has(first) && isIdentifier(declaration.name)) dual.push(`${file}:${lineOf(declaration)} ${declaration.name.text}`)
      }
    }
  }
  walk(source, (node) => {
    if (isPublic && isPropertySignatureDeclaration(node) && node.postfixToken?.kind === SyntaxKind.QuestionToken && !saysUndefined(node.type) && isOption(node)) {
      optional.push(`${file}:${lineOf(node)} ${node.name.getText(source)}`)
    }
    if (isArrowFunction(node) && node.parameters.length > 0 && onlyGen(node.body)) gen.push(`${file}:${lineOf(node)}`)
    if (callsEffect(node, COMBINATORS) && isCallExpression(node)) {
      const last = node.arguments.at(-1)
      if (last !== undefined && (isIdentifier(last) || isPropertyAccessExpression(last))) tacit.push(`${file}:${lineOf(node)} ${last.getText(source)}`)
    }
    if (isPropertyAccessExpression(node) && isIdentifier(node.expression) && node.expression.text === "process" && node.name.text === "env") env.push(`${file}:${lineOf(node)} process.env`)
    if (isImportDeclaration(node) && isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text
      const named = node.importClause?.namedBindings
      const names = from === "effect" && named !== undefined && isNamedImports(named) ? named.elements.map((element) => (element.propertyName ?? element.name).text) : []
      for (const name of from.startsWith("effect/") ? [from.slice("effect/".length)] : names) if (CONFIG.has(name)) env.push(`${file}:${lineOf(node)} ${name}`)
    }
  })
  const guards = [...text.matchAll(GUARD)].map((found) => `${file}:${text.slice(0, found.index).split("\n").length} ${found[0]}`)
  return { dual, optional, gen, guards, tacit, env }
}

/** Each exported name and namespace the docs page lists, each declaration once, without the tags it should carry. */
const untagged = Effect.fnUntraced(function*(folder: string) {
  const [path, entries] = yield* Effect.zip(Path.Path, entriesOf(folder))
  const seen = new Map<string, string>()
  const visit = (row: Row) => {
    if (row.at === undefined) return
    // A namespace's place is its module's file, with no line.
    const namespace = !/:\d+$/.test(row.at)
    const at = path.relative(folder, row.at.replace(/:\d+$/, "")) + (/:\d+$/.exec(row.at)?.[0] ?? "")
    const key = `${at} ${namespace ? "" : row.name}`
    if (seen.has(key)) return
    const doc = row.doc.join("\n")
    const missing = namespace ? (doc.includes("@since") ? [] : ["@since"]) : TAGS.filter((tag) => !doc.includes(tag))
    seen.set(key, missing.length === 0 ? "" : `${at} ${row.name}: ${missing.join(", ")}`)
  }
  for (const entry of entries) {
    for (const row of entry.rows) {
      visit(row)
      for (const member of row.members ?? []) visit(member)
    }
  }
  return [...seen.values()].filter((said) => said !== "").sort()
})

/** Every row's findings in the package in `folder`. */
export const scan = Effect.fnUntraced(function*(folder: string) {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const src = path.join(folder, "src")
  return yield* Effect.scoped(Effect.gen(function*() {
    const api = yield* Effect.acquireRelease(
      Effect.sync(() => new API({ cwd: folder })),
      (owned) => Effect.sync(() => owned.close())
    )
    const [names, tags] = yield* Effect.zip(filesIn(src), untagged(folder), { concurrent: true })
    const rows = yield* Effect.forEach(
      names,
      Effect.fnUntraced(function*(name) {
        const file = path.join(src, name)
        const text = yield* fs.readFileString(file)
        return scanFile(`src/${name}`, api.createSourceFile(file, text).sourceFile, text, !name.startsWith("internal/"))
      }),
      { concurrency: "unbounded" }
    )
    const all = (row: Exclude<Name, "tags">) => rows.flatMap((each) => each[row])
    return { tags, dual: all("dual"), optional: all("optional"), gen: all("gen"), guards: all("guards"), tacit: all("tacit"), env: all("env") } satisfies Found
  }))
})

/** Each row's count. */
export const counts = (found: Found): Readonly<Record<Name, number>> => Object.fromEntries(ROWS.map((row) => [row, found[row].length])) as Record<Name, number>

/** What to do about each row whose count isn't the one kept, or nothing where every row holds. */
export const asked = (kept: Readonly<Record<string, number>>, now: Readonly<Record<Name, number>>): ReadonlyArray<string> =>
  ROWS.flatMap((row) => {
    const held = kept[row] ?? 0
    const count = now[row]
    if (count === held) return []
    return count > held
      ? [`conventions ${row}: ${count} where ${held} are kept. Mend the ${count - held} new; \`bun scripts/conventions.ts --list ${row}\` lists them.`]
      : [`conventions ${row}: ${count} where ${held} are kept. Write ${count} for it in scripts/conventions.json.`]
  })

/** Path to the kept counts file (`scripts/conventions.json`), resolved through Effect's `Path`. */
export const keptPath = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "conventions.json"))

/** Writes each row's count as the one kept. */
export const write = Effect.fnUntraced(function*(now: Readonly<Record<Name, number>>) {
  const [fs, file] = yield* Effect.zip(FileSystem.FileSystem, keptPath)
  yield* fs.writeFileString(file, `${JSON.stringify(now, null, 2)}\n`)
})

const command = Command.make(
  "conventions",
  {
    list: Flag.String("list").pipe(Flag.optional),
    update: Flag.Boolean("update").pipe(Flag.withDefault(false))
  },
  Effect.fnUntraced(function*({ list, update }) {
    const path = yield* Path.Path
    const found = yield* scan(path.join(import.meta.dirname, ".."))
    const now = counts(found)
    if (Option.isSome(list)) {
      const row = ROWS.find((name) => name === list.value)
      if (row === undefined) return yield* Console.error(`Unknown row "${list.value}". Expected one of: ${ROWS.join(", ")}`)
      for (const item of found[row]) yield* Console.log(item)
      return
    }
    if (update) {
      yield* write(now)
      yield* Console.log("Wrote scripts/conventions.json.")
      return
    }
    for (const row of ROWS) yield* Console.log(`${row}: ${now[row]}`)
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
