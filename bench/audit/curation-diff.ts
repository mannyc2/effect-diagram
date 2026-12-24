/**
 * The curation diff (FINISH.md goal 1): each curation sheet's export lists (specs/curation/01–05) against what the
 * packages export. Nothing is built or written; it prints tables and exits 1 while they differ.
 *
 * What a sheet lists: every `export` in a `ts` block under a "Complete Public Surface" heading. The names belong to
 * the modules the block's heading names (`@effect-diagram/layout/Solver`; a package alone is all its modules); a
 * comment line that names a module by its full path narrows the block to it from there on, and an
 * `export declare namespace X { … }` whose name is one of the package's modules lists that module's names. A
 * heading that names no module of a package (the hosts' adapters) is not checked, and said so.
 *
 * What is built: the names each `@effect-diagram/*` entry exports (TypeScript 5.9's checker, `getExportsOfModule`),
 * read from the source each entry builds from, so no build is needed: the build emits each entry's declarations from
 * that file and strips nothing. The umbrella's paths re-export those modules: each is held to export its module's
 * names, name for name.
 *
 * A difference a sheet records is not a failure: a row of a sheet's "Recorded export differences" table names a
 * module, the names and why (kept from v1, added since the sheet was written, deferred, or dropped by decision). A
 * record nothing needs any more is printed, so the tables stay honest.
 *
 *   bun bench/audit/curation-diff.ts            the tables; exits 1 on a difference no sheet records
 *   bun bench/audit/curation-diff.ts --names    every difference by name, not only the first few a row
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { hasFlag } from "../lib/cli.ts"
import * as Host from "../lib/host.ts"
import { mdTable } from "../lib/md.ts"
import { type TypeScript, typescript } from "../lib/ts.ts"
import { entries, type Entry, finish, ROOT, SOURCE, unscoped } from "../lib/workspace.ts"

const UMBRELLA = "effect-diagram"
const SCOPE = "@effect-diagram/"

/** What is built: each module's names by its key (`scene/Scene`), and each umbrella path's with the module it mirrors. */
interface Built {
  readonly modules: Readonly<Record<string, ReadonlyArray<string>>>
  readonly umbrella: Readonly<Record<string, { readonly names: ReadonlyArray<string>; readonly mirrors: string }>>
}

/** A name a sheet lists: where, and the modules it may be exported from. */
interface Listed {
  readonly sheet: string
  readonly scope: ReadonlyArray<string>
  readonly name: string
}

/** A difference a sheet records: the module and the name. */
interface Recorded {
  readonly sheet: string
  readonly module: string
  readonly name: string
}

interface Sheet {
  readonly listed: ReadonlyArray<Listed>
  readonly recorded: ReadonlyArray<Recorded>
  readonly unchecked: ReadonlyArray<string>
}

const keyOf = (entry: Entry): string =>
  entry.subpath === "." ? unscoped(entry.pkg.name) : `${unscoped(entry.pkg.name)}/${String.slice(2)(entry.subpath)}`

const MIRROR = /^export \* from "@effect-diagram\/([^"]+)"/gm

/** The module an umbrella file re-exports whole, when that is all it does. */
const mirrorOf = (text: string): string => {
  const found = Array.fromIterable(String.matchAll(MIRROR)(text))
  return found.length === 1 ? found[0]?.[1] ?? "" : ""
}

/** Every entry's exported names, by the checker. */
const builtOf = Effect.fnUntraced(function*() {
  const fs = yield* FileSystem.FileSystem
  const ts: TypeScript = yield* typescript()
  const ours = Array.filter(
    yield* entries(),
    (e) => e.pkg.name === UMBRELLA || String.startsWith(SCOPE)(e.pkg.name)
  )
  const files = Array.map(ours, (e) => e.file)
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    customConditions: [SOURCE],
    jsx: ts.JsxEmit.Preserve,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    types: [],
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts"]
  })
  const checker = program.getTypeChecker()
  const namesOf = (file: string): ReadonlyArray<string> => {
    const source = program.getSourceFile(file)
    const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source)
    const names: ReadonlyArray<string> = symbol === undefined
      ? []
      : Array.map(checker.getExportsOfModule(symbol), (s: TypeScript): string => s.name)
    return Array.sort(Array.filter(names, (name) => name !== "default"), String.Order)
  }
  const read = yield* Effect.forEach(ours, (e) =>
    Effect.map(
      e.pkg.name === UMBRELLA ? fs.readFileString(e.file) : Effect.succeed(""),
      (text) => ({ entry: e, names: namesOf(e.file), mirrors: mirrorOf(text) })
    ), { concurrency: 1 })
  const umbrella = Array.filter(read, (r) => r.entry.pkg.name === UMBRELLA)
  const scoped = Array.filter(read, (r) => r.entry.pkg.name !== UMBRELLA)
  return {
    entries: ours.length,
    typescript: ts.version as string,
    built: {
      modules: Record.fromEntries(Array.map(scoped, (r) => [keyOf(r.entry), r.names] as const)),
      umbrella: Record.fromEntries(
        Array.map(umbrella, (r) => [keyOf(r.entry), { names: r.names, mirrors: r.mirrors }] as const)
      )
    } satisfies Built
  }
})

