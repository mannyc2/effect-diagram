/**
 * The probe measures: each in a process of lib/runner.ts's own (so no measure's garbage, JIT state or loaded modules
 * are in another's numbers), the layout with what one layout allocates on node, and r5's hot paths on bun and node.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import * as Proc from "../lib/proc.ts"
import { median } from "../lib/stats.ts"
import { type Loose, round, tail } from "./common.ts"
import type { Setup } from "./setup.ts"

/** How a runner process runs the probe: which worktree, which runtime, from source or the built files. */
export const runSpec = (s: Setup, runtime: "bun" | "node", from: "source" | "dist") => ({
  worktree: s.worktree,
  packageDir: s.packageDir,
  runtime,
  from,
  conditions: [...s.sourceConditions]
})

/** The runtime flags that import the package from source: one --conditions per source condition. */
export const conditionFlags = (s: Setup, from: "source" | "dist"): Array<string> =>
  from === "source" ? Array.map(s.sourceConditions, (c) => `--conditions=${c}`) : []

/** The node flags the config's first runs give node from source (today's source needs type transforms). */
const nodeSourceFlags = (s: Setup): ReadonlyArray<string> =>
  Option.getOrUndefined(
    Array.findFirst(s.config.first?.runs ?? [], (run) => run.runtime === "node" && run.from === "source")
  )?.flags ?? []

/** r5's allocation runs: --expose-gc and a 1 GB young generation, so a window of ops runs with no GC. */
const ALLOC_FLAGS = ["--expose-gc", "--max-semi-space-size=1024", "--min-semi-space-size=1024"]

type ProbeMeasure = "layout" | "drag" | "typeDraw" | "elements" | "heap" | "hot" | "motion"

interface Extra {
  readonly op?: string
  readonly runtime?: "bun" | "node"
  readonly alloc?: boolean
}

/** One probe measure in a runner process of its own: its spec written, the process run, its result read. */
export const runProbeMeasure = Effect.fn("bench/measure/runProbeMeasure")(
  function*(s: Setup, measure: ProbeMeasure, extra: Extra = {}) {
    if (s.probeFile === undefined) {
      return { status: "unsupported", reason: "no probe given (--probe or the config's probe)" }
    }
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const runtime = extra.runtime ?? "bun"
    const at = yield* Ref.updateAndGet(s.probeRuns, Number.increment)
    const label = Array.join(
      Array.filter(
        [measure, extra.op, runtime === "node" ? "node" : undefined, `${at}`],
        (part): part is string => Predicate.isString(part) && String.isNonEmpty(part)
      ),
      "-"
    )
    const specFile = path.join(s.tmp, `spec-${label}.json`)
    const out = path.join(s.tmp, `out-${label}.json`)
    yield* fs.writeFileString(
      specFile,
      yield* Json.line({
        measure,
        probe: s.probeFile,
        run: runSpec(s, runtime, "source"),
        fixtures: s.fixturesDir,
        quick: s.quick,
        out,
        op: extra.op,
        alloc: extra.alloc,
        types: s.types
      })
    )
    const flags = runtime === "bun"
      ? []
      : [...(s.config.hot?.nodeFlags ?? nodeSourceFlags(s)), ...(extra.alloc ? ALLOC_FLAGS : [])]
    const [elapsed, { ran, result }] = yield* Effect.timed(Effect.gen(function*() {
      const ran = yield* Proc.run(
        [
          runtime === "bun" ? process.execPath : "node",
          ...flags,
          ...conditionFlags(s, "source"),
          path.join(s.here, "lib/runner.ts"),
          specFile
        ],
        { cwd: s.packageDir }
      )
      yield* fs.writeFileString(path.join(s.tmp, `runner-${label}.log`), ran.stdout + ran.stderr)
      return { ran, result: yield* Json.readIf(out) }
    }))
    const log = ran.stdout + ran.stderr
    if (Option.isNone(result)) return { status: "failed", exitCode: ran.code, tail: tail(log, 30) }
    const read: Loose = result.value
    return {
      ...read,
      runnerSeconds: round(Duration.toMillis(elapsed) / 1000, 2),
      ...(ran.code === 0 ? {} : { exitCode: ran.code, tail: tail(log, 20) })
    }
  }
)

