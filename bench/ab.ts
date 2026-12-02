/**
 * The interleaved A/B runner (s1's ab-drag.sh and ab-yard.sh, as one bun script): bench/measure.ts on A (today's
 * main, in its pinned worktree, with probes/today.ts) and on B (a candidate, with its probe), A/B/A/B for `rounds`
 * rounds in one session, each run's 1-minute load recorded at its start and end. Each pair of BUDGETS `ab` is the
 * median of B's run medians over the median of A's (new over today), checked against `ab.max` or the pair's
 * accepted regression.
 *
 *   bun bench/ab.ts [--a <worktree>] [--a-probe <probe.ts>] [--a-config <cfg.json>]
 *                   [--b <worktree>] [--b-probe <probe.ts>] [--b-config <cfg.json>]
 *                   [--rounds 5] [--only layout,firstDraw,typeDraw,drag,firstBoard] [--types flowchart,pie]
 *                   [--quick] [--out <dir>] [--report-only]
 *
 * A defaults to the pinned worktree (`pinned` in the gitignored bench/local.json, else
 * ~/Documents/effect-diagram-pinned-main) with bench/probes/today.ts; B to this worktree with
 * bench/probes/rewrite.ts. Pairs one side does not support are listed, not compared. Exits 1 when a compared pair
 * is over its limit (unless --report-only).
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { budgets, ROOT } from "./lib/workspace.ts"

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const home = (p: string): string => p.replace(/^~(?=\/|$)/, os.homedir())
const localFile = path.join(ROOT, "bench/local.json")
const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, "utf8")) : {}
const side = (name: "a" | "b") => {
  const worktree = flag(`--${name}`) ?? (name === "a" ? local.pinned ?? "~/Documents/effect-diagram-pinned-main" : ROOT)
  const probe = flag(`--${name}-probe`) ??
    path.join(ROOT, name === "a" ? "bench/probes/today.ts" : "bench/probes/rewrite.ts")
  const config = flag(`--${name}-config`)
  return {
    worktree: path.resolve(home(worktree)),
    probe: path.resolve(home(probe)),
    config: config === undefined ? undefined : path.resolve(home(config))
  }
}
const A = side("a")
const B = side("b")
const rounds = Number(flag("--rounds") ?? 5)
const only = flag("--only") ?? "layout,firstDraw,typeDraw,drag,firstBoard"
const types = flag("--types")
const quick = argv.includes("--quick")
const out = path.resolve(
  home(flag("--out") ?? path.join(ROOT, "bench/runs", `ab-${new Date().toISOString().replace(/[:.]/g, "-")}`))
)
fs.mkdirSync(out, { recursive: true })
const load = (): number => Number(os.loadavg()[0]!.toFixed(2))

interface Run {
  readonly side: "A" | "B"
  readonly round: number
  readonly file: string
  readonly loadStart: number
  readonly loadEnd: number
  readonly seconds: number
}
const runs: Array<Run> = []
const measure = (which: "A" | "B", round: number): Run => {
  const s = which === "A" ? A : B
  const file = path.join(out, `${which}-${round}.json`)
  const cmd = [
    process.execPath,
    path.join(ROOT, "bench/measure.ts"),
    "--worktree",
    s.worktree,
    "--probe",
    s.probe,
    ...(s.config === undefined ? [] : ["--config", s.config]),
    "--only",
    only,
    "--out",
    file,
    ...(types === undefined ? [] : ["--types", types]),
    ...(quick ? ["--quick"] : [])
  ]
  const loadStart = load()
  const t0 = performance.now()
  const ran = Bun.spawnSync(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  const run = {
    side: which,
    round,
    file,
    loadStart,
    loadEnd: load(),
    seconds: Number(((performance.now() - t0) / 1000).toFixed(1))
  }
  if (!fs.existsSync(file)) {
    throw new Error(`measure.ts on ${which} wrote nothing:\n${ran.stdout.toString()}${ran.stderr.toString()}`)
  }
  console.log(`  round ${round} ${which}: ${run.seconds} s, load ${loadStart} -> ${run.loadEnd}`)
  return run
}

console.log(
  `ab: A ${A.worktree} (${path.basename(A.probe)}), B ${B.worktree} (${
    path.basename(B.probe)
  }), ${rounds} rounds A/B, --only ${only}${quick ? ", quick" : ""}`
)
for (let round = 1; round <= rounds; round++) {
  runs.push(measure("A", round))
  runs.push(measure("B", round))
}

// Every pair's value in one run, keyed as BUDGETS `ab.accepted` names pairs.
const values = (file: string): Map<string, number> => {
  const m = JSON.parse(fs.readFileSync(file, "utf8")).measures as Record<string, any>
  const found = new Map<string, number>()
  const put = (key: string, value: unknown): void => {
    if (typeof value === "number" && Number.isFinite(value)) found.set(key, value)
  }
  for (const row of m.layout?.random ?? []) {
    put(`layered layout at ${row.nodes} nodes`, row.freshMedianMs)
    put(`layout at ${row.nodes} nodes, prepared graph (s0's method; not gated)`, row.medianMs)
  }
  for (const what of ["firstDraw", "firstBoard"]) {
    for (const mode of m[what]?.modes ?? []) {
      if (mode.status === "ok" && mode.from === "source") put(`${what}, ${mode.runtime}`, mode.netMs)
    }
  }
  for (const row of m.typeDraw?.rows ?? []) {
    if (row.status !== "ok") continue
    put(`typeDraw ${row.type}, early calls`, row.earlyMs)
    put(`typeDraw ${row.type}, first call`, row.firstMs)
    put(`typeDraw ${row.type}, warm`, row.warmMs)
    put(`typeDraw ${row.type}, 30 calls after 5 (the baseline's method; not gated)`, row.medianMs)
  }
  for (const row of m.drag?.rows ?? []) {
    const what = String(row.input).startsWith("move a node") ? "a node" : "a line"
    put(`drag start p95, ${what}`, row.p95?.startMs?.p95)
    put(`drag step p95, ${what}`, row.p95?.stepMs?.p95)
    put(`drag frame p95, ${what}`, row.p95?.frameMs?.p95)
  }
  return found
}
const median = (xs: ReadonlyArray<number>): number => {
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}
const B_ = budgets().ab
const limitOf = (key: string): { max: number; why: string } => {
  const accepted = B_.accepted as Record<string, { max: number }>
  const type = /^typeDraw (\w+), (early calls|first call)$/.exec(key)
  const hit = accepted[key] ?? (type !== null ? accepted[`typeDraw ${type[1]} and its first call`] : undefined)
  return hit === undefined ? { max: B_.max, why: "ab.max" } : { max: hit.max, why: "accepted" }
}
const perRun = {
  A: runs.filter((r) => r.side === "A").map((r) => values(r.file)),
  B: runs.filter((r) => r.side === "B").map((r) => values(r.file))
}
const keys = [...new Set([...perRun.A, ...perRun.B].flatMap((v) => [...v.keys()]))]
const rows: Array<any> = []
const failures: Array<string> = []
for (const key of keys) {
  const a = perRun.A.map((v) => v.get(key)).filter((x): x is number => x !== undefined)
  const b = perRun.B.map((v) => v.get(key)).filter((x): x is number => x !== undefined)
  if (a.length === 0 || b.length === 0) {
    rows.push({ key, status: a.length === 0 ? "A has no value" : "B has no value (unsupported)" })
    continue
  }
  const ratio = median(b) / median(a)
  const gated = !key.includes("not gated")
  const limit = limitOf(key)
  const over = gated && ratio > limit.max
  if (over) failures.push(`${key}: ${ratio.toFixed(3)} > ${limit.max} (${limit.why})`)
  rows.push({
    key,
    a: median(a),
    b: median(b),
    aRange: [Math.min(...a), Math.max(...a)],
    bRange: [Math.min(...b), Math.max(...b)],
    ratio,
    limit: gated ? limit : null,
    over
  })
}
const fmt = (x: number): string => (x < 0.1 ? x.toFixed(4) : x < 10 ? x.toFixed(3) : x.toFixed(1))
const lines = [
  `| pair | today (A), median [min-max] | new (B), median [min-max] | B / A | limit |`,
  `|---|---:|---:|---:|---:|`,
  ...rows.map((r) =>
    r.ratio === undefined
      ? `| ${r.key} | | | ${r.status} | |`
      : `| ${r.key} | ${fmt(r.a)} [${fmt(r.aRange[0])}-${fmt(r.aRange[1])}] | ${fmt(r.b)} [${fmt(r.bRange[0])}-${
        fmt(r.bRange[1])
      }] | ${r.ratio.toFixed(3)}${r.over ? " OVER" : ""} | ${
        r.limit === null ? "-" : `${r.limit.max} (${r.limit.why})`
      } |`
  )
]
const loads = runs.map((r) => `${r.side}${r.round} ${r.loadStart}->${r.loadEnd}`).join(", ")
const summary = { A, B, rounds, only, quick, startedLoads: loads, runs, rows, failures }
fs.writeFileSync(path.join(out, "ab.json"), `${JSON.stringify(summary, null, 1)}\n`)
fs.writeFileSync(path.join(out, "ab.md"), `${lines.join("\n")}\n\n1-minute load per run (start->end): ${loads}\n`)
console.log(lines.join("\n"))
console.log(`loads: ${loads}`)
console.log(
  `ab: ${failures.length === 0 ? "ok" : `${failures.length} over`}; wrote ${path.relative(ROOT, out) || out}/ab.md`
)
for (const failure of failures) console.error(`ab: OVER ${failure}`)
process.exit(failures.length > 0 && !argv.includes("--report-only") ? 1 : 0)
