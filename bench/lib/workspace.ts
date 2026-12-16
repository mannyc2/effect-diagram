/**
 * The workspace as the gates see it: where the packages are, what each exports (through the source condition), the
 * built-in types by family, git, and a gate's verdict.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { fileURLToPath } from "node:url"
import { FAMILIES } from "./families.ts"
import { Stop } from "./host.ts"
import * as Json from "./json.ts"
import * as Proc from "./proc.ts"

export { FAMILIES, typeFolder, typeNames } from "./families.ts"

/** The workspace's root folder, with no separator at its end: two folders up from this module, whose URL is valid. */
export const ROOT = String.replace(
  fileURLToPath(Result.getOrThrow(Url.fromString("../..", import.meta.url))),
  /[\\/]$/,
  ""
)
export const SOURCE = "@effect-diagram/source"

export interface Package {
  readonly name: string
  readonly dir: string
  // oxlint-disable-next-line typescript/no-explicit-any -- a package.json, read field by field
  readonly json: any
}

/** A package's name without its scope: `@effect-diagram/scene` is `scene`; the name of its API report. */
export const unscoped = (name: string): string => String.replace(name, /^@[^/]+\//, "")

/** The packages of the workspace a package's manifest depends on, its peers included. */
export const dependenciesOf = (pkg: Package, all: ReadonlyArray<Package>): ReadonlyArray<Package> => {
  const named: ReadonlyArray<string> = Record.keys({ ...pkg.json.dependencies, ...pkg.json.peerDependencies })
  return Array.filter(all, (other) => other.name !== pkg.name && Array.contains(named, other.name))
}

/** Packages in dependency order: each after the packages of the workspace it depends on, ties in the order given. */
const ordered = (all: ReadonlyArray<Package>): ReadonlyArray<Package> => {
  const done = (list: ReadonlyArray<Package>, pkg: Package) => Array.some(list, (d) => d.name === pkg.name)
  const go = (out: ReadonlyArray<Package>, left: ReadonlyArray<Package>): ReadonlyArray<Package> =>
    Option.match(Array.findFirst(left, (pkg) => Array.every(dependenciesOf(pkg, all), (d) => done(out, d))), {
      // A cycle: the rest keep their order, and the type check names it.
      onNone: () => Array.appendAll(out, left),
      onSome: (next) => go(Array.append(out, next), Array.filter(left, (pkg) => pkg.name !== next.name))
    })
  return go([], all)
}

/**
 * The folders directly under `dir`, in name order, and none when it is missing. An entry counts only when it is a
 * folder (a link, or an entry of unknown type, when it stats as one), so a stray file such as macOS's `.DS_Store` is
 * never taken for a package, an app or an example.
 */
export const folders = Effect.fn("bench/workspace/folders")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(dir))) return Array.empty<string>()
  const kept = yield* Effect.filter(
    yield* fs.readDirectoryEntries(dir),
    (entry) =>
      entry.type === "Directory"
        ? Effect.succeed(true)
        : entry.type === "SymbolicLink" || entry.type === "Unknown"
        ? Effect.map(fs.stat(path.join(dir, entry.name)), (info) => info.type === "Directory")
        : Effect.succeed(false),
    { concurrency: 1 }
  )
  return Array.sort(Array.map(kept, (entry) => entry.name), String.Order)
})

/** Each folder under `dir` with a package.json, as a package: its name, the folder's when the file names none. */
const manifests = Effect.fnUntraced(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const found = yield* Effect.forEach(yield* folders(dir), (folder) =>
    Effect.gen(function*() {
      const at = path.join(dir, folder)
      const file = path.join(at, "package.json")
      if (!(yield* fs.exists(file))) return Option.none<Package>()
      const json = yield* Json.read(file)
      const name = Predicate.hasProperty(json, "name") && Predicate.isString(json.name) ? json.name : folder
      return Option.some<Package>({ name, dir: at, json })
    }), { concurrency: 1 })
  return Array.getSomes(found)
})

/**
 * The published packages, in dependency order (a package after those it depends on, ties by folder): each folder
 * under packages/ with a package.json (the groups of docs/layout.md and the umbrella that re-exports them, none with
 * platform code), then each app under apps/ that is not private (apps/cli, the command on Bun, which alone depends on
 * a platform).
 */
export const packages = Effect.fn("bench/workspace/packages")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const library = yield* manifests(path.join(root, "packages"))
  const apps = Array.filter(yield* manifests(path.join(root, "apps")), (pkg) => pkg.json.private !== true)
  return ordered([...library, ...apps])
})

/** The source file an export resolves to under the source condition, or none for a null or pattern export. */
const sourceOf = (value: unknown): Option.Option<string> => {
  if (Predicate.isString(value)) return Option.some(value)
  if (!Predicate.isObject(value)) return Option.none()
  const record = value as Readonly<Record<string, unknown>>
  return Array.findFirst([SOURCE, "types", "import", "default"], (key) =>
    Record.has(record, key)
      ? Option.filter(sourceOf(record[key]), (found) => key === SOURCE || !String.endsWith(found, ".d.ts"))
      : Option.none())
}

export interface Entry {
  /** "./Diagram", or "." */
  readonly subpath: string
  readonly pkg: Package
  /** The source file (absolute), through the source condition. */
  readonly file: string
}