// The sheets ----------------------------------------------------------------------------------------------------------

const TOKEN = /`([^`]+)`/g
const COMMENTED = /(`@effect-diagram\/[a-z-]+\/[A-Za-z/]+`)\s*\([^)]*\)/g

/**
 * The modules a heading or a comment names. A full path names its module; a package alone, all of its modules; an
 * umbrella path, the module it mirrors; and, in a heading, a bare name (`FrameClock`, `Assets.layerHttp`) the module
 * of that name in the package named before it, or the one the umbrella has under it.
 */
const modulesNamed = (text: string, built: Built, bare: boolean): ReadonlyArray<string> => {
  const has = (key: string): boolean => Record.has(built.modules, key)
  const mirrored = (key: string): ReadonlyArray<string> => {
    const to = built.umbrella[`${UMBRELLA}/${key}`]?.mirrors ?? ""
    return has(to) ? [to] : []
  }
  let pkg = ""
  const out: Array<string> = []
  // What follows a module's own path in brackets is said of it, not listed with it.
  for (const match of String.matchAll(TOKEN)(String.replace(COMMENTED, "$1")(text))) {
    const token = match[1] ?? ""
    const scoped = /^@effect-diagram\/([a-z-]+)(?:\/([A-Za-z/]+))?$/.exec(token)
    const under = /^effect-diagram\/([A-Za-z/]+)$/.exec(token)
    if (scoped !== null) {
      pkg = scoped[1] ?? ""
      const prefix = `${pkg}/`
      if (scoped[2] === undefined) out.push(...Array.filter(Record.keys(built.modules), String.startsWith(prefix)))
      else if (has(prefix + scoped[2])) out.push(prefix + scoped[2])
    } else if (under !== null) out.push(...mirrored(under[1] ?? ""))
    else if (bare && /^[A-Za-z][A-Za-z/]*(\.[A-Za-z]+)?$/.test(token)) {
      const name = String.replace(/\..*$/, "")(token)
      out.push(...(has(`${pkg}/${name}`) ? [`${pkg}/${name}`] : mirrored(name)))
    }
  }
  return Array.dedupe(out)
}

const has = (node: TypeScript, kind: number): boolean =>
  Array.some((node.modifiers ?? []) as ReadonlyArray<TypeScript>, (m) => m.kind === kind)

/** The names a statement exports. */
const exportedBy = (ts: TypeScript, node: TypeScript): ReadonlyArray<string> => {
  if (ts.isExportDeclaration(node)) {
    const clause = node.exportClause
    if (clause === undefined) return []
    return ts.isNamedExports(clause)
      ? Array.map(clause.elements as ReadonlyArray<TypeScript>, (e): string => e.name.text)
      : [clause.name.text]
  }
  if (!has(node, ts.SyntaxKind.ExportKeyword)) return []
  if (ts.isVariableStatement(node)) {
    const declarations: ReadonlyArray<TypeScript> = node.declarationList.declarations
    return Array.filter(Array.map(declarations, (d): string => d.name.text ?? ""), String.isNonEmpty)
  }
  return node.name?.text === undefined ? [] : [node.name.text]
}

/** The names one `ts` block lists, each with the modules it may be exported from. */
const listedIn = (
  ts: TypeScript,
  sheet: string,
  code: string,
  heading: ReadonlyArray<string>,
  built: Built
): ReadonlyArray<Listed> => {
  const lines = String.split(code, "\n")
  // A comment that names a module by its path narrows the block to it, from its line on.
  const narrowed = Array.filterMap(lines, (line, at) => {
    const named = String.startsWith("//")(line) ? modulesNamed(line, built, false) : []
    return named.length > 0 ? Result.succeed({ at, scope: named }) : Result.failVoid
  })
  const scopeAt = (line: number): ReadonlyArray<string> =>
    Option.match(Array.findLast(narrowed, (n) => n.at <= line), { onNone: () => heading, onSome: (n) => n.scope })
  const packages = Array.dedupe(Array.map(heading, (key) => String.split(key, "/")[0] ?? ""))
  const source = ts.createSourceFile("sheet.ts", code, ts.ScriptTarget.Latest, true)
  const out: Array<Listed> = []
  for (const node of source.statements as ReadonlyArray<TypeScript>) {
    const scope = scopeAt(source.getLineAndCharacterOfPosition(node.getStart()).line)
    // `export declare namespace Story { … }` stands for the module `core/Story`.
    const wraps = ts.isModuleDeclaration(node) && has(node, ts.SyntaxKind.DeclareKeyword)
      ? Array.findFirst(packages, (pkg) => Record.has(built.modules, `${pkg}/${node.name.text}`))
      : Option.none<string>()
    if (Option.isSome(wraps) && node.body?.statements !== undefined) {
      const module = `${wraps.value}/${node.name.text}`
      for (const inner of node.body.statements as ReadonlyArray<TypeScript>) {
        out.push(...Array.map(exportedBy(ts, inner), (name) => ({ sheet, scope: [module], name })))
      }
    } else out.push(...Array.map(exportedBy(ts, node), (name) => ({ sheet, scope, name })))
  }
  return out
}

/** A record's row: the module in its first cell, the names in its second. */
const RECORD = /^\|\s*`(?:@effect-diagram\/)?([^`]+)`\s*\|([^|]+)\|/

/** One sheet: the names its public-surface blocks list, the differences it records, the headings it names no module in. */
const readSheet = (ts: TypeScript, sheet: string, text: string, built: Built): Sheet => {
  const listed: Array<Listed> = []
  const recorded: Array<Recorded> = []
  const unchecked: Array<string> = []
  let surface = false
  let records = false
  let heading = ""
  let scope: ReadonlyArray<string> = []
  let block: Array<string> | undefined
  for (const line of String.split(text, "\n")) {
    if (block !== undefined) {
      if (String.startsWith("```")(line)) {
        if (scope.length > 0) listed.push(...listedIn(ts, sheet, Array.join(block, "\n"), scope, built))
        else if (/^export /m.test(Array.join(block, "\n"))) unchecked.push(`${sheet}: ${heading}`)
        block = undefined
      } else block.push(line)
    } else if (String.startsWith("## ")(line)) {
      surface = String.includes("Complete Public Surface")(line)
      records = String.includes("Recorded export differences")(line)
      scope = []
    } else if (surface && String.startsWith("### ")(line)) {
      heading = String.trim(String.replace(/^#+\s*/, "")(line))
      scope = modulesNamed(heading, built, true)
    } else if (surface && String.startsWith("```ts")(line)) block = []
    else if (records) {
      const row = RECORD.exec(line)
      const names = Array.fromIterable(String.matchAll(TOKEN)(row?.[2] ?? ""))
      recorded.push(...Array.map(names, (name) => ({ sheet, module: row?.[1] ?? "", name: name[1] ?? "" })))
    }
  }
  return { listed, recorded, unchecked }
}

// The difference ------------------------------------------------------------------------------------------------------

/** A name a sheet lists that none of its modules exports, and the modules elsewhere that export one of that name. */
interface Missing extends Listed {
  readonly elsewhere: ReadonlyArray<string>
}

/** A module's names no sheet lists under it. */
interface Extra {
  readonly module: string
  readonly built: number
  readonly listed: number
  readonly names: ReadonlyArray<string>
}

const exports = (built: Built, module: string, name: string): boolean =>
  Array.contains(built.modules[module] ?? [], name)

const label = (scope: ReadonlyArray<string>): string => {
  const pkg = String.split(scope[0] ?? "", "/")[0] ?? ""
  const names = Array.map(scope, (key) => String.slice(pkg.length + 1)(key))
  return scope.length === 1 ? scope[0] ?? "" : `${pkg}/{${Array.join(names, ",")}}`
}

/** The names of `names` no record of `module` covers. */
const unrecorded = (
  recorded: ReadonlyArray<Recorded>,
  modules: ReadonlyArray<string>,
  name: string
): boolean => !Array.some(recorded, (r) => r.name === name && Array.contains(modules, r.module))

const some = (names: ReadonlyArray<string>, all: boolean): string =>
  all || names.length <= 12
    ? Array.join(names, ", ")
    : `${Array.join(Array.take(names, 12), ", ")}, … (${names.length - 12} more: --names)`

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const ts: TypeScript = yield* typescript()
  const all = hasFlag("--names")
  const { built, entries: count, typescript: version } = yield* builtOf()
  const dir = path.join(ROOT, "specs/curation")
  const files = Array.sort(
    Array.filter(yield* fs.readDirectory(dir), (name) => /^0[1-5]-.*\.md$/.test(name)),
    String.Order
  )
  const sheets = yield* Effect.forEach(files, (file) =>
    Effect.map(
      fs.readFileString(path.join(dir, file)),
      (text) => [String.slice(0, 2)(file), readSheet(ts, String.slice(0, 2)(file), text, built)] as const
    ), { concurrency: 1 })
  const listed = Array.dedupeWith(
    Array.flatMap(sheets, ([, sheet]) => sheet.listed),
    (a: Listed, b: Listed) => a.sheet === b.sheet && a.name === b.name && label(a.scope) === label(b.scope)
  )
  const recorded = Array.flatMap(sheets, ([, sheet]) => sheet.recorded)
  const modules = Record.keys(built.modules)

  const missing = Array.filterMap(
    listed,
    (item): Result.Result<Missing, void> =>
      Array.some(item.scope, (module) => exports(built, module, item.name))
        ? Result.failVoid
        : Result.succeed({
          ...item,
          elsewhere: Array.filter(modules, (module) => exports(built, module, item.name))
        })
  )
  const covered = Array.dedupe(Array.flatMap(listed, (item) => item.scope))
  const extras = Array.filterMap(Array.sort(covered, String.Order), (module): Result.Result<Extra, void> => {
    const names = built.modules[module] ?? []
    const under = Array.filter(listed, (item) => Array.contains(item.scope, module))
    const unlisted = Array.filter(names, (name) => !Array.some(under, (item) => item.name === name))
    return unlisted.length === 0
      ? Result.failVoid
      : Result.succeed({ module, built: names.length, listed: names.length - unlisted.length, names: unlisted })
  })
  const uncurated = Array.filter(Array.sort(modules, String.Order), (module) => !Array.contains(covered, module))
  type Row = readonly [path: string, module: string, difference: string]
  const umbrella = Array.filterMap(Record.toEntries(built.umbrella), ([key, at]): Result.Result<Row, void> => {
    if (at.mirrors === "") return Result.failVoid
    const theirs = built.modules[at.mirrors]
    if (theirs === undefined) return Result.succeed([key, at.mirrors, "no such module"])
    const lacks = Array.difference(theirs, at.names)
    const adds = Array.difference(at.names, theirs)
    return lacks.length + adds.length === 0
      ? Result.failVoid
      : Result.succeed(
        [key, at.mirrors, `lacks ${some(lacks, all) || "none"}; adds ${some(adds, all) || "none"}`] as const
      )
  })
  const mirrored = Array.filter(Record.values(built.umbrella), (at) => at.mirrors !== "").length
  const unmirrored = Array.filter(
    modules,
    (module) => !Array.some(Record.values(built.umbrella), (at) => at.mirrors === module)
  )

  const openMissing = Array.filter(missing, (m) => unrecorded(recorded, m.scope, m.name))
  const openExtra = Array.flatMap(
    extras,
    (e) => Array.map(Array.filter(e.names, (name) => unrecorded(recorded, [e.module], name)), (name) => [e, name])
  )
  const stale = Array.filter(
    recorded,
    (r) =>
      !Array.some(missing, (m) => m.name === r.name && Array.contains(m.scope, r.module)) &&
      !Array.some(extras, (e) => e.module === r.module && Array.contains(e.names, r.name))
  )

  const say = (text: string) => Console.log(text)
  yield* say(
    `curation-diff: specs/curation/${
      Array.join(files, ", ")
    } against the source each entry builds from: ${count} entries, TypeScript ${version}\n`
  )
  yield* say(mdTable(
    ["Sheet", "Names listed", "Built as listed", "Listed, not built", "of them recorded", "Records"],
    Array.map(sheets, ([sheet, read]) => {
      const mine = Array.filter(listed, (item) => item.sheet === sheet)
      const gone = Array.filter(missing, (m) => m.sheet === sheet)
      const open = Array.filter(openMissing, (m) => m.sheet === sheet)
      return [
        sheet,
        `${mine.length}`,
        `${mine.length - gone.length}`,
        `${gone.length}`,
        `${gone.length - open.length}`,
        `${read.recorded.length}`
      ]
    })
  ))

  yield* say(`\n## Listed in a sheet, not built (${missing.length}; ${openMissing.length} not recorded)\n`)
  const groups = Array.groupBy(missing, (m) => `${m.sheet} | ${label(m.scope)}`)
  yield* say(mdTable(
    ["Sheet", "Listed under", "Names", "Not built (* recorded; → a module that exports the name)"],
    Array.map(
      Array.sort(Record.toEntries(groups), Order.mapInput(String.Order, ([key]: readonly [string, unknown]) => key)),
      ([key, items]) => {
        const names = Array.map(
          items,
          (m) =>
            `${m.name}${unrecorded(recorded, m.scope, m.name) ? "" : "*"}${
              m.elsewhere.length > 0 ? ` → ${Array.join(Array.take(m.elsewhere, 2), "/")}` : ""
            }`
        )
        return [...String.split(key, " | "), `${items.length}`, Array.join(names, ", ")]
      }
    ),
    ["l", "l", "r", "l"]
  ))

  yield* say(
    `\n## Built, listed in no sheet (${
      Array.flatMap(extras, (e) => e.names).length
    } names in ${extras.length} modules a sheet lists; ${openExtra.length} not recorded)\n`
  )
  yield* say(mdTable(
    ["Module", "Built", "Listed", "Not listed", "Names (* recorded)"],
    Array.map(extras, (e) => [
      e.module,
      `${e.built}`,
      `${e.listed}`,
      `${e.names.length}`,
      some(Array.map(e.names, (name) => `${name}${unrecorded(recorded, [e.module], name) ? "" : "*"}`), all)
    ]),
    ["l", "r", "r", "r", "l"]
  ))

  yield* say(`\n## The umbrella (${mirrored} paths re-export a module whole; ${umbrella.length} differ from it)\n`)
  if (umbrella.length > 0) yield* say(mdTable(["Path", "Module", "Difference"], umbrella, ["l", "l", "l"]))
  yield* say(`Modules with no umbrella path of their own: ${Array.join(unmirrored, ", ") || "none"}`)

  yield* say(`\n## Modules no sheet lists (${uncurated.length}, not failures)\n`)
  const wild = (module: string): boolean => /^(types\/types|core\/kit|text\/fonts)\//.test(module)
  const plain = Array.filter(uncurated, (module) => !wild(module))
  const patterned = Array.filter(uncurated, wild)
  yield* say(Array.join(Array.map(plain, (module) => `${module} (${built.modules[module]?.length ?? 0})`), ", "))
  yield* say(`and ${patterned.length} under types/types/*, core/kit/* and text/fonts/*`)
  const unchecked = Array.flatMap(sheets, ([, sheet]) => sheet.unchecked)
  yield* say(`\nBlocks under a heading that names no module (not checked): ${Array.join(unchecked, "; ") || "none"}`)
  if (stale.length > 0) {
    const names = Array.map(stale, (r) => `${r.sheet}: ${r.module} ${r.name}`)
    yield* say(`\nRecords nothing needs any more (remove them): ${Array.join(names, "; ")}`)
  }
  yield* say("")

  yield* finish(
    "curation-diff",
    [
      ...(openMissing.length > 0 ? [`${openMissing.length} names a sheet lists are not built`] : []),
      ...(openExtra.length > 0 ? [`${openExtra.length} built names are in no sheet's list of their module`] : []),
      ...(umbrella.length > 0 ? [`${umbrella.length} umbrella paths differ from the module they re-export`] : [])
    ],
    `${listed.length} names listed in ${files.length} sheets, ${recorded.length} differences recorded`
  )
}))
