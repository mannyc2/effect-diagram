/**
 * The docs pages' bytes, for the bytes gate (step 13). `bun run docs:build` writes apps/docs/dist and
 * dist/pages.json, which names the files each page loads: its HTML, the stylesheet and the closure of its entry
 * scripts over their static imports. A page's bytes are those files gzipped at level 6 and summed, measured here
 * from the files themselves (not the build's own count). Fonts and thumbnails, which load after the page, aren't
 * counted.
 *
 * The rows live in bench/budgets.json `docs.pages`, keyed by the page's path. A row starts at its first
 * measurement plus 10%, rounded up to the next 100 B (`--docs-rows` writes the rows a page lacks, and lowers a row its
 * page beats to the same figure); it falls freely and rises only through a FRICTION.md entry, as every budget does.
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { n, ROOT } from "./workspace.ts"

export const APP = path.join(ROOT, "apps/docs")
const DIST = path.join(APP, "dist")

/** Code that only a development build of Effect UI holds, or Effect's devtools client: never in a built page. */
export const DEVELOPMENT = [
  { marker: "unmounted and mounted again in the same flush", what: "Effect UI's development checks (#ui/dev)" },
  { marker: "[effect/ui] hot reload", what: "Effect UI's hot reload (#ui/hot)" },
  { marker: "effect/ui/devtools", what: "Effect UI's devtools hook" },
  { marker: "ws://localhost:34437", what: "Effect's devtools client (effect/devtools)" }
] as const

export interface DocsRow {
  readonly budget: number
  readonly measured?: number
  readonly from?: string
}

export interface DocsPage {
  readonly path: string
  readonly files: ReadonlyArray<string>
  readonly bytes: number
  /**
   * Each script that holds development code, with what it holds: those it loads and those it loads on first use
   * (pages.json's `later`, which are not weighed).
   */
  readonly development: ReadonlyArray<string>
}

/** Builds the docs, or says why it could not. */
export const buildDocs = (): string | undefined => {
  const out = Bun.spawnSync([process.execPath, "run", "build"], { cwd: APP, stdout: "pipe", stderr: "pipe" })
  return out.exitCode === 0 ? undefined : `${out.stdout.toString()}${out.stderr.toString()}`.trim().slice(-2000)
}

/** A script chunk that loads after a page (step 14's character): its files, and their bytes as a page's are weighed. */
export interface DocsChunk {
  readonly name: string
  readonly files: ReadonlyArray<string>
  readonly bytes: number
  /** Each script that holds development code, as for a page: the character is bundled on its own. */
  readonly development: ReadonlyArray<string>
}

/** Every built page with its bytes, as dist/pages.json lists them, and each chunk it lists. */
export const measureDocs = (): {
  readonly commit: string
  readonly pages: ReadonlyArray<DocsPage>
  readonly chunks: ReadonlyArray<DocsChunk>
} => {
  const manifest: {
    commit: string
    pages: Record<string, { files: ReadonlyArray<string>; later?: ReadonlyArray<string> }>
    chunks?: Record<string, { files: ReadonlyArray<string> }>
  } = JSON.parse(fs.readFileSync(path.join(DIST, "pages.json"), "utf8"))
  const gz = new Map<string, number>()
  const weigh = (file: string): number => {
    const known = gz.get(file)
    if (known !== undefined) return known
    const size = Bun.gzipSync(fs.readFileSync(path.join(DIST, file)), { level: 6 }).length
    gz.set(file, size)
    return size
  }
  const development = (files: ReadonlyArray<string>): ReadonlyArray<string> =>
    files.filter((f) => f.endsWith(".js")).flatMap((file) => {
      const text = fs.readFileSync(path.join(DIST, file), "utf8")
      return DEVELOPMENT.filter((d) => text.includes(d.marker)).map((d) => `${file} holds ${d.what}`)
    })
  const pages = Object.entries(manifest.pages).map(([page, { files, later }]) => ({
    path: page,
    files,
    bytes: files.reduce((sum, file) => sum + weigh(file), 0),
    development: development([...files, ...(later ?? [])])
  }))
  const chunks = Object.entries(manifest.chunks ?? {}).map(([name, { files }]) => ({
    name,
    files,
    bytes: files.reduce((sum, file) => sum + weigh(file), 0),
    development: development(files)
  }))
  return { commit: manifest.commit, pages, chunks }
}

/** A first row: the measurement plus 10%, rounded up to the next 100 B, from the step the caller names. */
export const firstRow = (bytes: number, commit: string, step: string): DocsRow => ({
  budget: Math.ceil((bytes * 1.1) / 100) * 100,
  measured: bytes,
  from: `step ${step}, first measured at ${commit} (bun bench/gates/bytes.ts --docs-rows)`
})

/** A row its page beats, lowered to the measurement plus 10% (as `firstRow`); undefined when that is not lower. */
export const lowered = (row: DocsRow, bytes: number, commit: string, step: string): DocsRow | undefined => {
  const next = firstRow(bytes, commit, step)
  return next.budget >= row.budget ? undefined : {
    ...next,
    from: `step ${step}, lowered from ${n(row.budget)} B at ${commit} (bun bench/gates/bytes.ts --docs-rows)`
  }
}

/**
 * bench/budgets.json with its `docs` section replaced, every other byte as it was: the file keeps its own layout,
 * which a whole rewrite would lose. `docs` is the file's last key. The section is found and written at the file's
 * own indent (its first key's), since the file has been written with one space and with two: looking for the
 * other's would miss the section and add a second `docs` key.
 */
export const withDocs = (text: string, docs: unknown): string => {
  const indent = /^\{\n( +)"/.exec(text)?.[1] ?? "  "
  const body = JSON.stringify(docs, null, indent.length).replace(/\n/g, `\n${indent}`)
  const at = text.lastIndexOf(`\n${indent}"docs": `)
  const end = text.lastIndexOf("}")
  if (at >= 0) return `${text.slice(0, at)}\n${indent}"docs": ${body}\n${text.slice(end)}`
  const last = text.slice(0, end).trimEnd()
  return `${last},\n${indent}"docs": ${body}\n${text.slice(end)}`
}