/** BUDGETS `time`: the layout timed on bun; full runs also read what one layout allocates (node, BUDGETS allocMB). */
export const measureLayout = Effect.fn("bench/measure/layout")(function*(s: Setup) {
  const timed: Loose = yield* runProbeMeasure(s, "layout")
  if (s.quick || timed.status !== "ok") return timed
  const node: Loose = yield* runProbeMeasure(s, "layout", { runtime: "node", alloc: true })
  return { ...timed, alloc: node.status === "ok" ? node.alloc : { status: node.status, tail: node.tail } }
})

const HOT_PATHS = ["check", "draw", "paint", "textWraps", "boardFirstHtml", "parse"] as const

/** A hot path's processes on one runtime: the median of their medians, or the first that was not ok; none unrun. */
const summary = (runs: ReadonlyArray<Loose>): Loose => {
  if (runs.length === 0) return undefined
  const good = Array.filter(runs, (r) => r.status === "ok")
  if (good.length < runs.length) {
    return { ...Option.getOrUndefined(Array.findFirst(runs, (r) => r.status !== "ok")), processes: runs.length }
  }
  const first = good[0]
  return {
    status: "ok",
    medianMs: round(median(Array.map(good, (r) => r.medianMs)), 4),
    processMediansMs: Array.map(good, (r) => round(r.medianMs, 4)),
    items: first.items,
    runs: first.runs,
    warm: first.warm,
    fresh: first.fresh,
    r5: first.r5,
    loadMs: round(median(Array.map(good, (r) => r.loadMs)), 1),
    setupMs: round(median(Array.map(good, (r) => r.setupMs)), 1),
    ...(first.alloc === undefined ? {} : { alloc: first.alloc })
  }
}

/** One hot path: its processes on bun, each followed by one on node when asked (the first node draw reads allocation). */
const hotRow = Effect.fn("bench/measure/hot/row")(
  function*(s: Setup, op: (typeof HOT_PATHS)[number], processes: number, onNode: boolean) {
    const bunRuns: Array<Loose> = []
    const nodeRuns: Array<Loose> = []
    for (let at = 0; at < processes; at++) {
      const bun: Loose = yield* runProbeMeasure(s, "hot", { op })
      bunRuns.push(bun)
      if (bun.status !== "ok") break
      if (onNode) {
        nodeRuns.push(yield* runProbeMeasure(s, "hot", { op, runtime: "node", alloc: op === "draw" && at === 0 }))
      }
    }
    const node = summary(nodeRuns)
    return { op, bun: summary(bunRuns), ...(node === undefined ? {} : { node }) }
  }
)

/** r5's hot paths, each in its own process: on bun, and (full runs, unless the config says not) on node. */
export const measureHot = Effect.fn("bench/measure/hot")(function*(s: Setup) {
  if (s.probeFile === undefined) return { status: "unsupported", reason: "no probe given" }
  const onNode = !s.quick && s.config.hot?.node !== false
  // BUDGETS `hot`: the median of 3 process medians, bun and node interleaved (one process each on --quick).
  const processes = s.quick ? 1 : 3
  const rows = yield* Effect.forEach(HOT_PATHS, (op) => hotRow(s, op, processes, onNode), { concurrency: 1 })
  return {
    status: Array.every(rows, (r) => r.bun.status === "unsupported") ? "unsupported" : "ok",
    method:
      "research/r5-perf/prof/hot.ts's paths through the probe's `hot` capability: in each process, r5's runs after its warm calls, the upper median (r5's quantile 0.5), fresh inputs made before timing where r5 runs --fresh (check, draw, boardFirstHtml); the median of " +
      processes +
      " process medians per runtime, bun and node interleaved; the first node process of draw also reads the bytes one op allocates (heapUsed over a window with no GC, --expose-gc).",
    rows
  }
})
