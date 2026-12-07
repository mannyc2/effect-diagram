/**
 * The bytes gate: gzipped bytes of every entry and page against bench/budgets.json `bytes`, weighed by
 * bench/lib/bytes.ts (Bun.build, minified, for a browser, Effect outside with effect/ui in it, gzip level 6).
 *
 *   bun bench/gates/bytes.ts [--lock] [--docs-rows]
 *
 * - A row may carry a `ceiling` the user set (`ceilingWhy` names the ruling): a row whose budget is over it fails, so
 *   a rise past it goes to the user, never through FRICTION.md alone.
 * - Every export of every package needs a row (`bytes.entries`, `fontModule` for ./fonts/geist), unless
 *   `bytes.outside` names it; an export with no row fails. A row whose export or page fixture does not exist yet is
 *   pending, and listed.
 * - A page row is measured as its fixture (bench/fixtures/<page>.ts), keyed by the fixture's hash: the hashes are
 *   locked in bench/pages.lock.json, so a page can't pass by changing what it imports without saying so. A changed
 *   or new fixture fails until `--lock` records it (say why in the commit).
 * - Draw-only pages (and the morph page) are also built with Effect inside: 0 effect/Schema modules
 *   (`schemaOnDrawPages`), and what Effect adds within `effectBundled`. Pages that read Mermaid: what Effect adds
 *   within `effectBundledFromMermaid`.
 * - Docs pages (step 13): `bun run docs:build`, then each page of apps/docs/dist/pages.json against its row in
 *   `docs.pages` (bench/lib/docs.ts says what a page's bytes are). A page with no row fails, and so does a row with
 *   no page; `--docs-rows` writes a missing row at the first measurement plus 10%, and lowers a row its page beats
 *   to the same figure (rows never rise here). A page whose scripts hold Effect UI's development code or Effect's
 *   devtools fails.
 */
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import { build, EFFECT_INSIDE, OUTSIDE, schemaModules } from "../lib/bytes.ts"
import { APP, buildDocs, type DocsRow, firstRow, lowered, measureDocs, withDocs } from "../lib/docs.ts"
import { budgets, entries, finish, n, ROOT, SOURCE } from "../lib/workspace.ts"

const B = budgets()
const failures: Array<string> = []
const lines: Array<string> = []
/** The docs rows --docs-rows lowered, printed after the rows weighed (and not counted among them). */
const lowerings: Array<string> = []
const pending: Array<string> = []
const lockFile = path.join(ROOT, "bench/pages.lock.json")
const lock: Record<string, string> = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, "utf8")) : {}
const relock = process.argv.includes("--lock")
const nextLock: Record<string, string> = {}
const outside = new Set(Object.keys(B.bytes.outside ?? {}))
const rows = B.bytes.entries as Record<
  string,
  { budget: number; fixture?: string; file?: string; ceiling?: number; ceilingWhy?: string }
>
for (const [name, row] of Object.entries(rows)) {
  if (row.ceiling !== undefined && row.budget > row.ceiling) {
    failures.push(
      `${name}: its row ${n(row.budget)} B is over the user's ceiling ${n(row.ceiling)} (${
        row.ceilingWhy ?? "no ruling named"
      }): a rise past it is the user's call`
    )
  }
}
const conditions = [SOURCE]

const weigh = async (file: string, external: ReadonlyArray<string>) => build(file, { external, conditions })

// Entries: every export needs a row; each row with an export is weighed.
const exported = new Set<string>()
for (const entry of entries()) {
  exported.add(entry.row)
  if (outside.has(entry.subpath)) {
    lines.push(`${entry.row}: outside (${B.bytes.outside[entry.subpath]})`)
    continue
  }
  const row = rows[entry.row] ?? (entry.subpath === "./fonts/geist" ? B.bytes.fontModule : undefined)
  if (row === undefined) {
    failures.push(
      `entry ${entry.row} (${path.relative(ROOT, entry.file)}) has no row in bench/budgets.json bytes.entries`
    )
    continue
  }
  if (!fs.existsSync(entry.file)) {
    failures.push(`entry ${entry.row}: ${path.relative(ROOT, entry.file)} does not exist`)
    continue
  }
  const { gzipped } = await weigh(entry.file, OUTSIDE)
  // Isolated single-entry rows allow sharing headroom (max +500 B or +5%, never past a user ceiling) so shared
  // internal helpers are not copy-pasted to dodge zero-headroom ratchets; page fixtures and docs pages stay strict.
  const headroom = entry.subpath === "."
    ? row.budget
    : Math.max(row.budget + 500, Math.ceil(row.budget * 1.05))
  const allowed = row.ceiling !== undefined ? Math.min(row.ceiling, headroom) : headroom
  if (gzipped > allowed) {
    failures.push(`entry ${entry.row}: ${n(gzipped)} B gzip > ${n(allowed)} (row ${n(row.budget)})`)
  }
  lines.push(`${entry.row}: ${n(gzipped)} / ${n(row.budget)} B`)
}

