/**
 * The examples measure: per type, the example source files that use it directly (an import that binds its module, a
 * Mermaid text whose first line is its keyword, a config pattern), and those that reach it through the examples
 * they import.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import { countTree } from "../lib/loc.ts"
import { type Loose, pickCounts, walkSorted } from "./common.ts"
import type { Config, Setup } from "./setup.ts"
import { mermaidHeader, type Parsed, parseFile } from "./source.ts"

/** A type of fixtures/types.json: its module, its name, and the keyword regexes of its Mermaid header. */
interface TypeRow {
  readonly module: string
  readonly name: string
  readonly keywords: ReadonlyArray<{ readonly source: string; readonly flags: string }>
}

/** How the config says an example uses a type. */
interface Matchers {
  readonly importSpecs: ReadonlyArray<RegExp>
  readonly moduleFile: string | undefined
  readonly patterns: ReadonlyArray<string>
  readonly useMermaid: boolean
}

const matchersOf = (config: Config): Matchers => ({
  importSpecs: Array.map(config.examples?.importSpecifiers ?? [], (s) => new RegExp(s)),
  moduleFile: config.examples?.moduleFile,
  patterns: config.examples?.patterns ?? [],
  useMermaid: config.examples?.mermaid ?? true
})

/** A config pattern with the type filled in: {Module} its module, {name} its name escaped for a RegExp. */
const fill = (template: string, t: { readonly module: string; readonly name: string }): string =>
  Array.join(
    String.split(Array.join(String.split(template, "{Module}"), t.module), "{name}"),
    String.replace(t.name, /[.*+?^${}()|[\]\\]/g, "\\$&")
  )

/** Why a parsed file uses a type: each import, Mermaid text or pattern that says so. */
const uses = (p: Parsed, t: TypeRow, m: Matchers): Array<string> => {
  const why: Array<string> = []
  for (const imp of p.imports) {
    if (Array.some(m.importSpecs, (re) => re.test(imp.specifier)) && imp.named.includes(t.module)) {
      why.push(`imports ${t.module} from ${imp.specifier}`)
    }
    if (m.moduleFile !== undefined && new RegExp(fill(m.moduleFile, t)).test(imp.specifier)) {
      why.push(`imports ${imp.specifier}`)
    }
  }
  if (m.useMermaid) {
    const regexes = Array.map(t.keywords, (k) => new RegExp(k.source, k.flags))
    for (const s of p.strings) {
      const header = mermaidHeader(s)
      if (header !== undefined && Array.some(regexes, (re) => re.test(header))) {
        why.push(`Mermaid text: ${String.slice(String.trim(header), 0, 40)}`)
        break
      }
    }
  }
  for (const pattern of m.patterns) {
    if (new RegExp(fill(pattern, t)).test(p.text)) why.push(`matches ${fill(pattern, t)}`)
  }
  return why
}

