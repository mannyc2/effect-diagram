/**
 * One page's bytes, as today's bench/bytes.ts and research/baseline/measure.ts weigh them: Bun.build, minified, for
 * a browser, with the external modules left out; chunk names rewritten from the modules each holds (today's
 * bench/chunks.ts), so the same files weigh the same from any folder; each chunk a page loads at first (the entry's
 * chunk and its static imports) gzipped at level 6 and summed. The metafile's inputs come back too, so a gate can
 * say which modules a page holds (no effect/Schema on a draw-only page).
 */
import { createHash } from "node:crypto"
import * as path from "node:path"

export interface Built {
  readonly minified: number
  readonly gzipped: number
  readonly chunks: number
  readonly modules: number
  /** Every module the loaded chunks hold, as the metafile names them (node_modules paths kept from node_modules/). */
  readonly inputs: ReadonlyArray<string>
}

export interface BuildOptions {
  readonly external: ReadonlyArray<string>
  readonly conditions: ReadonlyArray<string>
  /** Split chunks and count only what loads at first (a page that imports more later). */
  readonly first?: boolean
  readonly target?: "browser" | "bun"
}

/** Effect and Effect UI outside: the figures the budgets were measured with. */
export const OUTSIDE: ReadonlyArray<string> = ["effect", "effect/*", "@effect/ui", "@effect/ui/*"]
/** Effect inside (what a reader downloads); Effect UI stays outside until it ships inside `effect`. */
export const EFFECT_INSIDE: ReadonlyArray<string> = ["@effect/ui", "@effect/ui/*", "effect/ui", "effect/ui/*"]

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex")

/** Where a module sits: from node_modules/ on for a dependency, else relative to `from`. */
const placed = (module: string, from: string): string => {
  const at = module.lastIndexOf("node_modules/")
  return at >= 0 ? module.slice(at) : path.relative(from, module)
}

/** bench/chunks.ts `renamed`, replicated: chunk names from the modules each holds. */
const renamed = (
  chunks: ReadonlyArray<{ name: string | null; text: string; modules: ReadonlyArray<string> }>,
  from: string
): ReadonlyArray<string> => {
  const bun = chunks.flatMap(({ name }) => (name === null ? [] : [name]))
  if (bun.length === 0) return chunks.map(({ text }) => text)
  const found = new RegExp(`(?<![\\w$])(?:${bun.join("|")})(?![\\w$])`, "g")
  const names = new Map(chunks.flatMap(({ name, modules }) => {
    if (name === null) return []
    const held = modules.map((m) => placed(m, from)).sort().join("\n")
    const hash = BigInt(`0x${sha256(held)}`).toString(36)
    return [[name, hash.padStart(name.length, "0").slice(-name.length)] as const]
  }))
  return chunks.map(({ text }) => text.replace(found, (name) => names.get(name) ?? name))
}

/** bench/bytes.ts `bundle`, replicated, with gzip at level 6 named. */
export const build = async (file: string, options: BuildOptions): Promise<Built> => {
  const out = await Bun.build({
    minify: true,
    target: options.target ?? "browser",
    external: [...options.external],
    conditions: [...options.conditions],
    entrypoints: [file],
    metafile: true,
    splitting: options.first === true
  })
  if (!out.success || out.metafile === undefined) throw new Error(out.logs.map(String).join("\n"))
  const chunks = out.metafile.outputs
  const own = Object.keys(chunks).find((chunk) => chunks[chunk]?.entryPoint !== undefined) ?? ""
  const loaded = new Set([own])
  for (const chunk of loaded) {
    for (const { path: next, kind } of chunks[chunk]?.imports ?? []) {
      if (kind !== "dynamic-import" && chunks[next] !== undefined) loaded.add(next)
    }
  }
  const raw = await Promise.all(out.outputs.map(async (output) => ({
    name: output.hash,
    text: await output.text(),
    modules: Object.keys(chunks[output.path]?.inputs ?? {}).map((input) => path.resolve(input))
  })))
  const texts = renamed(raw, path.dirname(file))
  let minified = 0
  let gzipped = 0
  const inputs: Array<string> = []
  for (const [at, output] of out.outputs.entries()) {
    if (!loaded.has(output.path)) continue
    const text = texts[at] ?? ""
    minified += text.length
    gzipped += Bun.gzipSync(text, { level: 6 }).length
    for (const input of Object.keys(chunks[output.path]?.inputs ?? {})) {
      inputs.push(placed(path.resolve(input), path.dirname(file)))
    }
  }
  return { minified, gzipped, chunks: loaded.size, modules: inputs.length, inputs }
}

/** Effect's Schema modules (Schema, SchemaAST, JsonSchema, internal/schema/*, ...) and Optic, among a build's inputs. */
export const schemaModules = (inputs: ReadonlyArray<string>): ReadonlyArray<string> =>
  inputs.filter((input) =>
    /node_modules\/effect\/dist\/(?:[^/]*\/)*[^/]*schema[^/]*\.js$/i.test(input) ||
    /node_modules\/effect\/dist\/(?:[^/]*\/)*schema\//i.test(input)
  )
export const opticModules = (inputs: ReadonlyArray<string>): ReadonlyArray<string> =>
  inputs.filter((input) => /node_modules\/effect\/dist\/(?:.*\/)?Optic[^/]*\.js$/.test(input))