// Pages: rows named for a page, measured as their fixture.
const isPage = (name: string): boolean => name !== "." && !name.startsWith("./")
const sha = (file: string): string => createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16)
for (const [name, row] of Object.entries(rows)) {
  if (!isPage(name)) {
    if (!exported.has(name)) pending.push(name)
    continue
  }
  const fixture = path.join(ROOT, row.fixture ?? "")
  if (row.fixture === undefined || !fs.existsSync(fixture)) {
    pending.push(name)
    continue
  }
  const rel = path.relative(ROOT, fixture)
  const hash = sha(fixture)
  nextLock[rel] = hash
  if (!relock && lock[rel] !== hash) {
    failures.push(
      `page ${name}: ${rel} is ${lock[rel] === undefined ? "new" : "changed"} (sha256 ${hash}, locked ${
        lock[rel] ?? "none"
      }); lock it with \`bun run bytes --lock\` and say why in the commit`
    )
  }
  const out = await weigh(fixture, OUTSIDE)
  if (out.gzipped > row.budget) failures.push(`page ${name}: ${n(out.gzipped)} B gzip > ${n(row.budget)}`)
  let extra = ""
  const drawOnly = name.includes("draw only") || name.startsWith("morph page")
  const fromMermaid = name.includes("from Mermaid")
  if (drawOnly || fromMermaid) {
    const inside = await weigh(fixture, EFFECT_INSIDE)
    const added = inside.gzipped - out.gzipped
    const cap = drawOnly ? B.bytes.effectBundled : B.bytes.effectBundledFromMermaid
    if (added > cap.budget) {
      failures.push(
        `page ${name}: Effect inside adds ${n(added)} B gzip > ${n(cap.budget)} (${
          drawOnly ? "effectBundled" : "effectBundledFromMermaid"
        })`
      )
    }
    extra = `, Effect inside +${n(added)} / ${n(cap.budget)}`
    if (drawOnly) {
      const schema = schemaModules(inside.inputs)
      if (schema.length > B.bytes.schemaOnDrawPages.budget) {
        failures.push(
          `page ${name}: ${schema.length} effect/Schema modules on a draw-only page (budget ${B.bytes.schemaOnDrawPages.budget}): ${
            schema.slice(0, 4).join(", ")
          }`
        )
      }
      extra += `, Schema modules ${schema.length}`
    }
  }
  lines.push(`${name} [${rel} ${hash}]: ${n(out.gzipped)} / ${n(row.budget)} B${extra}`)
}
for (const rel of Object.keys(lock)) {
  if (!(rel in nextLock) && fs.existsSync(path.join(ROOT, rel))) nextLock[rel] = lock[rel]!
}
if (relock) fs.writeFileSync(lockFile, `${JSON.stringify(nextLock, null, 2)}\n`)

// Docs pages: the site as built, each page's own files (bench/lib/docs.ts).
const DOCS_NOTE = "Step 13: each docs page's bytes, measured by bench/gates/bytes.ts after `bun run docs:build` " +
  "(bench/lib/docs.ts): its HTML, its stylesheet (assets/site.css, or assets/ui.css on /design's pages) and the " +
  "closure of its entry scripts over their static imports, " +
  "each gzipped at level 6 and summed; fonts and thumbnails, which load after the page, are not counted, nor an " +
  "island's code and state that load on its first use (its loader is). A row starts at its first measurement plus " +
  "10%, rounded up to the next 100 B (--docs-rows writes it, and lowers a row its page beats to the same figure); " +
  "it falls freely and rises only through FRICTION.md."
const docsRows: Record<string, DocsRow> = B.docs?.pages ?? {}
// The scripts no page loads up front (the character's, after idle; the room's morph, on first use), each with its own
// row, since no page's row counts them.
const CHUNKS_NOTE =
  "Steps 13 and 14: each script no page loads up front, weighed as a page's scripts are: the chunk's entry and " +
  "the closure of its static imports, each gzipped at level 6 and summed. The character (step 14) loads after a " +
  "page with tours is idle; the room's morph (step 13) loads when a type page's room first moves. Each is " +
  "bundled on its own so that it leaves the pages' chunks as they were: the character one file with its own " +
  "copy of Effect and Effect UI, the morph one file with the little of the library it needs (Motion.between and " +
  "Svg.write). The files they fetch (a page's cast, /c/<page>.json; a type page's forms, " +
  "assets/forms-<type>-<hash>.json) are not counted. A row starts at its first measurement plus 10%, rounded up " +
  "to the next 100 B (--docs-rows writes it)."
