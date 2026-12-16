/**
 * The yardstick: research/baseline/measure.ts, ported into the repository in step 1. One run measures one worktree
 * (the rewrite, or today's main in its pinned worktree) and writes one JSON file.
 *
 *   bun bench/measure.ts --worktree <path> --probe <probe.ts> --out <file.json>
 *       [--config <config.json>] [--only loc,bytes,...] [--quick] [--types flowchart,pie] [--tmp <dir>] [--keep-tmp]
 *
 * --config defaults to <probe name>.json beside the probe, then ../configs/<probe name>.json from the probe's folder
 *   (probes/rewrite.ts finds configs/rewrite.json), else built-in defaults.
 * --only takes measure names, or `generic` (loc, examples, exports, bytes, tests, ready) or `probe` (layout, drag,
 *   typeDraw, elements, heap, firstDraw, firstBoard, hot). --quick: fewer runs, no ready, no dist builds, no node hot
 *   rows, no typeDraw warm rule. --types limits typeDraw to the named types (today's names).
 * Changes from the research harness: lines by bench/lib/loc.ts (the bun port of loc.py), TypeScript 5.9 from the
 * workspace, gzip at level 6 named (bench/lib/bytes.ts), the layout timed fresh as well, typeDraw's early calls and
 * warm rule, the drag percentiles of s1's p95.ts, and r5's hot paths (`hot`: check, draw, paint, textWraps,
 * boardFirstHtml and parse, on bun and on node, with the bytes one draw allocates).
 *
 * An Effect program, split by concern into measure/: the arguments and config (setup.ts), the machine, git and
 * fixtures (machine.ts), the generic measures (loc, examples, exports, bytes, tests, ready), the probe measures
 * (probes.ts, each in a lib/runner.ts process of its own) and firstDraw/firstBoard (first.ts). The timed regions stay
 * plain, in measure/timed.ts.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as os from "node:os"
import { formatHeadline, headline } from "./lib/headline.ts"
import * as Host from "./lib/host.ts"
import { measureBytes } from "./measure/bytes.ts"
import { type Loose, round, shortHash } from "./measure/common.ts"
import { measureExamples } from "./measure/examples.ts"
import { measureExports } from "./measure/exports.ts"
import { measureFirst } from "./measure/first.ts"
import { measureLoc } from "./measure/loc.ts"
import { gitState, machine, verifyFixtures } from "./measure/machine.ts"
import { measureHot, measureLayout, runProbeMeasure } from "./measure/probes.ts"
import { measureReady } from "./measure/ready.ts"
import { GROUPS, type MeasureName, type Setup, setup, TOOL_VERSION } from "./measure/setup.ts"
import { measureTests } from "./measure/tests.ts"

/**
 * Every file the yardstick runs, from bench/: measure.ts and its modules, the runner and its measures, the first and
 * empty processes, the bench libraries they load, and the probe contract. The result names each by its SHA-256.
 */
const TOOL_FILES = [
  "measure.ts",
  "probe.ts",
  "lib/context.ts",
  "lib/runner.ts",
  "lib/first.ts",
  "lib/empty.ts",
  "lib/headline.ts",
  "lib/loc.ts",
  "lib/bytes.ts",
  "measure/bytes.ts",
  "measure/common.ts",
  "measure/examples.ts",
  "measure/exports.ts",
  "measure/first.ts",
  "measure/loc.ts",
  "measure/machine.ts",
  "measure/probes.ts",
  "measure/ready.ts",
  "measure/setup.ts",
  "measure/source.ts",
  "measure/tests.ts",
  "measure/timed.ts",
  "lib/runner/drag.ts",
  "lib/runner/elements.ts",
  "lib/runner/heap.ts",
  "lib/runner/hot.ts",
  "lib/runner/layout.ts",
  "lib/runner/motion.ts",
  "lib/runner/run.ts",
  "lib/runner/type-draw.ts",
  "lib/cli.ts",
  "lib/families.ts",
  "lib/host.ts",
  "lib/json.ts",
  "lib/md.ts",
  "lib/proc.ts",
  "lib/stats.ts",
  "lib/ts.ts",
  "lib/workspace.ts"
]

const MEASURES: Readonly<Record<MeasureName, (s: Setup) => Effect.Effect<Loose, Error, Host.Services>>> = {
  loc: measureLoc,
  examples: measureExamples,
  exports: measureExports,
  bytes: measureBytes,
  layout: measureLayout,
  drag: (s) => runProbeMeasure(s, "drag"),
  typeDraw: (s) => runProbeMeasure(s, "typeDraw"),
  elements: (s) => runProbeMeasure(s, "elements"),
  heap: (s) => runProbeMeasure(s, "heap"),
  firstDraw: (s) => measureFirst(s, "firstDraw"),
  firstBoard: (s) => measureFirst(s, "firstBoard"),
  hot: measureHot,
  motion: (s) => runProbeMeasure(s, "motion"),
  tests: measureTests,
  ready: measureReady
}

