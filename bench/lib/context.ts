/**
 * The probe's Context, built the same way under Bun and Node: public entries through the package's own `exports`,
 * bare modules through node_modules' `exports`, both with one small resolver (Node's PACKAGE_EXPORTS_RESOLVE for
 * strings, condition objects, arrays and `*` patterns), so a run under either runtime imports the same files.
 * Paths are realpaths, so a module imported by the probe is the same instance the library imports.
 *
 * Plain: lib/first.ts builds the Context inside the process firstDraw and firstBoard time, and lib/runner.ts inside
 * the process it measures in.
 */
// pattern-exception: PAT-04 — the probe's Context, built inside the timed processes (bench: measure.ts's probe rows, layout to motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-json, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string */
import * as fs from "node:fs"
import * as path from "node:path"
import type { Context, Probe } from "../probe.ts"

/** How a runner process was asked to run: which worktree, which runtime, and from source or the built files. */
export interface RunSpec {
  readonly worktree: string
  readonly packageDir: string
  readonly runtime: "bun" | "node"
  readonly from: "source" | "dist"
  /** The package's source conditions (today `@effect-diagram/source`), used when `from` is "source". */
  readonly conditions: ReadonlyArray<string>
}

type Exports = string | null | ReadonlyArray<Exports> | { readonly [key: string]: Exports }

const conditionsOf = (spec: RunSpec): ReadonlySet<string> =>
  new Set([...(spec.from === "source" ? spec.conditions : []), spec.runtime, "import", "module", "default"])

const target = (value: Exports, conditions: ReadonlySet<string>, star: string | undefined): string | undefined => {
  if (value === null) return undefined
  if (typeof value === "string") return star === undefined ? value : value.split("*").join(star)
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = target(item, conditions, star)
      if (found !== undefined) return found
    }
    return undefined
  }
  for (const [key, item] of Object.entries(value as { readonly [key: string]: Exports })) {
    if (!conditions.has(key)) continue
    const found = target(item, conditions, star)
    if (found !== undefined) return found
  }
  return undefined
}

/** The file a package's `exports` gives a subpath ("." or "./x") under the conditions, or undefined. */
export const exportTarget = (
  exports: Exports | undefined,
  subpath: string,
  conditions: ReadonlySet<string>
): string | undefined => {
  if (exports === undefined) return undefined
  const isMap = typeof exports === "object" && exports !== null && !Array.isArray(exports) &&
    Object.keys(exports).some((key) => key.startsWith("."))
  const map: { readonly [key: string]: Exports } = isMap
    ? (exports as { readonly [key: string]: Exports })
    : { ".": exports }
  if (Object.hasOwn(map, subpath) && !subpath.includes("*")) return target(map[subpath]!, conditions, undefined)
  let best: { key: string; star: string } | undefined
  for (const key of Object.keys(map)) {
    const at = key.indexOf("*")
    if (at < 0) continue
    const [head, tail] = [key.slice(0, at), key.slice(at + 1)]
    if (subpath.startsWith(head) && subpath.endsWith(tail) && subpath.length >= key.length - 1) {
      const bestAt = best === undefined ? -1 : best.key.indexOf("*")
      if (best === undefined || head.length > bestAt || (head.length === bestAt && key.length > best.key.length)) {
        best = { key, star: subpath.slice(head.length, subpath.length - tail.length) }
      }
    }
  }
  return best === undefined ? undefined : target(map[best.key]!, conditions, best.star)
}

const readJson = (file: string): { readonly [key: string]: unknown } => JSON.parse(fs.readFileSync(file, "utf8"))

/** A bare specifier's package directory, found from `from` up through node_modules, and its subpath. */
const packageOf = (specifier: string, from: string): { readonly dir: string; readonly subpath: string } => {
  const parts = specifier.split("/")
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!
  const rest = specifier.slice(name.length)
  for (let dir = from;; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name)
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return { dir: candidate, subpath: rest === "" ? "." : `.${rest}` }
    }
    if (path.dirname(dir) === dir) throw new Error(`cannot find package ${name} from ${from}`)
  }
}

export const makeContext = (spec: RunSpec): Context => {
  const conditions = conditionsOf(spec)
  const own = readJson(path.join(spec.packageDir, "package.json"))
  const real = (file: string): string => {
    if (!fs.existsSync(file)) {
      throw new Error(`${file} does not exist${spec.from === "dist" ? " (is the package built?)" : ""}`)
    }
    return fs.realpathSync(file)
  }
  const entry = (subpath: string): string => {
    const found = exportTarget(own.exports as Exports | undefined, subpath, conditions)
    if (found === undefined) {
      throw new Error(`the package does not export ${subpath} under ${[...conditions].join(", ")}`)
    }
    return real(path.join(spec.packageDir, found))
  }
  // Since the library's split (plan phase 6), a module under src/ is in its group's package, at the same path from that
  // package's root: the one workspace dependency of this package that holds it, when this package does not.
  const file = (relative: string): string => {
    const at = path.join(spec.packageDir, relative)
    if (fs.existsSync(at) || !relative.startsWith("src/")) return real(at)
    const dependencies = (own.dependencies ?? {}) as { readonly [name: string]: string }
    const held = Object.keys(dependencies)
      .filter((name) => dependencies[name]!.startsWith("workspace:"))
      .map((name) => path.join(packageOf(name, spec.packageDir).dir, relative))
      .filter((candidate) => fs.existsSync(candidate))
    if (held.length > 1) throw new Error(`${relative} is in more than one package: ${held.join(", ")}`)
    return real(held[0] ?? at)
  }
  const resolve = (specifier: string): string => {
    const { dir, subpath } = packageOf(specifier, spec.packageDir)
    const pkg = readJson(path.join(dir, "package.json"))
    const found = exportTarget(pkg.exports as Exports | undefined, subpath, conditions)
      ?? (subpath === "."
        ? ((pkg.module as string | undefined) ?? (pkg.main as string | undefined) ?? "index.js")
        : undefined)
    if (found === undefined) throw new Error(`${specifier} is not exported by ${dir}`)
    return real(path.join(dir, found))
  }
  const has = (subpath: string): boolean => {
    const found = exportTarget(own.exports as Exports | undefined, subpath, conditions)
    return found !== undefined && fs.existsSync(path.join(spec.packageDir, found))
  }
  return {
    worktree: spec.worktree,
    packageDir: spec.packageDir,
    entry,
    has,
    file,
    resolve,
    runtime: spec.runtime,
    from: spec.from
  }
}

/** The probe a module exports: its default export, or `probe`. */
export const probeOf = (mod: { readonly default?: unknown; readonly probe?: unknown }): Probe => {
  const probe = (mod.default ?? mod.probe) as Probe | undefined
  if (probe === undefined || typeof probe !== "object") {
    throw new Error("the probe module exports no probe (default export or `probe`)")
  }
  return probe
}