/** The step each chunk came with, for its rows' `from`. */
const chunkStep = (name: string): string => (name === "character" ? "14" : "13")
const chunkRows: Record<string, DocsRow> = B.docs?.chunks ?? {}
if (fs.existsSync(path.join(APP, "package.json"))) {
  const failed = buildDocs()
  if (failed !== undefined) failures.push(`docs: bun run docs:build failed: ${failed}`)
  else {
    const { chunks, commit, pages } = measureDocs()
    const adding = process.argv.includes("--docs-rows")
    const added: Record<string, DocsRow> = {}
    const addedChunks: Record<string, DocsRow> = {}
    // Rows a page or chunk beats, lowered by --docs-rows (each with its old budget, for the report).
    const lower: Record<string, DocsRow> = {}
    const lowerChunks: Record<string, DocsRow> = {}
    for (const chunk of chunks) {
      for (const held of chunk.development) failures.push(`docs chunk ${chunk.name}: ${held}`)
      const row = chunkRows[chunk.name]
      if (row === undefined) {
        if (adding) addedChunks[chunk.name] = firstRow(chunk.bytes, commit, chunkStep(chunk.name))
        else {
          failures.push(
            `docs chunk ${chunk.name} has no row in bench/budgets.json docs.chunks (${
              n(chunk.bytes)
            } B gzip); \`bun run bytes --docs-rows\` writes its first`
          )
        }
        continue
      }
      if (chunk.bytes > row.budget) {
        failures.push(`docs chunk ${chunk.name}: ${n(chunk.bytes)} B gzip > ${n(row.budget)}`)
      }
      const less = adding ? lowered(row, chunk.bytes, commit, chunkStep(chunk.name)) : undefined
      if (less !== undefined) {
        lowerChunks[chunk.name] = less
        lowerings.push(`docs chunk ${chunk.name}: row ${n(row.budget)} -> ${n(less.budget)} B (lowered)`)
      }
      lines.push(`docs chunk ${chunk.name} (${chunk.files.length} files): ${n(chunk.bytes)} / ${n(row.budget)} B`)
    }
    for (const name of Object.keys(chunkRows)) {
      if (!chunks.some((c) => c.name === name)) {
        failures.push(`docs chunk ${name} has a row in bench/budgets.json but the build has no such chunk`)
      }
    }
    for (const page of pages) {
      for (const held of page.development) failures.push(`docs page ${page.path}: ${held}`)
      const row = docsRows[page.path]
      if (row === undefined) {
        if (adding) added[page.path] = firstRow(page.bytes, commit, "13")
        else {
          failures.push(
            `docs page ${page.path} has no row in bench/budgets.json docs.pages (${
              n(page.bytes)
            } B gzip); \`bun run bytes --docs-rows\` writes its first`
          )
        }
        continue
      }
      if (page.bytes > row.budget) failures.push(`docs page ${page.path}: ${n(page.bytes)} B gzip > ${n(row.budget)}`)
      const less = adding ? lowered(row, page.bytes, commit, "13") : undefined
      if (less !== undefined) {
        lower[page.path] = less
        lowerings.push(`docs ${page.path}: row ${n(row.budget)} -> ${n(less.budget)} B (lowered)`)
      }
      lines.push(`docs ${page.path}: ${n(page.bytes)} / ${n(row.budget)} B`)
    }
    const built = new Set(pages.map((p) => p.path))
    for (const page of Object.keys(docsRows)) {
      if (!built.has(page)) {
        failures.push(`docs page ${page} has a row in bench/budgets.json but the build has no such page`)
      }
    }
    const changed = [added, addedChunks, lower, lowerChunks].some((rows) => Object.keys(rows).length > 0)
    if (changed) {
      const file = path.join(ROOT, "bench/budgets.json")
      const allChunks = { ...chunkRows, ...lowerChunks, ...addedChunks }
      const docs = {
        note: B.docs?.note ?? DOCS_NOTE,
        pages: { ...docsRows, ...lower, ...added },
        ...(Object.keys(allChunks).length === 0
          ? {}
          : { chunksNote: B.docs?.chunksNote ?? CHUNKS_NOTE, chunks: allChunks })
      }
      fs.writeFileSync(file, withDocs(fs.readFileSync(file, "utf8"), docs))
      for (const [page, row] of Object.entries(added)) {
        lines.push(`docs ${page}: ${n(row.measured ?? 0)} / ${n(row.budget)} B (first row written)`)
      }
      for (const [name, row] of Object.entries(addedChunks)) {
        lines.push(`docs chunk ${name}: ${n(row.measured ?? 0)} / ${n(row.budget)} B (first row written)`)
      }
    }
  }
}

for (const line of lines) console.log(`  ${line}`)
for (const line of lowerings) console.log(`  ${line}`)
console.log(`  pending (no export or fixture yet): ${pending.length} rows`)
finish("bytes", failures, `${lines.length} weighed, ${pending.length} pending`)
