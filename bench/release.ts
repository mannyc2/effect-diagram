/**
 * Step 15's gate, "every gate above in one run; nothing published": each gate the plan names, run by its own script
 * in one run, and one report, bench/runs/release-<time>.json with a short .md beside it: each gate with its verdict
 * and figures. It publishes, tags and pushes nothing.
 *
 *   bun bench/release.ts [--only <stage,...>] [--skip <stage,...>] [--dry-run] [--budgets <budgets.json>]
 *                        [--rounds <n>] [--quick] [--pinned <worktree>] [--chrome <path>] [--out <dir>]
 *
 * Stages, in order (the names --only and --skip take):
 *   ready      bun bench/ready.ts: every stage it runs (types, lint, tests, laws, gone, lines, bytes, pure, api,
 *              packed, and any a later lane adds), each with its verdict and last line
 *   plant      bun bench/plant.ts: each gate shown failing once on a planted violation
 *   yardstick  bun bench/measure.ts with probes/rewrite.ts: layout (time, allocMB, worst), typeDraw, firstDraw and
 *              firstBoard (bun and node), hot and parse, the motion frame; `types` (tsc's time) is unheld
 *   drag       bun bench/measure.ts with probes/drag-algebra.ts on a chain of 100 nodes (drag, heap) and 500 (drag)
 *   behind     bun bench/behind.ts on a line's end at 100 and 500 nodes: drag.behind
 *   character  apps/docs/scripts/frame.ts: what a frame of the docs character costs to compute, its median and 95th
 *              percentile over every frame of every tour: character.frame
 *   ab         bun bench/ab.ts: every pair in `ab`, against today's main in its pinned worktree
 *   audit      bun bench/audit/audit.ts over all 33 types' corpus at 390, 768 and 1440 px, in Chrome: the width and
 *              looks rows (skipped when Chrome is not found)
 *   hydration  bun bench/hydration.ts: the board's hydration state (server.test.ts holds it in ready's tests)
 *
 * How a row is judged (PLAN.md "Targets" and bench/budgets.json's note): a time budget is a quiet measurement, so a
 * run on the shared Mac passes at the row's `ratio` times it (2 where the row names none); a frame's limit (the worst
 * frame, the longest wait behind the pointer) and every kB, byte, count and ratio row pass at their figure. A row
 * whose kind is `target` is a goal no run has met yet: it is judged at its figure, and a miss is `open`, reported but
 * not failed. A row no script measures on the rewrite is `unheld`. The rest of budgets.json is held inside the stages'
 * own scripts: bytes (the package's entries and pages, and `docs.pages`, each docs page) and lines by ready's gates,
 * corpus by its laws, the looks row's lookAudit, class collisions and duplicate ids by its tests (Look.test.ts,
 * Svg.test.ts), and `ab` by ab.ts.
 *
 * --budgets judges against another budgets.json (a scratch copy with a planted violation, say). It moves only the rows
 * this script judges (yardstick, drag, behind, character, audit): ready's gates and ab.ts read bench/budgets.json,
 * and the hydration limit is server.test.ts's 400 B, which bench/hydration.ts carries.
 * --quick passes --quick to measure.ts and ab.ts, runs ab for one round and audits five inputs a type: a smoke run of
 * this script, not the gate. --rounds sets ab's rounds (5). Exits 1 when a stage fails.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { plain, ROOT } from "./lib/workspace.ts"

const STAGES = ["ready", "plant", "yardstick", "drag", "behind", "character", "ab", "audit", "hydration"] as const
type Stage = (typeof STAGES)[number]

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const home = (p: string): string => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()))
const list = (name: string): ReadonlyArray<string> | undefined => {
  const value = flag(name)
  if (value === undefined) return undefined
  const names = value.split(",").map((s) => s.trim()).filter(Boolean)
  for (const n of names) {
    if (!(STAGES as ReadonlyArray<string>).includes(n)) throw new Error(`${name}: no stage ${n} (${STAGES.join(", ")})`)
  }
  return names
}
const only = list("--only")
const skip = list("--skip") ?? []
const dryRun = argv.includes("--dry-run")
const quick = argv.includes("--quick")
const rounds = flag("--rounds") ?? (quick ? "1" : "5")
const localFile = path.join(ROOT, "bench/local.json")
const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, "utf8")) : {}
const pinned = home(flag("--pinned") ?? local.pinned ?? "~/Documents/effect-diagram-pinned-main")
const chrome = flag("--chrome") ?? local.chrome ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const budgetsFile = home(flag("--budgets") ?? path.join(ROOT, "bench/budgets.json"))
const B = JSON.parse(fs.readFileSync(budgetsFile, "utf8"))
const stamp = new Date().toISOString().replace(/[:.]/g, "-")
const outBase = home(flag("--out") ?? path.join(ROOT, "bench/runs"))
const dir = path.join(outBase, `release-${stamp}`)
const bun = process.execPath
const rel = (p: string): string => {
  const r = path.relative(ROOT, p)
  return r.startsWith("..") ? p : r || "."
}

// ---------------------------------------------------------------------------------------------------------------
// Rows and verdicts
// ---------------------------------------------------------------------------------------------------------------

type Verdict = "pass" | "fail" | "open" | "unheld" | "info"
interface Row {
  readonly name: string
  readonly figure?: number | undefined
  readonly unit: string
  /** The row's figure in budgets.json, the factor a run passes at, and their product. */
  readonly budget?: number | undefined
  readonly factor?: number | undefined
  readonly limit?: number | undefined
  /** True when the figure must reach the limit (a count of clean drawings), not stay under it. */
  readonly atLeast?: boolean | undefined
  readonly kind?: string | undefined
  readonly verdict: Verdict
  readonly note?: string | undefined
}
interface Judge {
  readonly factor?: number | undefined
  readonly kind?: string | undefined
  readonly atLeast?: boolean | undefined
  readonly note?: string | undefined
}
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x)
const judge = (name: string, figure: unknown, unit: string, budget: unknown, how: Judge = {}): Row => {
  const note = how.note
  if (!isNumber(budget)) return { name, figure: isNumber(figure) ? figure : undefined, unit, verdict: "info", note }
  const kind = how.kind ?? "measured"
  const factor = kind === "target" ? 1 : how.factor ?? 1
  const limit = budget * factor
  const base = { name, unit, budget, factor, limit, atLeast: how.atLeast, kind }
  if (!isNumber(figure)) return { ...base, verdict: "fail", note: note ?? "no figure: the measure did not run" }
  const ok = how.atLeast === true ? figure >= limit : figure <= limit
  return { ...base, figure, verdict: ok ? "pass" : kind === "target" ? "open" : "fail", note }
}
/** A time row: the row's ratio (2 where it names none) times its quiet figure; a target at its figure. */
const time = (name: string, figure: unknown, budget: unknown, kind: string | undefined, ratio = 2, note?: string) =>
  judge(name, figure, "ms", budget, { factor: ratio, kind: kindOf(kind), ...(note === undefined ? {} : { note }) })
