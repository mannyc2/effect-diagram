/**
 * The stages, in the order they run, each with the commands a dry run lists; and the ready, character and hydration
 * stages themselves (yardstick.ts, drag.ts and audit.ts hold the others).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Schema from "effect/Schema"
import * as String from "effect/String"
import { n } from "../lib/workspace.ts"
import { audit } from "./audit.ts"
import { behind, drag } from "./drag.ts"
import type { Options, Stage } from "./options.ts"
import { judge, type Row, time } from "./rows.ts"
import { jsonLine, type Result, spawn } from "./script.ts"
import { yardstick } from "./yardstick.ts"

/** A stage: the commands a dry run lists, why it cannot run on this machine if it cannot, and its run. */
export interface Plan {
  readonly stage: Stage
  readonly commands: ReadonlyArray<string>
  readonly missing?: string | undefined
  readonly run: Effect.Effect<
    Result,
    PlatformError.PlatformError | Schema.SchemaError,
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  >
}

const HEAD = /^(ok {2}|FAIL) (\S+)\s+([\d.]+) s$/
const PART = /^ {7}(ok {2}|FAIL)\s/

/** A line under one of ready's stages, without its seconds: `FAIL <what>`, or what passed. */
const partOf = (line: string): string =>
  String.replace(String.replace(line, /^ {7}(ok {2}|FAIL)\s+[\d.]+ s {2}/, "$1 "), /^ok {3}/, "")

/** ready.ts's output as rows: one per stage it ran, its seconds as the figure, the lines under it as the note. */
export const readyRows = (text: string): Array<Row> => {
  const lines = String.split(text, "\n")
  return Array.getSomes(Array.map(lines, (line, i) =>
    Option.map(String.match(line, HEAD), (head): Row => ({
      name: head[2]!,
      figure: globalThis.Number(head[3]),
      unit: "s",
      verdict: head[1] === "FAIL" ? "fail" : "pass",
      note: String.slice(
        Array.join(Array.map(Array.takeWhile(Array.drop(lines, i + 1), (l) => PART.test(l)), partOf), "; "),
        0,
        600
      )
    }))))
}

/** ready.ts's summary line. */
export const readySummary = (text: string): string | undefined =>
  Option.getOrUndefined(Array.findFirst(String.split(text, "\n"), String.startsWith("ready: ")))

/** `bun run ready`: one row per stage it ran, its seconds as the figure, its last line as the note. */
const ready = Effect.fn("bench/release/ready")(function*(options: Options) {
  const ran = yield* spawn(options, "ready", [options.bun, "bench/ready.ts"])
  const rows = readyRows(ran.text)
  return {
    rows,
    runs: [ran],
    failed: ran.code !== 0 && Array.every(rows, (r) => r.verdict === "pass") ? `ready exited ${ran.code}` : undefined,
    note: readySummary(ran.text)
  } satisfies Result
})

/** frame.ts's JSON line (undefined when it printed none) against budgets.json's `character.frame`. */
export const characterRows = (B: any, r: any): Array<Row> => {
  const f = B.character?.frame
  const note = r === undefined ? undefined : `over ${n(r.frames)} frames of ${r.tours} tours`
  return [
    time("a frame, the median", r?.medianMs, f?.quietMs, f?.kind, f?.ratio, note),
    time("a frame, the 95th percentile", r?.p95Ms, f?.p95QuietMs, f?.kind, f?.ratio, note)
  ]
}

/**
 * What a frame of the docs character costs to compute (R-CHAR-41): apps/docs/scripts/frame.ts times every frame of every
 * tour, each frame's least of three, and gives the median and the 95th percentile frame, each the least of 5 passes.
 */
const character = Effect.fn("bench/release/character")(function*(options: Options) {
  const ran = yield* spawn(options, "character", [
    options.bun,
    "--conditions=@effect-diagram/source",
    "apps/docs/scripts/frame.ts"
  ])
  return {
    rows: characterRows(options.budgets, yield* jsonLine(ran.text)),
    runs: [ran],
    failed: ran.code === 0 ? undefined : `${ran.cmd} exited ${ran.code}`
  } satisfies Result
})

/** hydration.ts's JSON line (undefined when it printed none): each board's state against its limit. */
export const hydrationRows = (r: any): Array<Row> =>
  Array.map(
    (r?.rows ?? []) as ReadonlyArray<any>,
    (c) =>
      judge(`hydration state, ${c.name}`, c.stateBytes, "B", r.limitBytes, {
        note: `${n(c.htmlChars)} characters of HTML`
      })
  )

/** The board's hydration state, which server.test.ts holds under 400 B. */
const hydration = Effect.fn("bench/release/hydration")(function*(options: Options) {
  const ran = yield* spawn(options, "hydration", [
    options.bun,
    "--conditions=@effect-diagram/source",
    "bench/hydration.ts"
  ])
  const r = yield* jsonLine(ran.text)
  return {
    rows: hydrationRows(r),
    runs: [ran],
    failed: r === undefined ? `hydration.ts printed nothing (exit ${ran.code})` : undefined,
    note: "the gate itself is packages/effect-diagram/test/ui/server.test.ts, in ready's tests"
  } satisfies Result
})

/** Every stage, in order, with the commands a dry run lists; the audit is missing when Chrome is not found. */
export const plans = Effect.fn("bench/release/plans")(function*(options: Options) {
  const fs = yield* FileSystem.FileSystem
  const quick = options.quick ? " --quick" : ""
  const chrome = yield* fs.exists(options.chrome)
  const list: ReadonlyArray<Plan> = [
    { stage: "ready", commands: ["bun bench/ready.ts"], run: ready(options) },
    {
      stage: "yardstick",
      commands: [
        `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --only layout,typeDraw,firstDraw,firstBoard,hot,motion --out <run>/yardstick.json${quick}`
      ],
      run: yardstick(options)
    },
    {
      stage: "drag",
      commands: Array.map(
        [100, 500],
        (nodes) =>
          `DRAG_MODEL=chain DRAG_NODES=${nodes} bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts --config bench/configs/rewrite.json --only ${
            nodes === 100 ? "drag,heap" : "drag"
          } --out <run>/drag-${nodes}.json${quick}`
      ),
      run: drag(options)
    },
    {
      stage: "behind",
      commands: [
        "bun --conditions=@effect-diagram/source bench/behind.ts 100 chain line",
        "bun --conditions=@effect-diagram/source bench/behind.ts 500 chain line"
      ],
      run: behind(options)
    },
    {
      stage: "character",
      commands: ["bun --conditions=@effect-diagram/source apps/docs/scripts/frame.ts"],
      run: character(options)
    },
    {
      stage: "audit",
      commands: [
        `bun --conditions=@effect-diagram/source bench/audit/audit.ts --out <run>/audit --inputs <run>/audit/corpus --chrome "${options.chrome}"`
      ],
      missing: chrome ? undefined : `no Chrome at ${options.chrome} (--chrome, or bench/local.json)`,
      run: audit(options)
    },
    {
      stage: "hydration",
      commands: ["bun --conditions=@effect-diagram/source bench/hydration.ts"],
      run: hydration(options)
    }
  ]
  return list
})
