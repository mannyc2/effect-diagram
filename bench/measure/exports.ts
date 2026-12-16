/** The exports measure: every public name per entry, with the TypeScript checker (the workspace's TypeScript 5.9). */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { exportTarget } from "../lib/context.ts"
import { type TypeScript, typescript } from "../lib/ts.ts"
import { exportsMap, type Loose } from "./common.ts"
import type { Setup } from "./setup.ts"

/** An exports entry and its source file under the source, types, import and default conditions. */
interface Entry {
  readonly subpath: string
  readonly file: string | undefined
}

/** How a symbol counts: a namespace (a module re-exported whole), a value, a type, or both. */
const classifier = (ts: TypeScript, checker: Loose) => {
  const F = ts.SymbolFlags
  const isTypeOnlyAlias = (s: Loose): boolean =>
    (s.declarations ?? []).some((d: Loose) =>
      ts.isTypeOnlyExportDeclaration?.(d) ?? ts.isTypeOnlyImportOrExportDeclaration?.(d) ?? false
    )
  return (s: Loose) => {
    const target = s.flags & F.Alias ? checker.getAliasedSymbol(s) : s
    const isModule = Boolean(target.flags & F.ValueModule) &&
      (target.declarations ?? []).some((d: Loose) => ts.isSourceFile(d) || ts.isModuleDeclaration(d))
    const typeOnly = isTypeOnlyAlias(s)
    const value = !typeOnly && Boolean(target.flags & F.Value)
    const type = Boolean(target.flags & F.Type) || (isModule && !value) ||
      (typeOnly && !(target.flags & F.Type) && !isModule)
    return { target, isModule, value, type: type || isModule }
  }
}

/** Names counted by kind: values only, types only, both, and namespaces. */
const tallyOf = (classify: (s: Loose) => Loose) => (symbols: ReadonlyArray<Loose>) => {
  let values = 0
  let types = 0
  let both = 0
  let namespaces = 0
  for (const s of symbols) {
    const c = classify(s)
    if (c.isModule) namespaces++
    if (c.value && c.type) both++
    else if (c.value) values++
    else if (c.type) types++
  }
  return {
    names: symbols.length,
    valueOnly: values,
    typeOnly: types,
    both,
    values: values + both,
    types: types + both,
    namespaces
  }
}

export const measureExports = Effect.fn("bench/measure/exports")(function*(s: Setup) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const ts = yield* typescript()
  const skip = new Set(s.config.exports?.skip ?? [])
  const conditions = new Set([...s.sourceConditions, "types", "import", "default"])
  const entries = Array.map(
    Array.filter(
      Record.keys(exportsMap(s.pkg.exports)),
      (subpath) => !skip.has(subpath) && !String.includes(subpath, "*")
    ),
    (subpath): Entry => {
      const target = exportTarget(s.pkg.exports, subpath, conditions)
      return { subpath, file: target === undefined ? undefined : path.join(s.packageDir, target) }
    }
  )
  const tsEntries = yield* Effect.filter(
    entries,
    (e) => (e.file !== undefined && /\.(m|c)?tsx?$/.test(e.file) ? fs.exists(e.file) : Effect.succeed(false)),
    { concurrency: 1 }
  )
  const program = ts.createProgram(Array.map(tsEntries, (e) => e.file), {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    customConditions: [...s.sourceConditions],
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    types: [],
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts"]
  })
  const checker = program.getTypeChecker()
  const classify = classifier(ts, checker)
  const tally = tallyOf(classify)
  const perEntry: ReadonlyArray<Loose> = Array.map(entries, (e) => {
    if (e.file === undefined || !tsEntries.includes(e)) {
      return {
        subpath: e.subpath,
        file: e.file ? path.relative(s.packageDir, e.file) : null,
        status: "skipped",
        reason: e.file ? "not a TypeScript entry" : "no file under the source/types/default conditions"
      }
    }
    const sf = program.getSourceFile(e.file)
    const msym = sf ? checker.getSymbolAtLocation(sf) : undefined
    const top = msym ? checker.getExportsOfModule(msym) : []
    const flat: Array<Loose> = []
    const namespaces: Record<string, number> = {}
    for (const symbol of top) {
      const c = classify(symbol)
      if (c.isModule) {
        const members = checker.getExportsOfModule(c.target)
        namespaces[ts.symbolName(symbol)] = members.length
        flat.push(...members)
      } else flat.push(symbol)
    }
    return {
      subpath: e.subpath,
      file: path.relative(s.packageDir, e.file),
      status: "ok",
      top: tally(top),
      flat: tally(flat),
      namespaces
    }
  })
  const ok = Array.filter(perEntry, (e) => e.status === "ok")
  const sumOf = (key: "top" | "flat", field: string): number => Number.sumAll(Array.map(ok, (e) => e[key][field]))
  return {
    status: "ok",
    method:
      "TypeScript 5.9 checker (the workspace's typescript-5.9) over each entry's source file (exports under the source condition): `top` is getExportsOfModule; `flat` replaces each namespace re-export (export * as X) by its members, one level. A name is a value (Value flags, not exported type-only), a type (Type flags, or a namespace), or both.",
    typescript: ts.version,
    entries: perEntry,
    totals: {
      entries: ok.length,
      top: sumOf("top", "names"),
      flat: sumOf("flat", "names"),
      flatValues: sumOf("flat", "values"),
      flatTypes: sumOf("flat", "types")
    }
  }
})
