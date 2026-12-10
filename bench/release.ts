/**
 * Step 15's gate, "every gate above in one run; nothing published": each gate the plan names, run by its own script
 * in one run, and one report, bench/runs/release-<time>.json with a short .md beside it: each gate with its verdict
 * and figures. It publishes, tags and pushes nothing.
 *
 *   bun bench/release.ts [--only <stage,...>] [--skip <stage,...>] [--dry-run] [--budgets <budgets.json>]
 *                        [--quick] [--chrome <path>] [--out <dir>]
 *
 * Stages, in order (the names --only and --skip take):
 *   ready      bun bench/ready.ts: every stage it runs (types, lint, tests, laws, gone, pure, api, packed, and
 *              any added later), each with its verdict and last line
 *   yardstick  bun bench/measure.ts with probes/rewrite.ts: layout (time, allocMB, worst), typeDraw, firstDraw and
 *              firstBoard (bun and node), hot and parse, the motion frame; `types` (tsc's time) is unheld
 *   drag       bun bench/measure.ts with probes/drag-algebra.ts on a chain of 100 nodes (drag, heap) and 500 (drag)
 *   behind     bun --conditions=@effect-diagram/source bench/behind.ts on a line's end at 100 and 500 nodes:
 *              drag.behind
 *   character  apps/docs/scripts/frame.ts: what a frame of the docs character costs to compute, its median and 95th
 *              percentile over every frame of every tour: character.frame
 *   audit      bun bench/audit/audit.ts over all 33 types' corpus at 390, 768 and 1440 px, in Chrome: the width and
 *              looks rows (skipped when Chrome is not found)
 *   hydration  bun --conditions=@effect-diagram/source bench/hydration.ts: the board's hydration state
 *              (server.test.ts holds it in ready's tests)
 *
 * How a row is judged (PLAN.md "Targets" and bench/budgets.json's note): a time budget is a quiet measurement, so a
 * run on the shared Mac passes at the row's `ratio` times it (2 where the row names none); a frame's limit (the worst
 * frame, the longest wait behind the pointer) and every kB, byte, count and ratio row pass at their figure. A row
 * whose kind is `target` is a goal no run has met yet: it is judged at its figure, and a miss is `open`, reported but
 * not failed. A row no script measures on the rewrite is `unheld`. The rest of budgets.json is held inside the stages'
 * own scripts: corpus by ready's laws, and the looks row's lookAudit, class collisions and duplicate ids by its tests
 * (Look.test.ts, Svg.test.ts).
 *
 * --budgets judges against another budgets.json (a scratch copy with a planted violation, say). It moves only the rows
 * this script judges (yardstick, drag, behind, character, audit): ready's gates read bench/budgets.json,
 * and the hydration limit is server.test.ts's 400 B, which bench/hydration.ts carries.
 * --quick passes --quick to measure.ts and audits five inputs a type: a smoke run of this script, not the gate.
 * Exits 1 when a stage fails.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Host from "./lib/host.ts"
import { type Options, read } from "./release/options.ts"
import { type Done, header, write } from "./release/report.ts"
import { firstLine, line, tallyOf } from "./release/rows.ts"
import type { Result } from "./release/script.ts"
import { type Plan, plans } from "./release/stages.ts"

/** A stage as this run chose it: why it is skipped, if it is. */
interface Chosen extends Plan {
  readonly why: string | undefined
}

const whyNot = (options: Options, p: Plan): string | undefined =>
  Option.isSome(options.only) && !Array.contains(options.only.value, p.stage)
    ? "not in --only"
    : Array.contains(options.skip, p.stage)
    ? "in --skip"
    : p.missing

/** What a dry run prints: each stage, run or skipped and why, with its commands. */
const dryRun = Effect.fn("bench/release/dryRun")(function*(options: Options, chosen: ReadonlyArray<Chosen>) {
  const running = Array.filter(chosen, (p) => p.why === undefined).length
  yield* Console.log(
    `release (dry run): ${running} of ${chosen.length} stages, judged against ${
      options.rel(options.budgetsFile)
    }; each would write under ${options.rel(options.dir)}`
  )
  yield* Effect.forEach(chosen, (p) =>
    Effect.andThen(
      Console.log(`${p.why === undefined ? "run " : "skip"} ${p.stage}${p.why === undefined ? "" : ` (${p.why})`}`),
      Effect.forEach(p.commands, (c) => Console.log(`       ${c}`), { concurrency: 1, discard: true })
    ), { concurrency: 1, discard: true })
})

/** The local time of day, hh:mm:ss. */
const clock = (now: DateTime.Utc): string => {
  const parts = DateTime.toParts(DateTime.setZone(now, DateTime.zoneMakeLocal()))
  return Array.join(Array.map([parts.hour, parts.minute, parts.second], (x) => String.padStart(`${x}`, 2, "0")), ":")
}

/** A stage that crashed rather than failed a row: what it threw, with where. */
const threw = <E>(cause: Cause.Cause<E>): Result => {
  const error = Cause.squash(cause)
  return {
    rows: [],
    runs: [],
    failed: `the stage threw: ${Predicate.isError(error) ? error.stack ?? error.message : globalThis.String(error)}`
  }
}

/** Runs a stage, or says why it is skipped: its verdict line, and each row that failed or is open. */
const runStage = Effect.fn("bench/release/runStage")(function*(p: Chosen) {
  if (p.why !== undefined) {
    yield* Console.log(`skip ${p.stage}: ${p.why}`)
    return { stage: p.stage, verdict: "skip", seconds: 0, why: p.why } satisfies Done
  }
  yield* Console.log(`\n== ${p.stage} (${clock(yield* DateTime.now)})`)
  const [took, result] = yield* Effect.timed(
    Effect.catchCauseIf(p.run, (cause) => !Cause.hasInterruptsOnly(cause), (cause) => Effect.succeed(threw(cause)))
  )
  const seconds = Duration.toSeconds(took)
  const verdict = result.failed !== undefined || Array.some(result.rows, (r) => r.verdict === "fail") ? "fail" : "pass"
  yield* Console.log(
    `${verdict === "pass" ? "ok  " : "FAIL"} ${p.stage} in ${seconds.toFixed(1)} s: ${tallyOf(result.rows)}${
      result.failed === undefined ? "" : `; ${firstLine(result.failed)}`
    }`
  )
  yield* Effect.forEach(
    Array.filter(result.rows, (r) => r.verdict === "fail" || r.verdict === "open"),
    (r) => Console.log(`       ${line(r)}`),
    { concurrency: 1, discard: true }
  )
  return { stage: p.stage, verdict, seconds, result } satisfies Done
})

Host.main(Effect.gen(function*() {
  const options = yield* read()
  const chosen = Array.map(yield* plans(options), (p): Chosen => ({ ...p, why: whyNot(options, p) }))
  if (options.dryRun) return yield* dryRun(options, chosen)
  const fs = yield* FileSystem.FileSystem
  yield* fs.makeDirectory(options.dir, { recursive: true })
  const head = yield* header(options)
  yield* Console.log(
    `release: ${head.branch} at ${String.slice(head.commit, 0, 8)}${
      head.changed > 0 ? ` with ${head.changed} changed files` : ""
    }, judged against ${head.budgets}; writing ${options.rel(options.dir)}`
  )
  const [took, done] = yield* Effect.timed(Effect.forEach(chosen, (p) => runStage(p), { concurrency: 1 }))
  yield* write(options, head, done, Duration.toSeconds(took))
}))
