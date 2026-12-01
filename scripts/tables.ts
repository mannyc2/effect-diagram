/**
 * Writes the tables that name every type, from the modules themselves, so no list is kept by hand:
 *
 * - `src/types/index.ts`, the entry `effect-diagram/types`: each type's module by its namespace, `Name`, every type's
 *   name, and `all`, every type as the `Types` service, which the data formats read through, each held to a module
 *   of its own model, so that a module without its `Model` or its `type`, or whose two disagree, fails to compile.
 * - `src/mermaid/Keywords.ts`: the keywords of every kind, as its grammar gives them: Mermaid's name for the kind and
 *   the start of a first line that names it. Copied, so a page finds a text's kind before it loads any grammar.
 * - `src/internal/mermaid/Grammars.ts`: every Mermaid grammar by the kind it reads, each holding its type.
 * - `src/mermaid/Lazy.ts`: each grammar imported the first time a text needs it, and `lazy`, Mermaid read so.
 * - `src/types/Lazy.ts`: each type and its model's Schema imported the first time a text is of it, and `lazy`, the
 *   `Types` service loaded so.
 *
 * A type is a module in `src/types` that exports `type` and `Model`; a grammar is a module in `src/mermaid` that
 * exports `grammar`. `bun scripts/tables.ts` writes the files; `--check` writes nothing and fails, naming each
 * file, when one is stale. A test runs the check, so a type that lands without its tables fails `bun run test`.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Runtime, Schema } from "effect"
import { Command, Flag } from "effect/cli"

const srcDir = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "..", "src"))

type Kind = Readonly<{
  /** The type's name, as its `type` gives it: flowchart, quadrantChart. */
  name: string
  /** The module's file in `src/types`, without `.ts`, which is also its namespace's name. */
  typeModule: string
  /** The grammar's file in `src/mermaid`, without `.ts`. */
  grammarModule: string
  /** Mermaid's names for the kind, each with the start of a first line that names it, in the grammar's order. */
  keywords: ReadonlyArray<readonly [string, RegExp]>
}>

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null

const isKeyword = (value: unknown): value is readonly [string, RegExp] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && value[1] instanceof RegExp

const nameOf = (value: unknown): string | undefined => {
  if (!isRecord(value)) return undefined
  const name = value["name"]
  return typeof name === "string" && typeof value["draw"] === "function" && typeof value["check"] === "function" ? name : undefined
}

const modulesIn = Effect.fnUntraced(function*(folder: string) {
  const [fs, path, src] = yield* Effect.all([FileSystem.FileSystem, Path.Path, srcDir])
  const entries = (yield* fs.readDirectory(path.join(src, folder)))
    .filter((file) => file.endsWith(".ts") && file !== "index.ts")
    .sort()
  return yield* Effect.forEach(
    entries,
    (file) =>
      Effect.promise(async () => {
        const module: Readonly<Record<string, unknown>> = await import(path.join(src, folder, file))
        return [file.slice(0, -3), module] as const
      }),
    { concurrency: "unbounded" }
  )
})

const kinds = Effect.fnUntraced(function*() {
  const [typeModules, grammarModules] = yield* Effect.zip(modulesIn("types"), modulesIn("mermaid"), { concurrent: true })
  const types = new Map<string, string>()
  for (const [file, module] of typeModules) {
    const name = nameOf(module["type"])
    if (name !== undefined && module["Model"] !== undefined) types.set(name, file)
  }
  const grammars = new Map<string, Readonly<{ file: string; keywords: Kind["keywords"] }>>()
  for (const [file, module] of grammarModules) {
    const grammar = module["grammar"]
    const name = isRecord(grammar) ? nameOf(grammar["type"]) : undefined
    if (name === undefined || !isRecord(grammar)) continue
    const keywords = grammar["keywords"]
    if (!Array.isArray(keywords) || keywords.length === 0 || !keywords.every(isKeyword)) {
      return yield* Effect.die(`src/mermaid/${file}.ts's grammar names no keywords`)
    }
    grammars.set(name, { file, keywords })
  }
  const missing = [...types.keys()].filter((name) => !grammars.has(name))
  const unknown = [...grammars.keys()].filter((name) => !types.has(name))
  if (missing.length > 0 || unknown.length > 0) {
    return yield* Effect.die(`Each type needs a grammar and each grammar a type. No grammar: ${missing.join(", ") || "none"}. No type: ${unknown.join(", ") || "none"}`)
  }
  return [...types]
    .map(([name, file]) => ({ name, typeModule: file, grammarModule: grammars.get(name)?.file ?? "", keywords: grammars.get(name)?.keywords ?? [] }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
})

const HEADER = "// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit."

/** The tags an export's doc comment ends with, as every export of the package carries them (scripts/conventions.ts). */
const tags = (category: string): ReadonlyArray<string> => [" *", " * @stability stable", ` * @category ${category}`, " * @since 0.1.0"]

/** A name as an object's key: bare where it can be. */
const key = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name))

