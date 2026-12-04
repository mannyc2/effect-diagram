/**
 * The performance examples' own facts (lane ex-features-2), read from this repository into examples/data, each file
 * with the commit it read (catalog §D: own data is written by a script, never by hand). Run it from anywhere:
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/timings.ts
 *
 * It measures drag times with bench/measure.ts, so those figures are this machine's, which the file records with
 * its load.
 */
import { execSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const repo = join(import.meta.dirname, "../../..")
const out = join(import.meta.dirname, "../examples/data")
const sh = (cmd: string, env: Readonly<Record<string, string>> = {}): string =>
  execSync(cmd, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, ...env } }).trim()
const at = sh("git rev-parse --short=8 HEAD")
const write = (file: string, value: object): void => {
  writeFileSync(join(out, file), `${JSON.stringify({ at, ...value }, null, 2)}\n`)
  console.log(`examples/data/${file}`)
}
const budgets = JSON.parse(sh("git show HEAD:bench/budgets.json")) as {
  readonly time: {
    readonly ratio: number
    readonly gated: ReadonlyArray<number>
    readonly quiet: Readonly<Record<string, number>>
    readonly runs: Readonly<Record<string, number>>
  }
  readonly drag: DragBudget & { readonly at500: DragBudget }
}
interface DragBudget {
  readonly start: number
  readonly startP95: number
  readonly step: number
  readonly frameP95: number
  readonly worstFrame: number
}

// The time gate's graphs (bench/fixtures/graphs.json, which bench/measure.ts lays out for bench/budgets.json `time`)
// at the sizes it gates, with each size's runs, quiet figure and the ratio a median may reach.
{
  const fixture = JSON.parse(readFileSync(join(repo, "bench/fixtures/graphs.json"), "utf8")) as {
    readonly source: { readonly sha: string; readonly file: string; readonly what: string }
    readonly random: ReadonlyArray<{ readonly nodes: number; readonly diagram: unknown }>
  }
  const manifest = JSON.parse(readFileSync(join(repo, "bench/fixtures/manifest.json"), "utf8")) as {
    readonly files: Readonly<Record<string, { readonly sha256: string }>>
  }
  write("layout-budgets.json", {
    command: "bench/fixtures/graphs.json (random) and bench/budgets.json time, at the sizes the time gate gates",
    fixture: {
      file: "bench/fixtures/graphs.json",
      sha256: manifest.files["graphs.json"]?.sha256,
      from: `${fixture.source.file} at ${fixture.source.sha.slice(0, 8)}: ${fixture.source.what}`
    },
    ratio: budgets.time.ratio,
    rows: budgets.time.gated.map((nodes) => {
      const graph = fixture.random.find((g) => g.nodes === nodes)
      const quietMs = budgets.time.quiet[String(nodes)]
      const runs = budgets.time.runs[String(nodes)]
      if (graph === undefined || quietMs === undefined || runs === undefined) throw new Error(`no row for ${nodes}`)
      return { nodes, runs, quietMs, graph: graph.diagram }
    })
  })
}

// Drag times: bench/measure.ts's drag measure (the drag algebra's engine, bench/probes/drag-algebra.ts) on a chain
// of 100 and of 500 nodes, a node and a line's end each, against bench/budgets.json `drag`, judged as
// bench/release.ts judges them: a time row's limit is twice its quiet figure, the worst frame's is its figure.
{
  const dir = mkdtempSync(join(tmpdir(), "timings-drag-"))
  try {
    const command = (file: string) =>
      `bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts --config bench/configs/rewrite.json --only drag --out ${file}`
    interface Row {
      readonly input: string
      readonly candidates: number
      readonly startMs: number
      readonly stepMs: number
      readonly worstFrameMs: number
      readonly p95: {
        readonly startMs: { readonly p95: number }
        readonly frameMs: { readonly p95: number }
      }
    }
    interface Run {
      readonly machine: {
        readonly cpu: string
        readonly os: string
        readonly bun: string
        readonly loadAverageStart: ReadonlyArray<number>
      }
      readonly measures: { readonly drag: { readonly rows: ReadonlyArray<Row> } }
    }
    const runs = [100, 500].map((nodes) => {
      const file = join(dir, `drag-${nodes}.json`)
      sh(command(file), { DRAG_MODEL: "chain", DRAG_NODES: String(nodes) })
      return { nodes, run: JSON.parse(readFileSync(file, "utf8")) as Run }
    })
    const ms = (x: number) => Math.round(x * 10000) / 10000
    const machine = runs[0]!.run.machine
    write("drag-times.json", {
      command:
        "DRAG_MODEL=chain DRAG_NODES=<100 or 500> bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts --config bench/configs/rewrite.json --only drag",
      machine: {
        cpu: machine.cpu,
        os: machine.os,
        bun: machine.bun,
        load: runs.map((r) => r.run.machine.loadAverageStart[0])
      },
      rule:
        "bench/release.ts: start, start p95, a step and a frame's p95 may reach twice their bench/budgets.json drag figure; the worst frame its figure",
      sizes: runs.map(({ nodes, run }) => {
        const budget = nodes === 100 ? budgets.drag : budgets.drag.at500
        return {
          nodes,
          limits: {
            start: budget.start * 2,
            startP95: budget.startP95 * 2,
            step: budget.step * 2,
            frameP95: budget.frameP95 * 2,
            worstFrame: budget.worstFrame
          },
          parts: run.measures.drag.rows.map((r) => ({
            part: r.input.startsWith("move a node") ? "a node" : "a line",
            states: r.candidates,
            start: ms(r.startMs),
            startP95: ms(r.p95.startMs.p95),
            step: ms(r.stepMs),
            frameP95: ms(r.p95.frameMs.p95),
            worstFrame: ms(r.worstFrameMs)
          }))
        }
      })
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