const kindOf = (kind: string | undefined): string =>
  kind === undefined
    ? "measured"
    : kind.startsWith("target")
    ? "target"
    : kind.startsWith("estimated")
    ? "estimated"
    : "measured"
const unheld = (name: string, unit: string, budget: unknown, note: string): Row => ({
  name,
  unit,
  budget: isNumber(budget) ? budget : undefined,
  verdict: "unheld",
  note
})

// ---------------------------------------------------------------------------------------------------------------
// Running a gate's script
// ---------------------------------------------------------------------------------------------------------------

interface Ran {
  readonly cmd: string
  readonly code: number
  readonly seconds: number
  readonly text: string
}
/** A script run in this worktree, its output kept in <dir>/<log>.log and shown as it comes, each line indented. */
const spawn = async (log: string, cmd: ReadonlyArray<string>, env: Record<string, string> = {}): Promise<Ran> => {
  const shown = [...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...cmd.map((c) => (c === bun ? "bun" : c))]
    .map((part) => (part.startsWith(ROOT + "/") ? rel(part) : part)).join(" ")
  const file = fs.createWriteStream(path.join(dir, `${log}.log`), { flags: "a" })
  file.write(`$ ${shown}\n`)
  console.log(`  $ ${shown}`)
  const started = performance.now()
  const child = Bun.spawn([...cmd], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...env }
  })
  let text = ""
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    let pending = ""
    for await (const chunk of stream) {
      const s = decoder.decode(chunk, { stream: true })
      text += s
      file.write(s)
      pending += s
      const lines = pending.split("\n")
      pending = lines.pop() ?? ""
      for (const line of lines) console.log(`    | ${plain(line)}`)
    }
    if (pending !== "") console.log(`    | ${plain(pending)}`)
  }
  await Promise.all([pump(child.stdout), pump(child.stderr)])
  const code = await child.exited
  file.end()
  return { cmd: shown, code, seconds: (performance.now() - started) / 1000, text: plain(text) }
}
const readJson = (file: string): any => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined)

// ---------------------------------------------------------------------------------------------------------------
// The stages
// ---------------------------------------------------------------------------------------------------------------

interface Result {
  readonly rows: ReadonlyArray<Row>
  readonly runs: ReadonlyArray<Ran>
  /** A failure that is not a row's: a script that crashed, wrote nothing, or exited 1 on its own verdict. */
  readonly failed?: string | undefined
  readonly note?: string | undefined
  readonly artifacts?: ReadonlyArray<string> | undefined
}
interface Plan {
  readonly stage: Stage
  readonly commands: ReadonlyArray<string>
  /** Why the stage cannot run on this machine, if it cannot. */
  readonly missing?: string | undefined
  readonly run: () => Promise<Result>
}

const measureCmd = (probe: string, measures: string, out: string, config?: string): Array<string> => [
  bun,
  "bench/measure.ts",
  "--worktree",
  ROOT,
  "--probe",
  probe,
  ...(config === undefined ? [] : ["--config", config]),
  "--only",
  measures,
  "--out",
  out,
  ...(quick ? ["--quick"] : [])
]

/** `bun run ready`: one row per stage it ran, its seconds as the figure, its last line as the note. */
const ready = async (): Promise<Result> => {
  const ran = await spawn("ready", [bun, "bench/ready.ts"])
  const rows: Array<Row> = []
  const lines = ran.text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const head = /^(ok {2}|FAIL) (\S+)\s+([\d.]+) s$/.exec(lines[i]!)
    if (head === null) continue
    const parts: Array<string> = []
    for (let j = i + 1; j < lines.length && /^ {7}(ok {2}|FAIL)\s/.test(lines[j]!); j++) {
      parts.push(lines[j]!.replace(/^ {7}(ok {2}|FAIL)\s+[\d.]+ s {2}/, "$1 ").replace(/^ok {3}/, ""))
    }
    rows.push({
      name: head[2]!,
      figure: Number(head[3]),
      unit: "s",
      verdict: head[1] === "FAIL" ? "fail" : "pass",
      note: parts.join("; ").slice(0, 600)
    })
  }
  const summary = lines.find((l) => l.startsWith("ready: "))
  return {
    rows,
    runs: [ran],
    failed: ran.code !== 0 && rows.every((r) => r.verdict === "pass") ? `ready exited ${ran.code}` : undefined,
    note: summary
  }
}

/** `bun bench/plant.ts`: one row per plant. */
const plant = async (): Promise<Result> => {
  const ran = await spawn("plant", [bun, "bench/plant.ts"])
  const rows = ran.text.split("\n").flatMap((line): Array<Row> => {
    // The stage is a word (`bytes`) or two (`release.ts behind`, a gate outside ready).
    const m = /^ {2}(ok {2}|MISS) (.+?) -> (\S+(?: \S+)?) (fails|PASSES): (.*)$/.exec(line)
    return m === null
      ? []
      : [{
        name: m[2]!,
        unit: "",
        verdict: m[1] === "MISS" ? "fail" : "pass",
        note: `${m[3]} ${m[4]}: ${m[5]!.slice(0, 200)}`
      }]
  })
  const summary = ran.text.split("\n").find((l) => l.startsWith("plant: ") && l.includes(" of "))
  return {
    rows,
    runs: [ran],
    failed: ran.code !== 0 ? `plant exited ${ran.code}${summary === undefined ? "" : `: ${summary}`}` : undefined,
    note: summary
  }
}

/** The type families of budgets.json `typeDraw.families`, by today's type names (the yardstick's). */
const FAMILY: Record<string, string> = {
  flowchart: "graphs",
  swimlane: "graphs",
  state: "graphs",
  class: "graphs",
  er: "graphs",
  requirement: "graphs",
  usecase: "graphs",
  agentflow: "graphs",
  block: "grid",
  c4: "grid",
  architecture: "grid",
  sequence: "order",
  gantt: "order",
  gitGraph: "order",
  timeline: "order",
  journey: "order",
  eventmodeling: "order",
  kanban: "order",
  mindmap: "trees",
  treeView: "trees",
  ishikawa: "trees",
  treemap: "trees",
  pie: "charts",
  xychart: "charts",
  radar: "charts",
  quadrantChart: "charts",
  sankey: "charts",
  venn: "charts",
  wardley: "maps",
  cynefin: "maps",
  railroad: "strips",
  packet: "strips",
  info: "info"
}