const typesIndex = (all: ReadonlyArray<Kind>): string => {
  const byFile = [...all].sort((a, b) => (a.typeModule < b.typeModule ? -1 : 1))
  return [
    HEADER,
    "/**",
    " * `effect-diagram/types`: every type of diagram the library draws. Each is a module of its model as data (`Model`, a",
    " * Schema), the functions over the model (`type`: its title, check, drawing and words) and, where it has one, `make`,",
    " * which builds a model in code from a terser spec. No type knows how any text becomes its model. `Types` is the",
    " * service the data formats find a type in by its name: `layerAll` gives every type now, `layer` the ones a page",
    " * names, and `layerLazyAll` each the first time a text is of it.",
    " */",
    'import type { Layer } from "effect"',
    'import type * as Type from "../draw/Type.ts"',
    ...byFile.map((kind) => `import * as ${kind.typeModule} from "./${kind.typeModule}.ts"`),
    'import { layer, type Types } from "./Types.ts"',
    "",
    `export { ${byFile.map((kind) => kind.typeModule).join(", ")} }`,
    'export { layer, layerLazy, type Lookup, Types } from "./Types.ts"',
    'export { layerLazyAll } from "./Lazy.ts"',
    "",
    "/**",
    " * The name of a type of diagram the library draws.",
    ...tags("models"),
    " */",
    "export type Name =",
    ...all.map((kind) => `  | ${JSON.stringify(kind.name)}`),
    "",
    "/**",
    " * Every type, loaded now, for a caller that reads them all. Each is held to a module of its own model, so a module",
    " * without its `Model` or its `type`, or whose two disagree, fails to compile.",
    ...tags("layers"),
    " */",
    "export const layerAll: Layer.Layer<Types> = /* @__PURE__ */ layer(",
    ...all.map((kind) => `  ${kind.typeModule} satisfies Type.Module<${kind.typeModule}.Model>,`),
    ")",
    ""
  ].join("\n")
}

const keywordsFile = (all: ReadonlyArray<Kind>): string =>
  [
    HEADER,
    "/**",
    " * The keywords of every kind Mermaid's grammars read, each kind's in its grammar's order: the kind, Mermaid's name",
    " * for it, and the start of a first line that names it. A text's kind is found here before any grammar loads.",
    " */",
    'import type { Name } from "../types/index.ts"',
    "",
    "/**",
    " * Each kind's keywords, as its grammar gives them: the kind, Mermaid's name for it, and the start of a first line",
    " * that names it.",
    ...tags("constants"),
    " */",
    "export const KEYWORDS: ReadonlyArray<readonly [Name, string, RegExp]> = [",
    ...all.flatMap((kind) => kind.keywords.map(([mermaid, pattern]) => `  [${JSON.stringify(kind.name)}, ${JSON.stringify(mermaid)}, ${String(pattern)}],`)),
    "]",
    ""
  ].join("\n")

const grammarsFile = (all: ReadonlyArray<Kind>): string =>
  [
    HEADER,
    "/** Every Mermaid grammar, loaded now, by the kind it reads; each holds the type it reads into. */",
    'import { Option } from "effect"',
    'import type * as Types from "../../types/index.ts"',
    'import type * as Grammar from "../../mermaid/Grammar.ts"',
    ...[...new Set(all.map((kind) => kind.grammarModule))].sort().map((file) => `import * as ${file} from "../../mermaid/${file}.ts"`),
    "",
    "export type Table = Readonly<{",
    ...all.map((kind) => `  ${key(kind.name)}: Grammar.Grammar<Types.${kind.typeModule}.Model>`),
    "}>",
    "",
    "export const ALL: Table = {",
    ...all.map((kind) => `  ${key(kind.name)}: ${kind.grammarModule}.grammar,`),
    "}",
    "",
    "/** Whether a name read at run time is a kind's. The table answers, so a page that reads Mermaid loads no Schema. */",
    "const isKind = (name: string): name is Types.Name => Object.hasOwn(ALL, name)",
    "",
    "/** The grammar of the kind a name read at run time names, or none where no kind has the name. */",
    "export const get = (name: string): Option.Option<Grammar.Any> => (isKind(name) ? Option.some(ALL[name]) : Option.none())",
    ""
  ].join("\n")

