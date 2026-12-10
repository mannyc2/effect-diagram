/**
 * The yardstick stage: bench/measure.ts with probes/rewrite.ts, each of the figures `ready` does not hold judged
 * against its row in budgets.json; and the measure.ts command the drag stage runs too.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as os from "node:os"
import { ROOT, typeFamilies } from "../lib/workspace.ts"
import type { Options } from "./options.ts"
import { fmt, isNumber, judge, kindOf, type Row, time, unheld } from "./rows.ts"
import { first, readJson, type Result, spawn } from "./script.ts"

/** measure.ts on this worktree: a probe's measures, written to `out`, with --quick when the run has it. */
export const measureCmd = (
  options: Options,
  probe: string,
  measures: string,
  out: string,
  config?: string
): Array.NonEmptyArray<string> => [
  options.bun,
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
  ...(options.quick ? ["--quick"] : [])
]

/** Each type's family (bench/lib/workspace.ts), whose budgets.json `typeDraw.families` figure it is held to. */
const FAMILY = typeFamilies()

/** Layout: the layered engine on fresh graphs, at each gated size. */
const layoutRows = (B: any, M: any): Array<Row> =>
  Array.map(B.time.gated as ReadonlyArray<number>, (n) =>
    time(
      `layout at ${n} nodes, fresh graphs`,
      first(M.layout?.random, (r) => r.nodes === n)?.freshMedianMs,
      B.time.quiet[`${n}`],
      B.time.kind,
      B.time.ratio
    ))

/** What one layout of a fresh graph allocates on node (`time.allocMB`, at its figure); only a full run reads it. */
const allocRows = (B: any, quick: boolean, M: any): Array<Row> =>
  Array.map(Record.toEntries((B.time.allocMB ?? {}) as Record.ReadonlyRecord<string, number>), ([n, mb]) => {
    const figure = first(M.layout?.alloc, (r) => `${r.nodes}` === n)?.mb
    const name = `layout at ${n} nodes, MB one layout allocates (node)`
    return quick && !isNumber(figure)
      ? unheld(name, "MB", mb, "--quick reads no allocation")
      : judge(name, figure, "MB", mb, { kind: kindOf(B.time.kind) })
  })

interface Stress {
  readonly name: string
  readonly nodes: number
  readonly edges: number
  readonly medianMs: number
}

/** `worst`: every stress graph laid out under its figure, as a median of runs; --quick lays out none. */
const worstRow = (B: any, quick: boolean, M: any): Row => {
  const stress = (M.layout?.stress ?? []) as ReadonlyArray<Stress>
  return Option.match(Array.head(Array.sortWith(stress, (s) => s.medianMs, Order.flip(Order.Number))), {
    onNone: () =>
      unheld(
        "layout's worst case: the slowest stress graph",
        "ms",
        B.worst.ms,
        quick ? "--quick lays out no stress graph" : "the yardstick laid out no stress graph"
      ),
    onSome: (slowest) =>
      time(
        `layout's worst case: the slowest stress graph (${slowest.name})`,
        slowest.medianMs,
        B.worst.ms,
        B.worst.kind,
        B.worst.ratio,
        Array.join(
          Array.map(stress, (s) => `${s.name}, ${s.nodes} nodes and ${s.edges} edges: ${fmt(s.medianMs)} ms`),
          "; "
        )
      )
  })
}

/** typeDraw: each type's median (calls 7 to 36), against its own quiet figure or its family's. */
const typeDrawRows = (B: any, M: any): Array<Row> =>
  Array.map((M.typeDraw?.rows ?? []) as ReadonlyArray<any>, (row) => {
    const own = B.typeDraw.quiet[row.type]
    return time(
      `typeDraw ${row.type}`,
      row.status === "ok" ? row.medianMs : undefined,
      own ?? B.typeDraw.families[FAMILY[row.type] ?? ""],
      own === undefined ? "estimated" : "measured",
      B.typeDraw.ratio,
      own === undefined ? `the ${FAMILY[row.type]} family's figure` : undefined
    )
  })

/** firstDraw and firstBoard: a fresh process from source, net of the runtime's start. */
const firstRows = (B: any, M: any): Array<Row> =>
  Array.flatMap(["firstDraw", "firstBoard"] as const, (what) =>
    Array.map(["bun", "node"], (runtime) => {
      const mode = first(M[what]?.modes, (m) => m.runtime === runtime && m.from === "source")
      return time(
        `${what}, ${runtime}`,
        mode?.status === "ok" ? mode.netMs : undefined,
        B[what].quiet[runtime],
        B[what].kind,
        B[what].ratio
      )
    }))