/** The yardstick's rows that `ready` does not hold, each against its row in budgets.json. */
const yardstick = async (): Promise<Result> => {
  const out = path.join(dir, "yardstick.json")
  const ran = await spawn(
    "yardstick",
    measureCmd("bench/probes/rewrite.ts", "layout,typeDraw,firstDraw,firstBoard,hot,motion", out)
  )
  const run = readJson(out)
  if (run === undefined) return { rows: [], runs: [ran], failed: `measure.ts wrote nothing (exit ${ran.code})` }
  const M = run.measures
  const rows: Array<Row> = []
  // Layout: the layered engine on fresh graphs, at each gated size.
  for (const n of B.time.gated as Array<number>) {
    const row = (M.layout?.random ?? []).find((r: any) => r.nodes === n)
    rows.push(
      time(`layout at ${n} nodes, fresh graphs`, row?.freshMedianMs, B.time.quiet[String(n)], B.time.kind, B.time.ratio)
    )
  }
  // What one layout of a fresh graph allocates on node (`time.allocMB`, at its figure); only a full run reads it.
  for (const [n, mb] of Object.entries((B.time.allocMB ?? {}) as Record<string, number>)) {
    const row = (M.layout?.alloc ?? []).find((r: any) => String(r.nodes) === n)
    const name = `layout at ${n} nodes, MB one layout allocates (node)`
    rows.push(
      quick && !isNumber(row?.mb)
        ? unheld(name, "MB", mb, "--quick reads no allocation")
        : judge(name, row?.mb, "MB", mb, { kind: kindOf(B.time.kind) })
    )
  }
  // `worst`: every stress graph laid out under its figure, as a median of runs; --quick lays out none.
  const stress = (M.layout?.stress ?? []) as Array<{ name: string; nodes: number; edges: number; medianMs: number }>
  const slowest = [...stress].sort((a, b) => b.medianMs - a.medianMs)[0]
  rows.push(
    slowest === undefined
      ? unheld(
        "layout's worst case: the slowest stress graph",
        "ms",
        B.worst.ms,
        quick ? "--quick lays out no stress graph" : "the yardstick laid out no stress graph"
      )
      : time(
        `layout's worst case: the slowest stress graph (${slowest.name})`,
        slowest.medianMs,
        B.worst.ms,
        B.worst.kind,
        B.worst.ratio,
        stress.map((s) => `${s.name}, ${s.nodes} nodes and ${s.edges} edges: ${fmt(s.medianMs)} ms`).join("; ")
      )
  )
  // typeDraw: each type's median (calls 7 to 36), against its own quiet figure or its family's.
  for (const row of M.typeDraw?.rows ?? []) {
    const own = B.typeDraw.quiet[row.type]
    const quiet = own ?? B.typeDraw.families[FAMILY[row.type] ?? ""]
    rows.push(
      time(
        `typeDraw ${row.type}`,
        row.status === "ok" ? row.medianMs : undefined,
        quiet,
        own === undefined ? "estimated" : "measured",
        B.typeDraw.ratio,
        own === undefined ? `the ${FAMILY[row.type]} family's figure` : undefined
      )
    )
  }
  // firstDraw and firstBoard: a fresh process from source, net of the runtime's start.
  for (const what of ["firstDraw", "firstBoard"] as const) {
    for (const runtime of ["bun", "node"]) {
      const mode = (M[what]?.modes ?? []).find((m: any) => m.runtime === runtime && m.from === "source")
      rows.push(
        time(
          `${what}, ${runtime}`,
          mode?.status === "ok" ? mode.netMs : undefined,
          B[what].quiet[runtime],
          B[what].kind,
          B[what].ratio
        )
      )
    }
  }
  // hot: r5's paths over the corpus, per runtime its row names; parse is BUDGETS `parse`.
  const hotRow = (op: string, runtime: string) => {
    const row = (M.hot?.rows ?? []).find((r: any) => r.op === op)?.[runtime]
    return row?.status === "ok" ? row : undefined
  }
  for (const op of ["check", "draw", "paint", "textWraps", "boardFirstHtml"]) {
    const spec = B.hot[op]
    for (const runtime of Object.keys(spec.ms)) {
      const figure = hotRow(op, runtime)?.medianMs
      rows.push(
        quick && runtime === "node" && figure === undefined
          ? unheld(`hot ${op}, node`, "ms", spec.ms[runtime], "--quick runs no node hot rows")
          : time(`hot ${op}, ${runtime}`, figure, spec.ms[runtime], spec.kind)
      )
    }
    if (isNumber(spec.lessAllocationThanMB)) {
      // The yardstick's first node process of the op reads the bytes one pass allocates (runner.ts `allocated`).
      const bytes = hotRow(op, "node")?.alloc?.bytesPerOp
      const alloc = isNumber(bytes) ? bytes / 1e6 : undefined
      rows.push(
        isNumber(alloc)
          ? judge(`hot ${op}, MB one pass allocates (node)`, alloc, "MB", spec.lessAllocationThanMB, {
            kind: kindOf(spec.kind)
          })
          : unheld(
            `hot ${op}, MB one pass allocates (node)`,
            "MB",
            spec.lessAllocationThanMB,
            quick ? "--quick runs no node hot rows" : "the yardstick reports no allocation for it"
          )
      )
    }
  }
  rows.push(
    time(
      "parse: the corpus read by every reader, bun",
      hotRow("parse", "bun")?.medianMs,
      B.parse.corpusMs,
      B.parse.kind
    )
  )
  // The motion frame, per case.
  for (const c of M.motion?.rows ?? []) {
    rows.push(time(`motion at(t), ${c.case}`, c.atMs, B.motion.atMs, B.motion.kind))
    rows.push(time(`motion frame with Svg.write, ${c.case}`, c.withWriteMs, B.motion.withWriteMs, B.motion.kind))
    rows.push(time(`motion setup, ${c.case}`, c.setupMs, B.motion.setupMs, B.motion.kind))
  }
  if ((M.motion?.rows ?? []).length === 0) rows.push(time("motion frame", undefined, B.motion.atMs, B.motion.kind))
  // `types`: no script times tsc on the rewrite (the row's basis: "no spike timed tsc").
  rows.push(
    unheld(
      "types: what the 50-node Diagram.make adds to tsc's total time",
      "ms",
      B.types.ms,
      "no script measures it: measure.ts has no tsc measure"
    )
  )
  return {
    rows,
    runs: [ran],
    artifacts: [rel(out)],
    note: `${run.args?.quick ? "--quick" : "full"} run; load ${fmt(run.machine?.loadAverage?.[0] ?? os.loadavg()[0])}`
  }
}