/** An import's file in the folder, for a relative specifier: as written, .js as .ts, with .ts or .tsx, or its index. */
const resolveLocal = (
  path: Path.Path,
  parsed: ReadonlyMap<string, Parsed>,
  from: string,
  spec: string
): string | undefined => {
  if (!String.startsWith(spec, ".")) return undefined
  const base = path.resolve(path.dirname(from), spec)
  return Option.getOrUndefined(Array.findFirst(
    [base, String.replace(base, /\.js$/, ".ts"), `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")],
    (candidate) => parsed.has(candidate)
  ))
}

/** Adds `names` to `mine`; true when any was new. */
const absorb = (mine: Set<string>, names: ReadonlySet<string>): boolean => {
  let grew = false
  for (const name of names) {
    if (!mine.has(name)) {
      mine.add(name)
      grew = true
    }
  }
  return grew
}

/** Each file's types, with the types of every file it imports in the folder, transitively. */
const reachOf = (
  files: ReadonlyArray<string>,
  edges: ReadonlyMap<string, ReadonlyArray<string>>,
  direct: ReadonlyMap<string, ReadonlySet<string>>
): ReadonlyMap<string, ReadonlySet<string>> => {
  const reach = new Map(Array.map(files, (file) => [file, new Set(direct.get(file))] as const))
  for (let changed = true; changed;) {
    changed = false
    for (const file of files) {
      const mine = reach.get(file)!
      for (const next of edges.get(file)!) {
        if (absorb(mine, reach.get(next)!)) changed = true
      }
    }
  }
  return reach
}

/** How a file was found to use a type, as the result says it. */
const methodOf = (config: Config): string => {
  const moduleFile = config.examples?.moduleFile
  const patterns = config.examples?.patterns ?? []
  return "Per type, the example source files that use it directly: an import from a types entry (" +
    Array.join(config.examples?.importSpecifiers ?? [], " | ") +
    ") that binds the type's module by name" + (moduleFile ? `, or an import of ${moduleFile}` : "") +
    ((config.examples?.mermaid ?? true)
      ? ", or a string/template literal of 2+ lines whose first Mermaid line (past front matter and %% lines) matches the type's keyword regex (src/mermaid/Keywords.ts)"
      : "") +
    (patterns.length ? `, or a source match of ${Array.join(patterns, " | ")}` : "") +
    ". reachFiles adds files that import (relatively, within the folder, transitively) a file that uses it. Parsed with TypeScript 5.9 (the workspace's typescript-5.9)."
}

export const measureExamples = Effect.fn("bench/measure/examples")(function*(s: Setup) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const types = ((yield* Json.read(path.join(s.fixturesDir, "types.json"))) as Loose).types as ReadonlyArray<TypeRow>
  const exDir = path.join(s.worktree, s.config.examples?.dir ?? "examples")
  const dir = path.relative(s.worktree, exDir)
  if (!(yield* fs.exists(exDir))) return { status: "unsupported", reason: `no ${dir}` }
  const files = yield* walkSorted(
    exDir,
    (file) => /\.(tsx?|jsx?|mjs|cjs)$/.test(file) && !String.endsWith(file, ".d.ts")
  )
  const m = matchersOf(s.config)
  const parsed = new Map(
    yield* Effect.forEach(files, (file) => Effect.map(parseFile(file), (p) => [file, p] as const), { concurrency: 1 })
  )
  const parsedOf = (file: string): Parsed => parsed.get(file)!
  const edges = new Map(Array.map(files, (file) =>
    [
      file,
      Array.filter(
        Array.map(parsedOf(file).imports, (imp) => resolveLocal(path, parsed, file, imp.specifier)),
        Predicate.isNotUndefined
      )
    ] as const))
  const direct = new Map(
    Array.map(files, (file) =>
      [
        file,
        new Set(Array.map(Array.filter(types, (t) => uses(parsedOf(file), t, m).length > 0), (t) => t.name))
      ] as const)
  )
  const reach = reachOf(files, edges, direct)
  const perType = Array.map(types, (t) => {
    const list = Array.filter(files, (file) => direct.get(file)!.has(t.name))
    const reached = Array.filter(files, (file) => reach.get(file)!.has(t.name))
    return {
      name: t.name,
      module: t.module,
      files: list.length,
      reachFiles: reached.length,
      list: Array.map(list, (f) => path.relative(exDir, f)),
      why: Record.fromEntries(Array.map(list, (f) => [path.relative(exDir, f), uses(parsedOf(f), t, m)] as const))
    }
  })
  const lines = yield* countTree(s.worktree, [dir], 1)
  return {
    status: "ok",
    dir,
    method: methodOf(s.config),
    files: files.length,
    lines: pickCounts(lines.total),
    typesUsed: Array.filter(perType, (t) => t.files > 0).length,
    typesReached: Array.filter(perType, (t) => t.reachFiles > 0).length,
    perType
  }
})
