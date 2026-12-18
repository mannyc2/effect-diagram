/**
 * The release report: the run's header (commit, load, power), bench/runs/release-<time>.json with every row and
 * command, the short .md beside it, and the lines that close the run.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as os from "node:os"
import { Stop } from "../lib/host.ts"
import { mdTable } from "../lib/md.ts"
import * as Proc from "../lib/proc.ts"
import { git } from "../lib/workspace.ts"
import type { Options, Stage } from "./options.ts"
import { firstLine, fmt, type Row, said, tallyOf } from "./rows.ts"
import type { Result } from "./script.ts"

/** A stage as the run left it: its verdict and seconds, why it was skipped, and what it found. */
export interface Done {
  readonly stage: Stage
  readonly verdict: "pass" | "fail" | "skip"
  readonly seconds: number
  readonly why?: string | undefined
  readonly result?: Result | undefined
}

/** Where and how the run ran: the commit, what was changed, the budgets, the load and the power. */
export interface Header {
  readonly commit: string
  readonly branch: string
  readonly changed: number
  readonly budgets: string
  readonly quick: boolean
  readonly startedAt: string
  readonly load: { readonly start: ReadonlyArray<number> }
  readonly power: string
}

const RULE =
  "a time row passes at its row's ratio (2 where it names none) times its quiet figure; a frame's limit and kB, byte, count and ratio rows at their figure; a `target` row at its figure, a miss `open`"

/** The 1-, 5- and 15-minute load. */
const loadNow = (): Array<number> => Array.map(os.loadavg(), (x) => +x.toFixed(2))

/** What the Mac draws power from, as pmset's first line says; nothing where there is no pmset. */
const power = Effect.fn("bench/release/report/power")(function*() {
  const ran = yield* Proc.run(["pmset", "-g", "batt"])
  return String.replace(String.replace(firstLine(ran.stdout), /^Now drawing from /, ""), /'/g, "")
}, Effect.orElseSucceed(() => ""))

/** The run's header, read as it starts. */
export const header = Effect.fn("bench/release/report/header")(function*(options: Options) {
  const commit = String.trim(yield* git(["rev-parse", "HEAD"]))
  const branch = String.trim(yield* git(["rev-parse", "--abbrev-ref", "HEAD"]))
  const status = String.trim(yield* git(["status", "--porcelain"]))
  return {
    commit,
    branch,
    changed: Array.filter(String.split(status, "\n"), String.isNonEmpty).length,
    budgets: options.rel(options.budgetsFile),
    quick: options.quick,
    startedAt: DateTime.formatIso(yield* DateTime.now),
    load: { start: loadNow() },
    power: yield* power()
  } satisfies Header
})

/** A stage in the report: its verdict and seconds, and, when it ran, its commands with their exits and its rows. */
const stageOf = (d: Done) => ({
  stage: d.stage,
  verdict: d.verdict,
  seconds: +d.seconds.toFixed(1),
  ...(d.why === undefined ? {} : { why: d.why }),
  ...(d.result === undefined
    ? {}
    : {
      commands: Array.map(d.result.runs, (r) => ({ cmd: r.cmd, exit: r.code, seconds: +r.seconds.toFixed(1) })),
      ...(d.result.failed === undefined ? {} : { failed: d.result.failed }),
      ...(d.result.note === undefined ? {} : { note: d.result.note }),
      ...(d.result.artifacts === undefined ? {} : { artifacts: d.result.artifacts }),
      rows: d.result.rows
    })
})

/** The run's verdict: `fail` when a stage failed, `partial` when one was skipped. */
const verdictOf = (done: ReadonlyArray<Done>): "fail" | "partial" | "pass" =>
  Array.some(done, (d) => d.verdict === "fail")
    ? "fail"
    : Array.some(done, (d) => d.verdict === "skip")
    ? "partial"
    : "pass"

/** The report's JSON: the header, when it finished, each stage with its rows. */
export const reportOf = (
  header: Header,
  done: ReadonlyArray<Done>,
  seconds: number,
  finishedAt: string,
  end: ReadonlyArray<number>
) => ({
  ...header,
  finishedAt,
  seconds: +seconds.toFixed(1),
  load: { ...header.load, end },
  verdict: verdictOf(done),
  rule: RULE,
  stages: Array.map(done, stageOf)
})

/** Every row of every stage that ran, with its stage. */
const rowsOf = (done: ReadonlyArray<Done>): Array<Row & { readonly stage: Stage }> =>
  Array.flatMap(done, (d) => Array.map(d.result?.rows ?? [], (r) => ({ stage: d.stage, ...r })))

const HEADINGS = { fail: "Failed", open: "Open targets", unheld: "Unheld rows" } as const

/** The report's Markdown: the verdict, how the run ran, a line a stage, and the rows that failed, are open or unheld. */
export const markdown = (
  options: Options,
  report: ReturnType<typeof reportOf>,
  done: ReadonlyArray<Done>,
  seconds: number,
  jsonName: string
): string => {
  const verdict = report.verdict === "pass" ? "pass" : report.verdict === "partial" ? "pass, partial" : "FAIL"
  const argv = options.argv.length > 0 ? ` ${Array.join(options.argv, " ")}` : ""
  const changed = report.changed > 0 ? ` (${report.changed} files changed)` : ""
  const started = String.replace(String.slice(report.startedAt, 0, 16), "T", " ")
  const table = mdTable(
    ["stage", "verdict", "seconds", "rows"],
    Array.map(done, (d) => [
      d.stage,
      `${d.verdict}${d.why === undefined ? "" : ` (${d.why})`}`,
      d.seconds.toFixed(0),
      d.result === undefined
        ? ""
        : `${tallyOf(d.result.rows)}${
          d.result.failed === undefined ? "" : `; ${String.slice(firstLine(d.result.failed), 0, 160)}`
        }`
    ]),
    ["l", "l", "r", "l"]
  )
  const all = rowsOf(done)
  const sections = Array.flatMap(["fail", "open", "unheld"] as const, (v) => {
    const rows = Array.filter(all, (r) => r.verdict === v)
    return rows.length === 0
      ? []
      : [`## ${HEADINGS[v]} (${rows.length})`, "", ...Array.map(rows, (r) => `- ${r.stage}: ${said(r)}`), ""]
  })
  return Array.join([
    `# Release gate: ${verdict}`,
    "",
    `\`bun bench/release.ts${argv}\` on ${report.branch} at ${
      String.slice(report.commit, 0, 8)
    }${changed}, ${started} UTC, ${fmt(seconds / 60)} minutes; 1-minute load ${report.load.start[0]} to ${
      report.load.end[0]
    }${report.power === "" ? "" : `; ${report.power}`}. Budgets: ${report.budgets}. Rule: ${report.rule}.`,
    "",
    table,
    "",
    ...sections,
    `Every row, with the commands and their exits: ${jsonName}; each stage's output and files: ${
      options.rel(options.dir)
    }/.`,
    ""
  ], "\n")
}

/** The report's JSON, one space deep, as the gate has always written it. */
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 1 }))