const lazyFile = (all: ReadonlyArray<Kind>): string =>
  [
    HEADER,
    "/** Each Mermaid grammar, imported the first time a text needs it, by the kind it reads. One line per kind. */",
    'import type * as Format from "../draw/Format.ts"',
    'import type { Name } from "../types/index.ts"',
    'import { lazyOf } from "./Format.ts"',
    'import type * as Grammar from "./Grammar.ts"',
    "",
    "export const LOADERS: Readonly<Record<Name, () => Promise<Grammar.Any>>> = {",
    ...all.map((kind) => `  ${key(kind.name)}: () => import("./${kind.grammarModule}.ts").then((module) => module.grammar),`),
    "}",
    "",
    "/**",
    " * Mermaid with its keywords now, and each kind's grammar, which holds its type, loaded the first time a text needs it.",
    ...tags("instances"),
    " */",
    "export const lazy: Format.Format = /* @__PURE__ */ lazyOf(LOADERS)",
    ""
  ].join("\n")

const typesLazyFile = (all: ReadonlyArray<Kind>): string =>
  [
    HEADER,
    "/** Each type with its model's Schema, imported the first time a reader needs it, by its name. One line per type. */",
    'import type { Layer } from "effect"',
    'import type * as Type from "../draw/Type.ts"',
    'import type { Name } from "./index.ts"',
    'import { layerLazy, type Types } from "./Types.ts"',
    "",
    "export const LOADERS: Readonly<Record<Name, () => Promise<Type.AnyModule>>> = {",
    ...all.map((kind) => `  ${key(kind.name)}: () => import("./${kind.typeModule}.ts"),`),
    "}",
    "",
    "/**",
    " * Every type, each with its model's Schema, loaded the first time a text is of it.",
    ...tags("layers"),
    " */",
    "export const layerLazyAll: Layer.Layer<Types> = /* @__PURE__ */ layerLazy(LOADERS)",
    ""
  ].join("\n")

/** Every file this writes, by its path under src, with what it should hold. */
export const files = Effect.fnUntraced(function*() {
  const all = yield* kinds()
  return new Map<string, string>([
    ["types/index.ts", typesIndex(all)],
    ["mermaid/Keywords.ts", keywordsFile(all)],
    ["internal/mermaid/Grammars.ts", grammarsFile(all)],
    ["mermaid/Lazy.ts", lazyFile(all)],
    ["types/Lazy.ts", typesLazyFile(all)]
  ])
})

/** The files that differ from what they should hold. */
export const stale = Effect.fnUntraced(function*() {
  const [fs, path, src, wanted] = yield* Effect.all([FileSystem.FileSystem, Path.Path, srcDir, files()])
  const results = yield* Effect.forEach(
    [...wanted],
    Effect.fnUntraced(function*([rel, text]) {
      const target = path.join(src, rel)
      const present = yield* fs.exists(target)
      if (!present) return [rel] as const
      const current = yield* fs.readFileString(target)
      return current !== text ? ([rel] as const) : ([] as const)
    }),
    { concurrency: "unbounded" }
  )
  return results.flat()
})

class TablesStale extends Schema.TaggedError<TablesStale>()("TablesStale", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

const command = Command.make(
  "tables",
  { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) },
  Effect.fnUntraced(function*({ check }) {
    const [fs, path, src, wrong] = yield* Effect.all([FileSystem.FileSystem, Path.Path, srcDir, stale()])
    if (check) {
      if (wrong.length > 0) {
        yield* Console.error(`Stale, so run \`bun scripts/tables.ts\`: ${wrong.map((file) => `src/${file}`).join(", ")}`)
        return yield* TablesStale.make()
      }
      yield* Console.log("The tables match the modules.")
    } else {
      const wanted = yield* files()
      const toWrite = wrong.flatMap((file) => {
        const text = wanted.get(file)
        return text === undefined ? [] : [[file, text] as const]
      })
      yield* Effect.forEach(toWrite, ([file, text]) => fs.writeFileString(path.join(src, file), text), { concurrency: "unbounded", discard: true })
      yield* Console.log(wrong.length === 0 ? "Nothing to write." : `Wrote ${wrong.map((file) => `src/${file}`).join(", ")}`)
    }
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