/** A hot op's row for a runtime, when it ran. */
const hotOf = (M: any, op: string, runtime: string): any => {
  const row = first(M.hot?.rows, (r) => r.op === op)?.[runtime]
  return row?.status === "ok" ? row : undefined
}

/** What one pass of a hot op allocates: the yardstick's first node process of the op reads it (runner.ts `allocated`). */
const hotAllocRow = (quick: boolean, M: any, op: string, spec: any): Row => {
  const bytes = hotOf(M, op, "node")?.alloc?.bytesPerOp
  const alloc = isNumber(bytes) ? bytes / 1e6 : undefined
  const name = `hot ${op}, MB one pass allocates (node)`
  return isNumber(alloc)
    ? judge(name, alloc, "MB", spec.lessAllocationThanMB, { kind: kindOf(spec.kind) })
    : unheld(
      name,
      "MB",
      spec.lessAllocationThanMB,
      quick ? "--quick runs no node hot rows" : "the yardstick reports no allocation for it"
    )
}

/** hot: r5's paths over the corpus, per runtime its row names, and what a pass allocates where the row holds it. */
const hotRows = (B: any, quick: boolean, M: any): Array<Row> =>
  Array.flatMap(["check", "draw", "paint", "textWraps", "boardFirstHtml"], (op) => {
    const spec = B.hot[op]
    const times = Array.map(Record.keys(spec.ms as Record.ReadonlyRecord<string, unknown>), (runtime) => {
      const figure = hotOf(M, op, runtime)?.medianMs
      return quick && runtime === "node" && figure === undefined
        ? unheld(`hot ${op}, node`, "ms", spec.ms[runtime], "--quick runs no node hot rows")
        : time(`hot ${op}, ${runtime}`, figure, spec.ms[runtime], spec.kind)
    })
    return isNumber(spec.lessAllocationThanMB) ? [...times, hotAllocRow(quick, M, op, spec)] : times
  })

/** The motion frame, per case. */
const motionRows = (B: any, M: any): Array<Row> => {
  const cases = (M.motion?.rows ?? []) as ReadonlyArray<any>
  if (cases.length === 0) return [time("motion frame", undefined, B.motion.atMs, B.motion.kind)]
  return Array.flatMap(cases, (c) => [
    time(`motion at(t), ${c.case}`, c.atMs, B.motion.atMs, B.motion.kind),
    time(`motion frame with Svg.write, ${c.case}`, c.withWriteMs, B.motion.withWriteMs, B.motion.kind),
    time(`motion setup, ${c.case}`, c.setupMs, B.motion.setupMs, B.motion.kind)
  ])
}

/** The yardstick's measures (`measures` of measure.ts's JSON) against budgets.json, in the report's order. */
export const yardstickRows = (B: any, quick: boolean, M: any): Array<Row> => [
  ...layoutRows(B, M),
  ...allocRows(B, quick, M),
  worstRow(B, quick, M),
  ...typeDrawRows(B, M),
  ...firstRows(B, M),
  ...hotRows(B, quick, M),
  // parse is BUDGETS `parse`: the corpus read by every reader.
  time(
    "parse: the corpus read by every reader, bun",
    hotOf(M, "parse", "bun")?.medianMs,
    B.parse.corpusMs,
    B.parse.kind
  ),
  ...motionRows(B, M),
  // `types`: no script times tsc on the rewrite (the row's basis: "no spike timed tsc").
  unheld(
    "types: what the 50-node Diagram.make adds to tsc's total time",
    "ms",
    B.types.ms,
    "no script measures it: measure.ts has no tsc measure"
  )
]

/** The note on the yardstick's stage: a full or --quick run, and the load it started under (measure.ts's loadAverageStart). */
export const yardstickNote = (run: any): string =>
  `${run.args?.quick ? "--quick" : "full"} run; load ${fmt(run.machine?.loadAverageStart?.[0] ?? os.loadavg()[0])}`

/** The yardstick's rows that `ready` does not hold, each against its row in budgets.json. */
export const yardstick = Effect.fn("bench/release/yardstick")(function*(options: Options) {
  const path = yield* Path.Path
  const out = path.join(options.dir, "yardstick.json")
  const ran = yield* spawn(
    options,
    "yardstick",
    measureCmd(options, "bench/probes/rewrite.ts", "layout,typeDraw,firstDraw,firstBoard,hot,motion", out)
  )
  const run = yield* readJson(out)
  if (run === undefined) {
    return { rows: [], runs: [ran], failed: `measure.ts wrote nothing (exit ${ran.code})` } satisfies Result
  }
  return {
    rows: yardstickRows(options.budgets, options.quick, run.measures),
    runs: [ran],
    artifacts: [options.rel(out)],
    note: yardstickNote(run)
  } satisfies Result
})