/** The result file: JSON one space deep, as every run has written it. */
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 1 }))

/** A measure that failed: its error's stack (or the error), cut to 3,000 characters. */
const failed = (cause: Cause.Cause<unknown>) => {
  const error: Loose = Cause.squash(cause)
  return { status: "failed", error: String.slice(globalThis.String(error?.stack ?? error), 0, 3000) }
}

/** The load averages (1, 5, 15 min), to 2 decimals. */
const loadAverage = (): Array<number> => Array.map(os.loadavg(), (v) => round(v, 2))

/** Each measure run in turn, timed, a failed one recorded as failed. */
const runMeasures = Effect.fn("bench/measure/runMeasures")(function*(s: Setup) {
  const measures: Record<string, Loose> = {}
  for (const name of s.selected) {
    yield* Console.log(`  ${name} ...`)
    const [elapsed, row] = yield* Effect.timed(
      Effect.catchCause(MEASURES[name](s), (cause) => Effect.succeed(failed(cause)))
    )
    measures[name] = { ...row, measureSeconds: round(Duration.toMillis(elapsed) / 1000, 2) }
    yield* Console.log(`  ${name}: ${measures[name].status} in ${measures[name].measureSeconds} s`)
  }
  return measures
})

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const s = yield* setup(import.meta.dir)
  const startedAt = yield* DateTime.now
  const fixtures = yield* verifyFixtures(s.fixturesDir)
  if (!fixtures.ok && Array.some(s.selected, (m) => Array.contains(GROUPS.probe ?? [], m) || m === "examples")) {
    const changed = Array.map(Array.filter(fixtures.files, (f) => !f.matches), (f) => f.name)
    yield* Console.error(`fixtures changed since make-fixtures.ts wrote them: ${Array.join(changed, ", ")}`)
    return yield* new Host.Stop({ code: 2 })
  }
  const files = yield* Effect.forEach(
    TOOL_FILES,
    (f) => Effect.map(shortHash(path.join(s.here, f)), (hash) => [f, hash] as const),
    { concurrency: 1 }
  )
  const tool = {
    version: TOOL_VERSION,
    files: Record.fromEntries(files),
    probe: s.probeFile === undefined ? null : { file: s.probeFile, sha256: yield* shortHash(s.probeFile) },
    config: s.configFile ?? null
  }
  const args = {
    worktree: s.worktree,
    probe: s.probeFile ?? null,
    out: s.outFile,
    only: s.only ?? null,
    quick: s.quick,
    types: s.types ?? null,
    tmp: s.tmp
  }
  const machineInfo = { ...(yield* machine(s.worktree)), loadAverageStart: loadAverage() }
  const git = yield* gitState(s.worktree)
  yield* Console.log(
    `measure.ts on ${s.worktree} (${git.sha === null ? "no git" : String.slice(git.sha, 0, 8)}${
      git.dirty ? ", dirty" : ""
    }), ${s.quick ? "quick" : "full"}: ${Array.join(s.selected, ", ")}`
  )
  const measures = yield* runMeasures(s)
  const finishedAt = yield* DateTime.now
  const loadAverageEnd = loadAverage()
  const after = yield* gitState(s.worktree)
  const result = {
    schema: "effect-diagram-bench/1",
    tool,
    args,
    startedAt: DateTime.formatIso(startedAt),
    machine: { ...machineInfo, loadAverageEnd },
    worktree: {
      path: s.worktree,
      packageDir: path.relative(s.worktree, s.packageDir) || ".",
      name: s.pkg.name ?? null,
      version: s.pkg.version ?? null,
      ...git,
      after,
      changedByRun: after.dirty !== git.dirty ||
        !Array.makeEquivalence(String.Equivalence)(after.changed, git.changed)
    },
    fixtures,
    config: s.config,
    measures,
    finishedAt: DateTime.formatIso(finishedAt),
    wallSeconds: round((DateTime.toEpochMillis(finishedAt) - DateTime.toEpochMillis(startedAt)) / 1000, 1)
  }
  yield* fs.makeDirectory(path.dirname(s.outFile), { recursive: true })
  yield* fs.writeFileString(s.outFile, `${yield* encode(result)}\n`)
  if (!s.keepTmp) yield* fs.remove(s.tmp, { recursive: true, force: true })
  for (const h of headline(result)) yield* Console.log(`  ${String.padEnd(h.label, 52)} ${formatHeadline(h, h.value)}`)
  const notOk = Array.filter(Record.toEntries(measures), ([, v]) => v.status !== "ok")
  if (notOk.length > 0) {
    yield* Console.log(`  not ok: ${Array.join(Array.map(notOk, ([k, v]) => `${k} (${v.status})`), ", ")}`)
  }
  yield* Console.log(`wrote ${s.outFile} in ${result.wallSeconds} s${s.keepTmp ? `; logs in ${s.tmp}` : ""}`)
})

Host.main(program)
