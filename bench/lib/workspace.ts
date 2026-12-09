/**
 * The workspace as the gates see it: where the packages are, what each exports (through the source condition), and
 * the built-in types by family.
 */
import * as fs from "node:fs"
import * as path from "node:path"

export const ROOT = path.resolve(import.meta.dirname, "../..")
export const SOURCE = "@effect-diagram/source"

export interface Package {
  readonly name: string
  readonly dir: string
  readonly json: any
}

/**
 * The published packages: the library, its Effect UI views in src/ui (DECISIONS 1), and the command on Bun, which
 * alone depends on a platform.
 */
export const packages = (root = ROOT): ReadonlyArray<Package> =>
  ["effect-diagram", "effect-diagram-cli"].flatMap((name) => {
    const dir = path.join(root, "packages", name)
    const file = path.join(dir, "package.json")
    return fs.existsSync(file) ? [{ name, dir, json: JSON.parse(fs.readFileSync(file, "utf8")) }] : []
  })

/** The source file an export resolves to under the source condition, or undefined for a null or pattern export. */
const sourceOf = (value: unknown): string | undefined => {
  if (typeof value === "string") return value
  if (value === null || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  for (const key of [SOURCE, "types", "import", "default"]) {
    if (key in record) {
      const found = sourceOf(record[key])
      if (found !== undefined && (key === SOURCE || !found.endsWith(".d.ts"))) return found
    }
  }
  return undefined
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
const expandPattern = (pkg: Package, subpath: string, source: string): ReadonlyArray<Entry> => {
  const star = source.indexOf("*")
  if (star < 0) return []
  const dir = path.join(pkg.dir, source.slice(0, star))
  const tail = source.slice(star + 1)
  if (!fs.existsSync(dir)) return []
  if (!tail.startsWith("/")) {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith(tail) && d.name.length > tail.length)
      .map((d) => d.name.slice(0, -tail.length))
      .sort()
      .map((name) => ({ subpath: subpath.replace("*", name), pkg, file: path.join(dir, name + tail) }))
  }
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, tail.replace(/^\/+/, ""))))
    .map((d) => d.name)
    .sort()
    .map((name) => ({ subpath: subpath.replace("*", name), pkg, file: path.join(dir, name, tail.replace(/^\/+/, "")) }))
}

/** Every concrete export of every package (wildcards expanded from disk, nulls skipped), with its source file. */
export const entries = (root = ROOT): ReadonlyArray<Entry> =>
  packages(root).flatMap((pkg) => {
    const exports = pkg.json.exports
    if (exports === undefined || exports === null) return []
    const map: Record<string, unknown> = typeof exports === "string" || SOURCE in exports ? { ".": exports } : exports
    const out = Object.entries(map).flatMap(([subpath, value]) => {
      if (value === null) return []
      const source = sourceOf(value)
      if (source === undefined || !source.startsWith("./src/")) return []
      if (subpath.includes("*")) return expandPattern(pkg, subpath, source)
      return [{ subpath, pkg, file: path.join(pkg.dir, source) }]
    })
    return out.sort((a, b) => {
      const at = a.subpath.startsWith("./types/")
      const bt = b.subpath.startsWith("./types/")
      return at && bt ? a.subpath.localeCompare(b.subpath) : 0
    })
  })

/**
 * The built-in types by family, by type name: the types drawn with the same shared code (the graphs on the graph kit,
 * the order types on the order kit, and so on). release.ts holds a type with no draw-time figure of its own to its
 * family's. bench/test/types.test.ts keeps this list equal to the package's own (effect-diagram/Types).
 */
export const FAMILIES = {
  graphs: ["flowchart", "swimlane", "state", "class", "er", "requirement", "usecase", "agentflow"],
  grid: ["block", "c4", "architecture"],
  order: ["sequence", "gantt", "gitGraph", "timeline", "journey", "eventmodeling", "kanban"],
  trees: ["mindmap", "treeView", "ishikawa", "treemap"],
  charts: ["pie", "xychart", "radar", "quadrantChart", "sankey", "venn"],
  maps: ["wardley", "cynefin"],
  strips: ["railroad", "packet"],
  info: ["info"]
} as const satisfies Record<string, ReadonlyArray<string>>

/** Canonical diagram type folder name under `packages/effect-diagram/src/types/`. */
export const typeFolder = (type: string): string => (type === "quadrantChart" ? "quadrant" : type.toLowerCase())

/** The built-in type names, sorted. */
export const typeNames = (): ReadonlyArray<string> => Object.values(FAMILIES).flat().sort()

/** Each built-in type's family, by type name. */
export const typeFamilies = (): Record<string, string> =>
  Object.fromEntries(Object.entries(FAMILIES).flatMap(([family, types]) => types.map((type) => [type, family])))

export const git = (args: ReadonlyArray<string>, cwd = ROOT): string => {
  const run = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`)
  return run.stdout.toString()
}

export const n = (value: number): string => value.toLocaleString("en-US")

/** A tool's output without its colours (some colour whatever NO_COLOR says). */
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g")
export const plain = (text: string): string => text.replace(COLOUR, "")

/** Prints a gate's verdict and exits: each failure on its own line, prefixed by the gate's name. */
export const finish = (gate: string, failures: ReadonlyArray<string>, summary: string): never => {
  for (const failure of failures) console.error(`${gate}: FAIL ${failure}`)
  console.log(`${gate}: ${failures.length === 0 ? "ok" : `${failures.length} failing`}, ${summary}`)
  process.exit(failures.length === 0 ? 0 : 1)
}
