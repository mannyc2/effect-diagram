/**
 * The lines gate: code lines by loc.py's method (bench/lib/loc.ts) against bench/budgets.json `lines`.
 *
 *   bun bench/gates/lines.ts [--step <id>] [--base <rev>]
 *
 * - The package: every published package's src and the bins, at most `lines.package.budget`.
 * - Each type (src/types/<folder>): at most 25% over its row, while its family's sum stays within the sum of the
 *   family's rows (over the types built so far).
 * - Each step: the net change in package code lines over the commits carrying its `Step: <id>` trailer since the
 *   base (merges skipped, since a lane's own commits carry its changes), plus the working tree's change for the
 *   current step (--step, else $STEP, else the branch `lane/<id>-...`). A step with no row in `lines.steps` (1, 13,
 *   14, 15) may not add package code. A commit that changes package code without a trailer fails.
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { countText, countTree, isCounted } from "../lib/loc.ts"
import { budgets, finish, git, n, ROOT, SOURCE_DIRS } from "../lib/workspace.ts"

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const B = budgets()
const failures: Array<string> = []
const report: Array<string> = []

// The package total.
const tree = countTree(ROOT, [...SOURCE_DIRS])
const total = tree.total.code
if (total > B.lines.package.budget) failures.push(`package: ${n(total)} code lines > ${n(B.lines.package.budget)}`)
report.push(`package ${n(total)} / ${n(B.lines.package.budget)} code lines (${tree.total.files} files)`)

// Each type, and its family.
const folder = (type: string): string => (type === "quadrantChart" ? "quadrant" : type.toLowerCase())
const families = new Map<string, { measured: number; budget: number; types: Array<string> }>()
for (const [type, row] of Object.entries(B.lines.types as Record<string, { budget: number; family: string }>)) {
  const dir = path.join(ROOT, "packages/effect-diagram/src/types", folder(type))
  if (!fs.existsSync(dir)) continue
  const code = countTree(ROOT, [path.relative(ROOT, dir)]).total.code
  const allowed = Math.floor(row.budget * 1.25)
  if (code > allowed) {
    failures.push(`type ${type}: ${n(code)} code lines > ${n(allowed)} (its row ${n(row.budget)} plus 25%)`)
  }
  const family = families.get(row.family) ?? { measured: 0, budget: 0, types: [] }
  family.measured += code
  family.budget += row.budget
  family.types.push(type)
  families.set(row.family, family)
  report.push(`type ${type} ${n(code)} / ${n(row.budget)} (+25%: ${n(allowed)})`)
}
for (const [name, family] of families) {
  if (family.measured > family.budget) {
    failures.push(
      `family ${name}: ${n(family.measured)} code lines > ${n(family.budget)} (the rows of ${family.types.join(", ")})`
    )
  }
  report.push(`family ${name} ${n(family.measured)} / ${n(family.budget)}`)
}

// Each step.
const stepRows = new Map(
  Object.entries(B.lines.steps as Record<string, { budget: number }>).map((
    [key, row]
  ) => [key.split(" ")[0]!, { key, budget: row.budget }])
)
const current = (() => {
  const given = flag("--step") ?? process.env.STEP
  if (given !== undefined && given !== "") return given
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).trim()
  return /^lane\/([0-9]+[a-z]?)(?:-|$)/.exec(branch)?.[1]
})()
const base = flag("--base") ?? "9fed63dc"
const codeAt = (rev: string, file: string): number => {
  if (!isCounted(file)) return 0
  const show = Bun.spawnSync(["git", "show", `${rev}:${file}`], { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  return show.exitCode === 0 ? countText(show.stdout.toString()).code : 0
}
const deltas = new Map<string, number>()
const add = (step: string, delta: number): void => {
  deltas.set(step, (deltas.get(step) ?? 0) + delta)
}
const commits = git(["rev-list", "--no-merges", "--reverse", `${base}..HEAD`]).split("\n").filter(Boolean)
for (const sha of commits) {
  const files = git(["diff-tree", "--no-commit-id", "-r", "--name-only", `${sha}^`, sha, "--", ...SOURCE_DIRS]).split(
    "\n"
  ).filter(Boolean)
  if (files.length === 0) continue
  const step = git(["log", "-1", "--format=%(trailers:key=Step,valueonly,separator=%x2C)", sha]).trim()
  const delta = files.reduce((sum, file) => sum + codeAt(sha, file) - codeAt(`${sha}^`, file), 0)
  if (step === "") {
    failures.push(
      `commit ${sha.slice(0, 8)} changes package code (${delta >= 0 ? "+" : ""}${n(delta)} lines) with no Step: trailer`
    )
    continue
  }
  add(step, delta)
}
const dirty = [
  ...git(["diff", "--name-only", "HEAD", "--", ...SOURCE_DIRS]).split("\n"),
  ...git(["ls-files", "--others", "--exclude-standard", "--", ...SOURCE_DIRS]).split("\n")
].filter(Boolean)
const dirtyDelta = [...new Set(dirty)].reduce((sum, file) => {
  const full = path.join(ROOT, file)
  const now = fs.existsSync(full) && isCounted(file) ? countText(fs.readFileSync(full, "utf8")).code : 0
  return sum + now - codeAt("HEAD", file)
}, 0)
if (dirtyDelta !== 0) {
  if (current === undefined) {
    failures.push(
      `the working tree changes package code by ${n(dirtyDelta)} lines and no step is known (pass --step <id>)`
    )
  } else add(current, dirtyDelta)
}
if (current !== undefined && !deltas.has(current)) deltas.set(current, 0)
for (const [step, delta] of [...deltas].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))) {
  const row = stepRows.get(step)
  const budget = row?.budget ?? 0
  const name = row?.key ?? `${step} (no row: budget 0)`
  if (delta > budget) failures.push(`step ${name}: ${n(delta)} code lines > ${n(budget)}`)
  report.push(`step ${name} ${delta >= 0 ? "+" : ""}${n(delta)} / ${n(budget)}`)
}

for (const line of report) console.log(`  ${line}`)
finish(
  "lines",
  failures,
  `package ${n(total)} of ${n(B.lines.package.budget)}${current === undefined ? "" : `, current step ${current}`}`
)
