/**
 * The workspace as the gates see it: where the packages are, what each exports (through the source condition), and
 * the budgets the gates enforce (bench/budgets.json, copied from plan/BUDGETS.json in step 1).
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
  /** The row name in budgets.json: the subpath ("./Diagram", "./ui"), after the package's name in any other package. */
  readonly row: string
  readonly pkg: Package
  /** The source file (absolute), through the source condition. */
  readonly file: string
}

// Expands a single-wildcard export pattern (such as `./types/*` -> `./src/types/*/index.ts`) against files on disk.
const expandPattern = (pkg: Package, subpath: string, source: string): ReadonlyArray<Entry> => {
  const star = source.indexOf("*")
  if (star < 0) return []
  const dir = path.join(pkg.dir, source.slice(0, star))
  const tail = source.slice(star + 1)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, tail.replace(/^\/+/, ""))))
    .map((d) => d.name)
    .sort()
    .map((name) => {
      const concrete = subpath.replace("*", name)
      return {
        subpath: concrete,
        row: pkg.name === "effect-diagram" ? concrete : `${pkg.name} ${concrete}`,
        pkg,
        file: path.join(dir, name, tail.replace(/^\/+/, ""))
      }
    })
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
      return [{
        subpath,
        row: pkg.name === "effect-diagram" ? subpath : `${pkg.name} ${subpath}`,
        pkg,
        file: path.join(pkg.dir, source)
      }]
    })
    return out.sort((a, b) => {
      const at = a.subpath.startsWith("./types/")
      const bt = b.subpath.startsWith("./types/")
      return at && bt ? a.subpath.localeCompare(b.subpath) : 0
    })
  })

export const budgets = (root = ROOT): any => JSON.parse(fs.readFileSync(path.join(root, "bench/budgets.json"), "utf8"))

/** Canonical diagram type folder name under `packages/effect-diagram/src/types/`. */
export const typeFolder = (type: string): string => (type === "quadrantChart" ? "quadrant" : type.toLowerCase())

/** Sorted list of the 33 diagram type names, derived from `bench/budgets.json` `lines.types`. */
export const typeNames = (root = ROOT): ReadonlyArray<string> => Object.keys(budgets(root).lines.types).sort()

/** Map from diagram type name to family name, derived from `lines.types` in `budgets.json`. */
export const typeFamilies = (
  b: { readonly lines: { readonly types: Record<string, { readonly family: string }> } } = budgets()
): Record<string, string> => Object.fromEntries(Object.entries(b.lines.types).map(([type, row]) => [type, row.family]))

/**
 * The folders whose code is the package: its src (the views in src/ui too) and the bin, in its own package since
 * step 16. Its old folder stays listed, so the commits before that still count toward their steps.
 */
export const SOURCE_DIRS = [
  "packages/effect-diagram/src",
  "packages/effect-diagram/bin",
  "packages/effect-diagram-cli/bin"
] as const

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