/** Drag and heap on the drag algebra's probe: a chain of 100 nodes (drag, heap) and of 500 (drag). */
const drag = async (): Promise<Result> => {
  const rows: Array<Row> = []
  const runs: Array<Ran> = []
  const artifacts: Array<string> = []
  for (const nodes of [100, 500]) {
    const out = path.join(dir, `drag-${nodes}.json`)
    const measures = nodes === 100 ? "drag,heap" : "drag"
    runs.push(
      await spawn("drag", measureCmd("bench/probes/drag-algebra.ts", measures, out, "bench/configs/rewrite.json"), {
        DRAG_MODEL: "chain",
        DRAG_NODES: String(nodes)
      })
    )
    artifacts.push(rel(out))
    const M = readJson(out)?.measures
    const row = nodes === 100 ? B.drag : B.drag.at500
    const kinds = B.drag.kinds as Record<string, string>
    const kind = (key: string) => (nodes === 100 ? kinds[key] : kinds["at500"])
    for (const what of ["a node", "a line"]) {
      const r = (M?.drag?.rows ?? []).find((x: any) => String(x.input).startsWith(`move ${what}`))
      const at = `drag ${what}, ${nodes} nodes`
      rows.push(time(`${at}: start (first feedback)`, r?.startMs, row.start, kind("start")))
      rows.push(time(`${at}: start p95`, r?.p95?.startMs?.p95, row.startP95, kind("startP95")))
      rows.push(time(`${at}: a step`, r?.stepMs, row.step, kind("step")))
      rows.push(time(`${at}: a frame, p95`, r?.p95?.frameMs?.p95, row.frameP95, kind("frameP95")))
      rows.push(
        judge(`${at}: the worst frame`, r?.worstFrameMs, "ms", row.worstFrame, {
          kind: kindOf(kind("worstFrame")),
          note: "a frame's limit"
        })
      )
    }
    if (nodes === 100) {
      const heap = (key: string) => (M?.heap?.rows ?? []).find((x: any) => x.key === key)
      rows.push(
        judge("heap: a hundred drags, kB held (first pass)", heap("drags")?.moreKB, "kB", B.heap.kB.drags, {
          kind: kindOf(B.heap.kinds?.drags)
        })
      )
      for (const key of ["diagrams", "measures"]) {
        rows.push(
          unheld(
            `heap: ${key}, kB held (first pass)`,
            "kB",
            B.heap.kB[key],
            "no probe measures it on the rewrite: the drag probe runs drags only, and probes/rewrite.ts reports heap unsupported"
          )
        )
      }
      for (const key of ["diagrams", "measures", "drags"]) {
        rows.push(
          unheld(
            `heap: ${key}, kB held (steady, second pass)`,
            "kB",
            B.heap.steadyKB[key],
            "the yardstick has no second pass"
          )
        )
      }
    }
  }
  const failed = runs.find((r) => r.code !== 0)
  return { rows, runs, artifacts, failed: failed === undefined ? undefined : `${failed.cmd} exited ${failed.code}` }
}

/** What runs behind the pointer: bench/behind.ts on a line's end (a node of the chain has no moves). */
const behind = async (): Promise<Result> => {
  const rows: Array<Row> = []
  const runs: Array<Ran> = []
  const k = B.drag.kinds as Record<string, string>
  const b = B.drag.behind
  for (const nodes of [100, 500]) {
    const ran = await spawn("behind", [bun, "bench/behind.ts", String(nodes), "chain", "line"])
    runs.push(ran)
    const line = ran.text.split("\n").find((l) => l.startsWith("{"))
    const r = line === undefined ? undefined : JSON.parse(line)
    const at = `a line's end, ${nodes} nodes`
    if (nodes === 100) {
      rows.push(
        judge(`behind ${at}: the longest wait between frames`, r?.stretchMs?.max, "ms", b.stretchMs, {
          kind: kindOf(k["behind.stretchMs"]),
          note: "a frame's limit"
        })
      )
      rows.push(
        time(
          `behind ${at}: render work until the 8 nearest are drawn`,
          r?.readyMs?.near8,
          b.nearReadyMs,
          k["behind.nearReadyMs"],
          2,
          r === undefined
            ? undefined
            : `${r.readyRenders.near8} of ${r.readyRenders.all} renders; open by the user's ruling U-near8-open`
        )
      )
      rows.push(
        time(
          `behind ${at}: render work until every state is drawn`,
          r?.readyMs?.all,
          b.allReadyMs,
          k["behind.allReadyMs"]
        )
      )
      rows.push(
        judge(`behind ${at}: kB one drag holds`, r?.heldKB, "kB", b.heldKB, { kind: kindOf(k["behind.heldKB"]) })
      )
    } else {
      rows.push(
        judge(`behind ${at}: the longest wait between frames`, r?.stretchMs?.max, "ms", b.stretchMsAt500, {
          kind: kindOf(k["behind.stretchMsAt500"]),
          note: "a frame's limit"
        })
      )
      if (r !== undefined) {
        rows.push(
          judge(`behind ${at}: render work until the 8 nearest are drawn`, r.readyMs.near8, "ms", undefined, {
            note: `${r.readyRenders.near8} of ${r.readyRenders.all} renders; no row at 500 nodes`
          })
        )
        rows.push(judge(`behind ${at}: kB one drag holds`, r.heldKB, "kB", undefined, { note: "no row at 500 nodes" }))
      }
    }
  }
  const failed = runs.find((r) => r.code !== 0)
  return { rows, runs, failed: failed === undefined ? undefined : `${failed.cmd} exited ${failed.code}` }
}

/**
 * What a frame of the docs character costs to compute (R-CHAR-41): apps/docs/scripts/frame.ts times every frame of every
 * tour, each frame's least of three, and gives the median and the 95th percentile frame, each the least of 5 passes.
 */
const character = async (): Promise<Result> => {
  const ran = await spawn("character", [bun, "--conditions=@effect-diagram/source", "apps/docs/scripts/frame.ts"])
  const line = ran.text.split("\n").find((l) => l.startsWith("{"))
  const r = line === undefined ? undefined : JSON.parse(line)
  const f = B.character?.frame
  const note = r === undefined ? undefined : `over ${r.frames.toLocaleString("en-US")} frames of ${r.tours} tours`
  return {
    rows: [
      time("a frame, the median", r?.medianMs, f?.quietMs, f?.kind, f?.ratio, note),
      time("a frame, the 95th percentile", r?.p95Ms, f?.p95QuietMs, f?.kind, f?.ratio, note)
    ],
    runs: [ran],
    failed: ran.code === 0 ? undefined : `${ran.cmd} exited ${ran.code}`
  }
}

