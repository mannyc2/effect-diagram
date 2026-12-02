/**
 * The bytes gate: gzipped bytes of every entry and page against bench/budgets.json `bytes`, weighed by
 * bench/lib/bytes.ts (Bun.build, minified, for a browser, Effect and Effect UI outside, gzip level 6).
 *
 *   bun bench/gates/bytes.ts [--lock]
 *
 * - Every export of every package needs a row (`bytes.entries`, `fontModule` for ./fonts/geist), unless
 *   `bytes.outside` names it; an export with no row fails. A row whose export or page fixture does not exist yet is
 *   pending, and listed.
 * - A page row is measured as its fixture (bench/fixtures/<page>.ts), keyed by the fixture's hash: the hashes are
 *   locked in bench/pages.lock.json, so a page can't pass by changing what it imports without saying so. A changed
 *   or new fixture fails until `--lock` records it (say why in the commit).
 * - Draw-only pages (and the morph page) are also built with Effect inside: 0 effect/Schema modules
 *   (`schemaOnDrawPages`), and what Effect adds within `effectBundled`. Pages that read Mermaid: what Effect adds
 *   within `effectBundledFromMermaid`.
 */
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import { build, EFFECT_INSIDE, OUTSIDE, schemaModules } from "../lib/bytes.ts"
import { budgets, entries, finish, n, ROOT, SOURCE } from "../lib/workspace.ts"

const B = budgets()
const failures: Array<string> = []
const lines: Array<string> = []
const pending: Array<string> = []
const lockFile = path.join(ROOT, "bench/pages.lock.json")
const lock: Record<string, string> = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, "utf8")) : {}
const relock = process.argv.includes("--lock")
const nextLock: Record<string, string> = {}
const outside = new Set(Object.keys(B.bytes.outside ?? {}))
const rows = B.bytes.entries as Record<string, { budget: number; fixture?: string; file?: string }>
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
  if (gzipped > row.budget) failures.push(`entry ${entry.row}: ${n(gzipped)} B gzip > ${n(row.budget)}`)
  lines.push(`${entry.row}: ${n(gzipped)} / ${n(row.budget)} B`)
}

// Pages: rows named for a page, measured as their fixture.
const isPage = (name: string): boolean =>
  name !== "." && !name.startsWith("./") && !name.startsWith("effect-diagram-ui ")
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

for (const line of lines) console.log(`  ${line}`)
console.log(`  pending (no export or fixture yet): ${pending.length} rows`)
finish("bytes", failures, `${lines.length} weighed, ${pending.length} pending`)