/** Writes the report and its Markdown, prints the run's verdict and each failed row, and stops with 1 on a failure. */
export const write = Effect.fn("bench/release/report/write")(
  function*(options: Options, header: Header, done: ReadonlyArray<Done>, seconds: number) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const report = reportOf(header, done, seconds, DateTime.formatIso(yield* DateTime.now), loadNow())
    const jsonFile = path.join(options.outBase, `release-${options.stamp}.json`)
    const mdFile = path.join(options.outBase, `release-${options.stamp}.md`)
    yield* fs.writeFileString(jsonFile, `${yield* encode(report)}\n`)
    yield* fs.writeFileString(mdFile, markdown(options, report, done, seconds, path.basename(jsonFile)))
    const failed = Array.filter(done, (d) => d.verdict === "fail")
    const skipped = Array.filter(done, (d) => d.verdict === "skip")
    const verdict = report.verdict === "fail"
      ? `FAIL (${Array.join(Array.map(failed, (d) => d.stage), ", ")})`
      : report.verdict === "partial"
      ? `ok, partial (skipped ${Array.join(Array.map(skipped, (d) => d.stage), ", ")})`
      : "ok"
    const all = rowsOf(done)
    yield* Console.log(`\nrelease: ${verdict} in ${fmt(seconds / 60)} min; ${tallyOf(all)}`)
    yield* Console.log(`release: wrote ${options.rel(jsonFile)} and ${options.rel(mdFile)}`)
    yield* Effect.forEach(
      Array.filter(all, (r) => r.verdict === "fail"),
      (r) => Console.error(`release: FAIL ${r.stage} ${said(r)}`),
      { concurrency: 1, discard: true }
    )
    if (failed.length > 0) return yield* new Stop({ code: 1 })
  }
)