/** The interleaved A/B runs against today's main: every pair ab.ts compares, with its limit. */
const ab = async (): Promise<Result> => {
  const out = path.join(dir, "ab")
  const ran = await spawn("ab", [
    bun,
    "bench/ab.ts",
    "--a",
    pinned,
    "--rounds",
    rounds,
    "--out",
    out,
    ...(quick ? ["--quick"] : [])
  ])
  const summary = readJson(path.join(out, "ab.json"))
  if (summary === undefined) return { rows: [], runs: [ran], failed: `ab.ts wrote nothing (exit ${ran.code})` }
  const rows = (summary.rows as Array<any>).map((r): Row =>
    r.ratio === undefined
      ? { name: r.key, unit: "ratio", verdict: "info", note: r.status }
      : r.limit === null
      ? {
        name: r.key,
        figure: r.ratio,
        unit: "ratio",
        verdict: "info",
        note: `today ${fmt(r.a)}, new ${fmt(r.b)}; not gated`
      }
      : {
        name: r.key,
        figure: r.ratio,
        unit: "ratio",
        budget: r.limit.max,
        factor: 1,
        limit: r.limit.max,
        kind: r.limit.why,
        verdict: r.over ? "fail" : "pass",
        note: `today ${fmt(r.a)}, new ${fmt(r.b)} (medians of ${summary.rounds} rounds)`
      }
  )
  return {
    rows,
    runs: [ran],
    artifacts: [rel(path.join(out, "ab.md"))],
    note: `1-minute load per run: ${summary.startedLoads}`
  }
}

/** The codes that say a drawing gave something up at its width: a word lost with one of them is not silent. */
const SAYS_LOSS = new Set(["omitted", "overflow", "moved-label", "thinned-ticks", "form-changed", "lossy"])

// The words of a drawing's texts as audit.ts splits them (its `texts` and `words`), each text with its `data-mark`,
// so the width rows can leave out what the budgets row leaves out: a word broken after its hyphen ("mobile-" and
// "first"), a word that differs only in its outer punctuation ("7B:" against "7B"), and, where the drawing reports
// `thinned-ticks`, the labels of the axis ticks it thinned (a tick's mark ends in its index: `axis/top/3`, `axis.3`).
const unescapeXml = (s: string): string =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
const textsOf = (file: string): Array<{ readonly mark: string; readonly words: Array<string> }> => {
  if (!fs.existsSync(file)) return []
  return [...fs.readFileSync(file, "utf8").matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map(([, attrs, t]) => {
    const spans = [...t!.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map(([, x]) =>
      unescapeXml(x!.replace(/<[^>]+>/g, ""))
    )
    const parts = spans.length > 0 ? spans : [unescapeXml(t!.replace(/<[^>]+>/g, ""))]
    const words: Array<string> = []
    for (const w of parts.join(" ").split(/\s+/).filter(Boolean)) {
      const last = words.at(-1)
      if (last !== undefined && last.length > 1 && last.endsWith("-")) words[words.length - 1] = last + w
      else words.push(w)
    }
    return { mark: /\bdata-mark="([^"]*)"/.exec(attrs!)?.[1] ?? "", words }
  })
}
const bareWord = (w: string): string => w.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "")
const TICK_MARK = /^axis(?:[./][^./]+)*[./]\d+$/
/** The words a room's drawing loses against the plain one, with those three left out. */
const lostLeftOut = (out: string, name: string, room: number, thinned: boolean): Array<string> => {
  const plainTexts = textsOf(path.join(out, "draw/default", `${name}.svg`))
  const ticks = new Set(
    thinned ? plainTexts.filter((t) => TICK_MARK.test(t.mark)).flatMap((t) => t.words.map(bareWord)) : []
  )
  const tally = (ts: ReadonlyArray<{ readonly words: Array<string> }>): Map<string, number> => {
    const m = new Map<string, number>()
    for (const t of ts) for (const w of t.words.map(bareWord).filter(Boolean)) m.set(w, (m.get(w) ?? 0) + 1)
    return m
  }
  const base = tally(plainTexts)
  const got = tally(textsOf(path.join(out, `draw/room${room}`, `${name}.svg`)))
  const lost: Array<string> = []
  for (const [w, k] of base) for (let i = 0; i < k - (got.get(w) ?? 0); i++) if (!ticks.has(w)) lost.push(w)
  return lost
}

