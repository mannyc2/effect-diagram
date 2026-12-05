/**
 * Reads the plan's example catalog (research/r9-docs-examples/catalog.md, §A and §B) into src/catalog.json: every
 * planned example with its real source, which the gallery shows as "Not drawn yet" until an example file draws it.
 *
 *   bun scripts/catalog.ts <path to catalog.md>
 */
import * as fs from "node:fs"
import * as path from "node:path"

const file = process.argv[2]
if (file === undefined) throw new Error("usage: bun scripts/catalog.ts <path to catalog.md>")
const rows: Array<Record<string, unknown>> = []
let section = ""
let group = ""
for (const line of fs.readFileSync(file, "utf8").split("\n")) {
  if (line.startsWith("## §")) section = line.slice(3, 5).trim()
  if (line.startsWith("### ")) group = line.slice(4).replace(/\s*\(\d+\)\s*$/, "")
  if (!line.startsWith("| `") || (section !== "§A" && section !== "§B")) continue
  const cells = line.split(" | ").map((c) => c.replace(/^\|\s*|\s*\|$/g, "").trim())
  const [id, title, types, features, level, source, story] = cells
  if (id === undefined || story === undefined) continue
  const urls = [...(source ?? "").matchAll(/<(https?:\/\/[^>]+)>/g)].map((m) => m[1])
  const cite = (source ?? "").replace(/\s*<https?:\/\/[^>]+>/g, "").replace(/`/g, "").trim()
  rows.push({
    id: id.replace(/`/g, ""),
    title: title!.replace(/`/g, ""),
    types: types!.split(",").map((t) => t.trim()),
    features: features!.split(",").map((f) => f.trim()).filter((f) => f !== "" && f !== "—"),
    level: Number(level),
    source: { cite, ...(urls.length > 0 ? { url: urls[0] } : {}) },
    story: story.replace(/\s*\*\*W\d+\*\*/g, "").replace(/\s*\(\*\*NEW\*\*[^)]*\)/g, "").replace(/\*\*/g, "").trim(),
    group,
    needs: /\*\*NEW\*\*/.test(line)
      ? (/\(\*\*NEW\*\*:?\s*([^)]*)\)/.exec(line)?.[1]?.trim() || "a capability not built")
      : undefined
  })
}
const out = path.join(import.meta.dirname, "../src/catalog.json")
fs.writeFileSync(out, `${JSON.stringify(rows, null, 1)}\n`)
console.log(
  `${rows.length} catalog rows (${rows.filter((r) => r["needs"] !== undefined).length} need a capability) -> ${out}`
)
