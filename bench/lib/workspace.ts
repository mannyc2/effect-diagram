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

/** The published packages, in the order the gates report them. */
export const packages = (root = ROOT): ReadonlyArray<Package> =>
  ["effect-diagram", "effect-diagram-ui"].flatMap((name) => {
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
  /** The row name in budgets.json: "./Diagram" in effect-diagram, "effect-diagram-ui ./BoardView" in the UI package. */
  readonly row: string
  readonly pkg: Package
  /** The source file (absolute), through the source condition. */
  readonly file: string
}

/** Every concrete export of every package (patterns and nulls skipped), with its source file. */
export const entries = (root = ROOT): ReadonlyArray<Entry> =>
  packages(root).flatMap((pkg) => {
    const exports = pkg.json.exports
    if (exports === undefined || exports === null) return []
    const map: Record<string, unknown> = typeof exports === "string" || SOURCE in exports ? { ".": exports } : exports
    return Object.entries(map).flatMap(([subpath, value]) => {
      if (subpath.includes("*") || value === null) return []
      const source = sourceOf(value)
      if (source === undefined || !source.startsWith("./src/")) return []
      return [{
        subpath,
        row: pkg.name === "effect-diagram" ? subpath : `${pkg.name} ${subpath}`,
        pkg,
        file: path.join(pkg.dir, source)
      }]
    })
  })

export const budgets = (root = ROOT): any => JSON.parse(fs.readFileSync(path.join(root, "bench/budgets.json"), "utf8"))

/** The folders whose code is the package: every published package's src, and the bins. */
export const SOURCE_DIRS = [
  "packages/effect-diagram/src",
  "packages/effect-diagram/bin",
  "packages/effect-diagram-ui/src"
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