// Expands a single-wildcard export pattern against files on disk: a folder's (`./types/*` ->
// `./src/types/*/index.ts`) or a file's name (`./kit/*` -> `./src/kit/*.ts`).
const expandPattern = Effect.fnUntraced(function*(pkg: Package, subpath: string, source: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const star = String.indexOf(source, "*")
  if (Option.isNone(star)) return Array.empty<Entry>()
  const dir = path.join(pkg.dir, String.slice(source, 0, star.value))
  const tail = String.slice(source, star.value + 1)
  if (!(yield* fs.exists(dir))) return Array.empty<Entry>()
  const found = yield* fs.readDirectoryEntries(dir)
  const named = (name: string, file: string): Entry => ({ subpath: String.replace(subpath, "*", name), pkg, file })
  if (!String.startsWith(tail, "/")) {
    const names = Array.map(
      Array.filter(found, (d) => d.type === "File" && String.endsWith(d.name, tail) && d.name.length > tail.length),
      (d) => String.slice(d.name, 0, -tail.length)
    )
    return Array.map(Array.sort(names, String.Order), (name) => named(name, path.join(dir, name + tail)))
  }
  const inner = String.replace(tail, /^\/+/, "")
  const folders = yield* Effect.filter(
    Array.filter(found, (d) => d.type === "Directory"),
    (d) => fs.exists(path.join(dir, d.name, inner)),
    { concurrency: 1 }
  )
  const names = Array.sort(Array.map(folders, (d) => d.name), String.Order)
  return Array.map(names, (name) => named(name, path.join(dir, name, inner)))
})

/** The types' subpaths in locale order; every other entry keeps its place in the package's exports. */
const typesOrder: Order.Order<Entry> = (a, b) =>
  String.startsWith(a.subpath, "./types/") && String.startsWith(b.subpath, "./types/")
    ? String.localeCompare(b.subpath)(a.subpath)
    : 0

/** Every concrete export of every package (wildcards expanded from disk, nulls skipped), with its source file. */
export const entries: (
  root?: string
) => Effect.Effect<
  ReadonlyArray<Entry>,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | Path.Path
> = Effect.fn("bench/workspace/entries")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const each = yield* Effect.forEach(yield* packages(root), (pkg) =>
    Effect.gen(function*() {
      const exports: unknown = pkg.json.exports
      if (Predicate.isNullish(exports)) return Array.empty<Entry>()
      const map: Readonly<Record<string, unknown>> =
        Predicate.isString(exports) || (Predicate.isObject(exports) && Record.has(exports, SOURCE))
          ? { ".": exports }
          : exports as Readonly<Record<string, unknown>>
      const out = yield* Effect.forEach(Record.toEntries(map), ([subpath, value]) => {
        const source = Option.filter(sourceOf(value), String.startsWith("./src/"))
        if (Option.isNone(source)) return Effect.succeed(Array.empty<Entry>())
        if (String.includes(subpath, "*")) return expandPattern(pkg, subpath, source.value)
        return Effect.succeed(Array.of<Entry>({ subpath, pkg, file: path.join(pkg.dir, source.value) }))
      }, { concurrency: 1 })
      return Array.sort(Array.flatten(out), typesOrder)
    }), { concurrency: 1 })
  return Array.flatten(each)
})

/** Each built-in type's family, by type name. */
export const typeFamilies = (): Record<string, string> =>
  Record.fromEntries(
    Array.flatMap(Record.toEntries(FAMILIES), ([family, types]) => Array.map(types, (type) => [type, family] as const))
  )

/** git failed: the command and what it said on stderr. */
export class GitFailed
  extends Schema.TaggedError<GitFailed, { readonly "~effect-diagram/bench/GitFailed": unique symbol }>()("GitFailed", {
    args: Schema.String,
    stderr: Schema.String
  })
{
  override get message(): string {
    return `git ${this.args}: ${this.stderr}`
  }
}

/** A git command's stdout, run in `cwd`; a failure when it exits with any code but 0. */
export const git = Effect.fn("bench/workspace/git")(function*(args: ReadonlyArray<string>, cwd: string = ROOT) {
  const ran = yield* Proc.run(["git", ...args], { cwd })
  if (ran.code !== 0) return yield* new GitFailed({ args: Array.join(args, " "), stderr: String.trim(ran.stderr) })
  return ran.stdout
})

export const n = (value: number): string => value.toLocaleString("en-US")

/** A tool's output without its colours (some colour whatever NO_COLOR says). */
const COLOUR = new RegExp(`${globalThis.String.fromCharCode(27)}\\[[0-9;]*m`, "g")
export const plain = (text: string): string => String.replace(text, COLOUR, "")

/** Prints a gate's verdict, each failure on its own line prefixed by the gate's name, and fails with any. */
export const finish = Effect.fn("bench/workspace/finish")(
  function*(gate: string, failures: ReadonlyArray<string>, summary: string) {
    yield* Effect.forEach(failures, (failure) => Console.error(`${gate}: FAIL ${failure}`), {
      concurrency: 1,
      discard: true
    })
    yield* Console.log(`${gate}: ${failures.length === 0 ? "ok" : `${failures.length} failing`}, ${summary}`)
    if (failures.length > 0) return yield* new Stop({ code: 1 })
  }
)