/** r11's render audit over every type's corpus at once, judged by the width and looks rows. */
const audit = async (): Promise<Result> => {
  const out = path.join(dir, "audit")
  const inputs = path.join(out, "corpus")
  fs.mkdirSync(inputs, { recursive: true })
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/fixtures/corpus.json"), "utf8")).files as Record<
    string,
    Array<string>
  >
  for (const [file, texts] of Object.entries(corpus)) {
    const type = file.replace(/-docs\.json$/, "")
    texts.slice(0, quick ? 5 : texts.length).forEach((text, i) =>
      fs.writeFileSync(path.join(inputs, `${type}-${String(i).padStart(3, "0")}.mmd`), text)
    )
  }
  const ran = await spawn("audit", [bun, "bench/audit/audit.ts", "--out", out, "--inputs", inputs, "--chrome", chrome])
  const result = readJson(path.join(out, "audit.json"))
  if (result === undefined) return { rows: [], runs: [ran], failed: `audit.ts wrote nothing (exit ${ran.code})` }
  const log = (readJson(path.join(out, "draw/log.json")) ?? []) as Array<any>
  // The probe logs each drawing's problems as "code: message".
  const codesOf = (problems: ReadonlyArray<unknown>): Set<string> =>
    new Set(
      problems.map((p) => (typeof p === "string" ? p.slice(0, Math.max(0, p.indexOf(":"))) : String((p as any)?.code)))
    )
  const problemsAt = (name: string, width: number): ReadonlyArray<unknown> =>
    log.find((e) => e.name === name && e.width === width)?.problems ?? []
  const D = result.diagrams as Record<string, any>
  const typeOf = (name: string) => name.replace(/-\d{3}$/, "")
  const rows: Array<Row> = []
  // The width row: no word lost without a problem, every drawing inside its room or saying `scrolls`, no text under
  // 12 px; and the clean counts at 390 px the row lists. A word broken after its hyphen or differing only in its outer
  // punctuation is not lost (the row's "counting hyphens" and "punctuation left out"; NOTES: flowchart #111, wardley
  // #18, xychart's "7B:"); a drawing with no text (gantt-006 has no task) has no text under any size.
  const silent: Array<string> = []
  const hyphened: Array<string> = []
  const unsaid: Array<string> = []
  const small: Array<string> = []
  const textless = new Set<string>()
  for (const [name, d] of Object.entries(D)) {
    for (const w of [390, 768, 1440]) {
      const at = d.widths[w]
      const codes = codesOf(problemsAt(name, w))
      if (at.lost > 0 && ![...codes].some((c) => SAYS_LOSS.has(c))) {
        const lost = lostLeftOut(out, name, w, false)
        if (lost.length > 0) silent.push(`${name} at ${w}: ${lost.slice(0, 4).join(" ")}`)
        else hyphened.push(`${name} at ${w} (${at.lostSample.slice(0, 4).join(" ")})`)
      }
      if (at.overflowPx > 0 && !codes.has("scrolls")) unsaid.push(`${name} at ${w}: ${fmt(at.overflowPx)} px`)
      if (at.natTextMin === null || at.natTextMin === undefined) textless.add(name)
      else if (at.natTextMin < B.width.textUnderPx) small.push(`${name} at ${w}: ${fmt(at.natTextMin)} px`)
    }
  }
  const sample = (
    xs: Array<string>
  ) => (xs.length === 0 ? undefined : `${xs.slice(0, 6).join("; ")}${xs.length > 6 ? `; ${xs.length - 6} more` : ""}`)
  const notes = (...xs: Array<string | undefined>) => xs.filter((x) => x !== undefined).join("; ") || undefined
  rows.push(
    judge(
      "width: words lost with no problem saying so (drawings x widths)",
      silent.length,
      "count",
      B.width.silentLosses,
      {
        note: notes(
          sample(silent),
          hyphened.length > 0 ? `not lost, broken after a hyphen or in punctuation: ${sample(hyphened)}` : undefined
        )
      }
    )
  )
  rows.push(
    judge("width: wider than the room with no `scrolls` (drawings x widths)", unsaid.length, "count", 0, {
      note: sample(unsaid)
    })
  )
  rows.push(
    judge(`width: text under ${B.width.textUnderPx} px at natural size (drawings x widths)`, small.length, "count", 0, {
      note: notes(sample(small), textless.size > 0 ? `no text to measure: ${[...textless].join(", ")}` : undefined)
    })
  )
  // The clean counts at 390 px. The row's figures were counted over the spikes' inputs ("6 of 16" gantt), which are not
  // the corpus's (11 gantt today), so a count is held at the row's share of the corpus's drawings; where the row says
  // what it leaves out ("16 of 16 with generated tick labels left out, each thinning reported"; "14 of 14 with
  // punctuation left out"), that form is the one held, for every drawing, and r11's own count is in the note.
  const ofTypes = (types: ReadonlyArray<string>) => Object.entries(D).filter(([n]) => types.includes(typeOf(n)))
  const cleanLeftOut = (name: string, d: any): boolean => {
    const at = d.widths[390]
    const fits = at.overflowPx === 0 && (at.natTextMin === null || at.natTextMin >= 11)
    return fits && lostLeftOut(out, name, 390, codesOf(problemsAt(name, 390)).has("thinned-ticks")).length === 0
  }
  const listed: Array<readonly [string, ReadonlyArray<string>]> = [
    ["flowchart", ["flowchart"]],
    ["sequence", ["sequence"]],
    ["gantt", ["gantt"]],
    ["pie and xychart", ["pie", "xychart"]]
  ]
  for (const [key, types] of listed) {
    const text = String(B.width.clean390AtLeast[key] ?? "")
    const strict = /^(\d+) of (\d+)/.exec(text)
    const leftOut = /(\d+) of (\d+) with ([^;(]+?) left out/.exec(text)
    const drawings = ofTypes(types)
    const r11 = drawings.filter(([, d]) => d.widths[390].clean).length
    if (leftOut !== null) {
      const missed = drawings.filter(([n, d]) => !cleanLeftOut(n, d)).map(([n]) => n)
      rows.push(
        judge(
          `width: ${key} clean at 390 px with ${leftOut[3]!.trim()} left out, of ${drawings.length}`,
          drawings.length - missed.length,
          "count",
          quick ? undefined : drawings.length,
          {
            atLeast: true,
            note: notes(
              missed.length > 0 ? `not clean: ${missed.join(", ")}` : undefined,
              `r11's rule ${r11} of ${drawings.length}`,
              `the row: ${text}`
            )
          }
        )
      )
    } else {
      const least = Number(strict?.[1])
      const of = Number(strict?.[2])
      const share = of === drawings.length ? least : Math.round((least / of) * drawings.length * 100) / 100
      rows.push(
        judge(
          `width: ${key} clean at 390 px (r11's rule), of ${drawings.length}`,
          r11,
          "count",
          quick ? undefined : share,
          {
            atLeast: true,
            note: notes(
              of === drawings.length ? undefined : `held at the row's share, ${least} of ${of}`,
              `the row: ${text}`
            )
          }
        )
      )
    }
  }
  const byType = new Map<string, { n: number; clean: [number, number, number] }>()
  for (const [name, d] of Object.entries(D)) {
    const t = byType.get(typeOf(name)) ?? { n: 0, clean: [0, 0, 0] }
    t.n++
    ;[390, 768, 1440].forEach((w, i) => (t.clean[i] = (t.clean[i] ?? 0) + (d.widths[w]?.clean ? 1 : 0)))
    byType.set(typeOf(name), t)
  }
  rows.push({
    name: "width: clean at 390 / 768 / 1440 px by type (r11's rule)",
    unit: "",
    verdict: "info",
    note: [...byType].map(([t, c]) => `${t} ${c.clean.join("/")} of ${c.n}`).join(", ")
  })
  // The looks row: texts at 4.5:1 and lines at 3:1 in every scheme, at 1440 px. Gridlines are exempt (their paint's
  // class names the grid token), and so are casings, strokes in the canvas colour that draw the ground under a line
  // (xychart's line over bars): like a gridline, a casing identifies nothing. A pair the drawing reports as
  // `low-contrast` (an author's own colours, say) is not silent: it is listed in the note, not counted. Texts are
  // measured rows; lines are a target by the row's own kind ("a target for lines"), so a line miss is open. The
  // harness judges a line against the paint under its middle and a boundary against the colour it separates (PLAN.md,
  // s4-plan-7): a shape's own stroke against the page, a boundary drawn on its own (a slice's rim, a curve's outline
  // over its area) against what lies under its shape there.
  const raw = readJson(path.join(out, "metrics-raw.json"))
  const runOf: Record<string, string> = {
    light: "light_geist",
    dark: "dark_geist",
    mismatch: "mismatch_geist",
    darkExplicit: "dark_explicit",
    darkAuto: "dark_auto",
    mismatchAuto: "mismatch_auto"
  }
  const reports = (name: string, code: string): boolean =>
    codesOf(log.find((e) => e.name === name && e.variant === "default")?.problems ?? []).has(code)
  for (const [scheme, run] of Object.entries(runOf)) {
    const texts = { n: 0, said: [] as Array<string>, silent: [] as Array<string> }
    const lines = { n: 0, grid: 0, casings: 0, said: [] as Array<string>, silent: [] as Array<string> }
    for (const [name, runs] of Object.entries((raw?.diagrams ?? {}) as Record<string, any>)) {
      const m = (runs[run]?.measures ?? []).find((x: any) => x.key === "d1440n")
      if (m === undefined) continue
      const said = reports(name, "low-contrast")
      texts.n += m.contrast.text.n
      for (const t of m.contrast.text.under4_5Items ?? []) {
        ;(said ? texts.said : texts.silent).push(`${name} ${t.id} ${t.w}:1`)
      }
      lines.n += m.contrast.lines.n
      for (const l of m.contrast.lines.under3Items ?? []) {
        if (/grid/.test(String(l.cls))) lines.grid++
        else if (String(l.cls) === "ed-s-canvas") lines.casings++
        else (said ? lines.said : lines.silent).push(`${name} ${l.cls} ${l.w}:1`)
      }
    }
    if (texts.n === 0 && lines.n === 0) continue
    rows.push(
      judge(
        `looks ${scheme}: texts under 4.5:1 the drawing does not report`,
        texts.silent.length,
        "count",
        B.looks["labelsUnder4.5"],
        {
          note: [
            `of ${texts.n} texts`,
            ...(texts.said.length > 0 ? [`${texts.said.length} more reported as low-contrast`] : []),
            ...(texts.silent.length > 0 ? [sample(texts.silent)] : [])
          ].join("; ")
        }
      )
    )
    rows.push(
      judge(
        `looks ${scheme}: lines under 3:1 the drawing does not report, gridlines exempt`,
        lines.silent.length,
        "count",
        B.looks.identifyingLinesUnder3,
        {
          kind: "target",
          note: [
            `of ${lines.n} lines, ${lines.grid} gridlines and ${lines.casings} casings exempt`,
            ...(lines.said.length > 0 ? [`${lines.said.length} more reported as low-contrast`] : []),
            ...(lines.silent.length > 0 ? [sample(lines.silent)] : [])
          ].join("; ")
        }
      )
    )
  }
  rows.push(
    judge("audit: drawings Chrome could not measure", result.errors?.length ?? 0, "count", 0, {
      note: sample(result.errors ?? [])
    })
  )
  return {
    rows,
    runs: [ran],
    artifacts: [rel(path.join(out, "audit.json"))],
    note: `${Object.keys(D).length} drawings of ${byType.size} types; Chrome ${chrome}`
  }
}

/** The board's hydration state, which server.test.ts holds under 400 B. */
const hydration = async (): Promise<Result> => {
  const ran = await spawn("hydration", [bun, "bench/hydration.ts"])
  const line = ran.text.split("\n").find((l) => l.startsWith("{"))
  const r = line === undefined ? undefined : JSON.parse(line)
  const rows = (r?.rows ?? []).map((c: any) =>
    judge(`hydration state, ${c.name}`, c.stateBytes, "B", r.limitBytes, {
      note: `${c.htmlChars.toLocaleString("en-US")} characters of HTML`
    })
  )
  return {
    rows,
    runs: [ran],
    failed: r === undefined ? `hydration.ts printed nothing (exit ${ran.code})` : undefined,
    note: "the gate itself is packages/effect-diagram/test/ui/server.test.ts, in ready's tests"
  }
}

const PLANS: ReadonlyArray<Plan> = [
  { stage: "ready", commands: ["bun bench/ready.ts"], run: ready },
  { stage: "plant", commands: ["bun bench/plant.ts"], run: plant },
  {
    stage: "yardstick",
    commands: [
      `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --only layout,typeDraw,firstDraw,firstBoard,hot,motion --out <run>/yardstick.json${
        quick ? " --quick" : ""
      }`
    ],
    run: yardstick
  },
  {
    stage: "drag",
    commands: [100, 500].map((n) =>
      `DRAG_MODEL=chain DRAG_NODES=${n} bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts --config bench/configs/rewrite.json --only ${
        n === 100 ? "drag,heap" : "drag"
      } --out <run>/drag-${n}.json${quick ? " --quick" : ""}`
    ),
    run: drag
  },
  {
    stage: "behind",
    commands: ["bun bench/behind.ts 100 chain line", "bun bench/behind.ts 500 chain line"],
    run: behind
  },
  {
    stage: "character",
    commands: ["bun --conditions=@effect-diagram/source apps/docs/scripts/frame.ts"],
    run: character
  },
  {
    stage: "ab",
    commands: [`bun bench/ab.ts --a ${pinned} --rounds ${rounds} --out <run>/ab${quick ? " --quick" : ""}`],
    missing: fs.existsSync(path.join(pinned, "package.json"))
      ? undefined
      : `no pinned worktree of today's main at ${pinned} (--pinned, or bench/local.json)`,
    run: ab
  },
  {
    stage: "audit",
    commands: [`bun bench/audit/audit.ts --out <run>/audit --inputs <run>/audit/corpus --chrome "${chrome}"`],
    missing: fs.existsSync(chrome) ? undefined : `no Chrome at ${chrome} (--chrome, or bench/local.json)`,
    run: audit
  },
  { stage: "hydration", commands: ["bun bench/hydration.ts"], run: hydration }
]

// ---------------------------------------------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------------------------------------------

const fmt = (x: unknown): string =>
  !isNumber(x)
    ? "-"
    : Math.abs(x) >= 100
    ? x.toFixed(0)
    : Math.abs(x) >= 10
    ? x.toFixed(1)
    : Math.abs(x) >= 0.1
    ? x.toFixed(3)
    : x.toFixed(4)
const chosen = PLANS.map((p) => ({
  ...p,
  why: only !== undefined && !only.includes(p.stage)
    ? "not in --only"
    : skip.includes(p.stage)
    ? "in --skip"
    : p.missing
}))

if (dryRun) {
  console.log(
    `release (dry run): ${chosen.filter((p) => p.why === undefined).length} of ${PLANS.length} stages, judged against ${
      rel(budgetsFile)
    }; each would write under ${rel(dir)}`
  )
  for (const p of chosen) {
    console.log(`${p.why === undefined ? "run " : "skip"} ${p.stage}${p.why === undefined ? "" : ` (${p.why})`}`)
    for (const c of p.commands) console.log(`       ${c}`)
  }
  process.exit(0)
}

fs.mkdirSync(dir, { recursive: true })
const git = (args: ReadonlyArray<string>): string =>
  Bun.spawnSync(["git", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim()
const header = {
  commit: git(["rev-parse", "HEAD"]),
  branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
  changed: git(["status", "--porcelain"]).split("\n").filter(Boolean).length,
  budgets: rel(budgetsFile),
  quick,
  startedAt: new Date().toISOString(),
  load: { start: os.loadavg().map((x) => +x.toFixed(2)) },
  power: Bun.spawnSync(["pmset", "-g", "batt"], { stdout: "pipe", stderr: "pipe" }).stdout.toString().split("\n")[0]
    ?.replace(/^Now drawing from /, "").replace(/'/g, "") ?? ""
}
console.log(
  `release: ${header.branch} at ${header.commit.slice(0, 8)}${
    header.changed > 0 ? ` with ${header.changed} changed files` : ""
  }, judged against ${header.budgets}; writing ${rel(dir)}`
)

interface Done {
  readonly stage: Stage
  readonly verdict: "pass" | "fail" | "skip"
  readonly seconds: number
  readonly why?: string | undefined
  readonly result?: Result | undefined
}
const done: Array<Done> = []
const started = performance.now()
for (const p of chosen) {
  if (p.why !== undefined) {
    done.push({ stage: p.stage, verdict: "skip", seconds: 0, why: p.why })
    console.log(`skip ${p.stage}: ${p.why}`)
    continue
  }
  console.log(`\n== ${p.stage} (${new Date().toTimeString().slice(0, 8)})`)
  const t0 = performance.now()
  let result: Result
  try {
    result = await p.run()
  } catch (error) {
    result = {
      rows: [],
      runs: [],
      failed: `the stage threw: ${error instanceof Error ? error.stack ?? error.message : String(error)}`
    }
  }
  const seconds = (performance.now() - t0) / 1000
  const verdict = result.failed !== undefined || result.rows.some((r) => r.verdict === "fail") ? "fail" : "pass"
  done.push({ stage: p.stage, verdict, seconds, result })
  const tally = tallyOf(result.rows)
  console.log(
    `${verdict === "pass" ? "ok  " : "FAIL"} ${p.stage} in ${seconds.toFixed(1)} s: ${tally}${
      result.failed === undefined ? "" : `; ${result.failed.split("\n")[0]}`
    }`
  )
  for (const r of result.rows.filter((x) => x.verdict === "fail" || x.verdict === "open")) {
    console.log(`       ${line(r)}`)
  }
}
const seconds = (performance.now() - started) / 1000

function tallyOf(rows: ReadonlyArray<Row>): string {
  const n = (v: Verdict) => rows.filter((r) => r.verdict === v).length
  return [
    `${n("pass")} pass`,
    ...(n("fail") > 0 ? [`${n("fail")} fail`] : []),
    ...(n("open") > 0 ? [`${n("open")} open`] : []),
    ...(n("unheld") > 0 ? [`${n("unheld")} unheld`] : []),
    ...(n("info") > 0 ? [`${n("info")} info`] : [])
  ].join(", ")
}
function line(r: Row): string {
  const limit = r.limit === undefined
    ? ""
    : ` ${r.atLeast ? ">=" : "<="} ${fmt(r.limit)}${
      r.factor !== undefined && r.factor !== 1 ? ` (${r.factor} x ${fmt(r.budget)})` : ""
    }`
  const kind = r.kind !== undefined && r.kind !== "measured" ? `, ${r.kind}` : ""
  return `${r.verdict.toUpperCase().padEnd(6)} ${r.name}: ${fmt(r.figure)}${
    r.unit === "" || r.figure === undefined ? "" : ` ${r.unit}`
  }${limit}${kind}${r.note === undefined ? "" : ` (${r.note})`}`
}

const failedStages = done.filter((d) => d.verdict === "fail")
const skipped = done.filter((d) => d.verdict === "skip")
const allRows = done.flatMap((d) => (d.result?.rows ?? []).map((r) => ({ stage: d.stage, ...r })))
const verdict = failedStages.length > 0 ? "fail" : skipped.length > 0 ? "partial" : "pass"
const report = {
  ...header,
  finishedAt: new Date().toISOString(),
  seconds: +seconds.toFixed(1),
  load: { ...header.load, end: os.loadavg().map((x) => +x.toFixed(2)) },
  verdict,
  rule:
    "a time row passes at its row's ratio (2 where it names none) times its quiet figure; a frame's limit and kB, byte, count and ratio rows at their figure; a `target` row at its figure, a miss `open`",
  stages: done.map((d) => ({
    stage: d.stage,
    verdict: d.verdict,
    seconds: +d.seconds.toFixed(1),
    ...(d.why === undefined ? {} : { why: d.why }),
    ...(d.result === undefined
      ? {}
      : {
        commands: d.result.runs.map((r) => ({ cmd: r.cmd, exit: r.code, seconds: +r.seconds.toFixed(1) })),
        ...(d.result.failed === undefined ? {} : { failed: d.result.failed }),
        ...(d.result.note === undefined ? {} : { note: d.result.note }),
        ...(d.result.artifacts === undefined ? {} : { artifacts: d.result.artifacts }),
        rows: d.result.rows
      })
  }))
}
const jsonFile = path.join(outBase, `release-${stamp}.json`)
const mdFile = path.join(outBase, `release-${stamp}.md`)
fs.writeFileSync(jsonFile, `${JSON.stringify(report, null, 1)}\n`)
const md = [
  `# Release gate: ${verdict === "pass" ? "pass" : verdict === "partial" ? "pass, partial" : "FAIL"}`,
  "",
  `\`bun bench/release.ts${argv.length > 0 ? ` ${argv.join(" ")}` : ""}\` on ${header.branch} at ${
    header.commit.slice(0, 8)
  }${header.changed > 0 ? ` (${header.changed} files changed)` : ""}, ${
    header.startedAt.slice(0, 16).replace("T", " ")
  } UTC, ${fmt(seconds / 60)} minutes; 1-minute load ${header.load.start[0]} to ${
    report.load.end[0]
  }; ${header.power}. Budgets: ${header.budgets}. Rule: ${report.rule}.`,
  "",
  "| stage | verdict | seconds | rows |",
  "|---|---|---:|---|",
  ...done.map((d) =>
    `| ${d.stage} | ${d.verdict}${d.why === undefined ? "" : ` (${d.why})`} | ${d.seconds.toFixed(0)} | ${
      d.result === undefined
        ? ""
        : `${tallyOf(d.result.rows)}${
          d.result.failed === undefined ? "" : `; ${d.result.failed.split("\n")[0]!.slice(0, 160)}`
        }`
    } |`
  ),
  "",
  ...(["fail", "open", "unheld"] as const).flatMap((v) => {
    const rows = allRows.filter((r) => r.verdict === v)
    return rows.length === 0
      ? []
      : [
        `## ${v === "fail" ? "Failed" : v === "open" ? "Open targets" : "Unheld rows"} (${rows.length})`,
        "",
        ...rows.map((r) => `- ${r.stage}: ${line(r).replace(/^\S+\s+/, "")}`),
        ""
      ]
  }),
  `Every row, with the commands and their exits: ${path.basename(jsonFile)}; each stage's output and files: ${
    rel(dir)
  }/.`,
  ""
].join("\n")
fs.writeFileSync(mdFile, md)
console.log(
  `\nrelease: ${
    verdict === "fail"
      ? `FAIL (${failedStages.map((d) => d.stage).join(", ")})`
      : verdict === "partial"
      ? `ok, partial (skipped ${skipped.map((d) => d.stage).join(", ")})`
      : "ok"
  } in ${fmt(seconds / 60)} min; ${tallyOf(allRows)}`
)
console.log(`release: wrote ${rel(jsonFile)} and ${rel(mdFile)}`)
for (const r of allRows.filter((x) => x.verdict === "fail")) {
  console.error(`release: FAIL ${r.stage} ${line(r).replace(/^\S+\s+/, "")}`)
}
process.exit(failedStages.length > 0 ? 1 : 0)
