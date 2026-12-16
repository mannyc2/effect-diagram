/** The ready measure: the worktree's ready script, its `&&` stages each run and timed on their own. */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import { round, tail } from "./common.ts"
import type { Package, Setup } from "./setup.ts"
import { COLORLESS } from "./tests.ts"
import { runTimed } from "./timed.ts"

/**
 * A shell script's top-level `&&` stages, quotes respected. Not splittable (run whole) when it has an unquoted
 * `|`, `||`, `;`, `(`, `)` or backtick, where running the stages one by one would change what runs.
 */
export const splitAnd = (script: string): { stages: Array<string>; splittable: boolean } => {
  const stages: Array<string> = []
  let quote: string | undefined
  let current = ""
  let splittable = true
  for (let i = 0; i < script.length; i++) {
    const c = script[i]!
    if (quote !== undefined) {
      if (c === "\\" && quote === "\"") {
        current += c + (script[i + 1] ?? "")
        i++
        continue
      }
      if (c === quote) quote = undefined
      current += c
      continue
    }
    if (c === "'" || c === "\"") {
      quote = c
      current += c
      continue
    }
    if (c === "&" && script[i + 1] === "&") {
      stages.push(String.trim(current))
      current = ""
      i++
      continue
    }
    if (String.includes("|;()`", c)) splittable = false
    current += c
  }
  stages.push(String.trim(current))
  return { stages: Array.filter(stages, String.isNonEmpty), splittable }
}

/** One stage run by `sh -c` in the scripts folder, timed from spawn to exit, its log kept as ready-<n>.log. */
const runStage = Effect.fn("bench/measure/ready/stage")(function*(s: Setup, stage: string, at: number) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const ran = yield* Effect.promise(() => runTimed(["sh", "-c", stage], { cwd: s.scriptsDir, env: COLORLESS }))
  const seconds = ran.ms / 1000
  yield* fs.writeFileString(path.join(s.tmp, `ready-${at + 1}.log`), ran.stdout + ran.stderr)
  yield* Console.log(
    `    ready: ${ran.code === 0 ? "ok  " : "FAIL"} ${String.padStart(seconds.toFixed(1), 6)} s  ${stage}`
  )
  return {
    stage,
    ok: ran.code === 0,
    exitCode: ran.code,
    seconds: round(seconds, 2),
    ...(ran.code === 0 ? {} : { tail: tail(ran.stdout + ran.stderr, 30) })
  }
})

/** The ready script's `&&` stages, each run on its own so a failing stage is reported and the rest still run. */
export const measureReady = Effect.fn("bench/measure/ready")(function*(s: Setup) {
  const path = yield* Path.Path
  const scriptName = s.config.ready?.script ?? "ready"
  const pkg = (yield* Json.read(path.join(s.scriptsDir, "package.json"))) as Package
  const script = (pkg.scripts ?? {})[scriptName]
  if (script === undefined) return { status: "unsupported", reason: `no ${scriptName} script` }
  const { stages: parts, splittable } = splitAnd(script)
  const stages = splittable ? parts : [script]
  const [wall, rows] = yield* Effect.timed(
    Effect.forEach(stages, (stage, at) => runStage(s, stage, at), { concurrency: 1 })
  )
  return {
    status: "ok",
    script: `${scriptName}: ${script}`,
    split: splittable,
    method:
      "each `&&` stage of the script run by `sh -c` in turn, in the script folder; a failing stage is recorded and the next still runs. Total = sum of stage wall times.",
    stages: rows,
    passed: Array.every(rows, (r) => r.ok),
    totalSeconds: round(Number.sumAll(Array.map(rows, (r) => r.seconds)), 2),
    wallSeconds: round(Duration.toMillis(wall) / 1000, 2)
  }
})
