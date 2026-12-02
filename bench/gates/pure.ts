/**
 * The PURE-mark gate: bench/lib/pure.ts over every module of every published package's src (the bins run code by
 * design and are not checked).
 *
 *   bun bench/gates/pure.ts
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { findings } from "../lib/pure.ts"
import { finish, packages, ROOT } from "../lib/workspace.ts"

const files: Array<string> = []
const walk = (dir: string): void => {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(ts|tsx|mts)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) files.push(full)
  }
}
for (const pkg of packages()) walk(path.join(pkg.dir, "src"))
const failures: Array<string> = []
for (const file of files.sort()) {
  for (const f of await findings(file, fs.readFileSync(file, "utf8"))) {
    failures.push(`${path.relative(ROOT, file)}:${f.line}:${f.column}: ${f.what}: ${f.text}`)
  }
}
finish("pure", failures, `${files.length} modules checked`)
