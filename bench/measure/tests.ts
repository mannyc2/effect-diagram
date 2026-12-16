/** The tests measure: a static count of test calls (TypeScript AST), then the worktree's test script, run. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import { type Loose, round, sh, tail, walkSorted } from "./common.ts"
import type { Package, Setup } from "./setup.ts"
import { parseFile } from "./source.ts"
import { runTimed } from "./timed.ts"

/** A script's output without colours, for its logs and its summary line. */
export const COLORLESS: Readonly<Record<string, string>> = { FORCE_COLOR: "0", NO_COLOR: "1" }

/** Every test call in the test files, by callee, the most called first. */
const staticCountOf = Effect.fn("bench/measure/tests/static")(
  function*(files: ReadonlyArray<string>, dirs: ReadonlyArray<string>, pattern: RegExp) {
    const byCallee: Record<string, number> = {}
    let calls = 0
    for (const file of files) {
      for (const callee of (yield* parseFile(file)).calls) {
        byCallee[callee] = (byCallee[callee] ?? 0) + 1
        calls++
      }
    }
    return {
      files: files.length,
      calls,
      byCallee: Record.fromEntries(
        Array.sort(Record.toEntries(byCallee), Order.flip(Order.mapInput(Order.Number, ([, n]: [string, number]) => n)))
      ),
      method:
        `TypeScript AST: every call whose callee is \`it\` or \`test\`, or a property chain on one (it.effect, it.prop, it.each, test.skip, it.layer, ...), in files matching ${pattern.toString()} under ${
          Array.join(dirs, ", ")
        }. it.each(table)(...) counts once; it.layer(...)(...) counts as one call besides the tests inside.`
    }
  }
)

/** Vitest's JSON report: files, failed files, and its test counts. */
const vitestCounts = (j: Loose) => ({
  files: (j.testResults ?? []).length,
  failedFiles: (j.testResults ?? []).filter((r: Loose) => r.status === "failed").length,
  tests: j.numTotalTests,
  passed: j.numPassedTests,
  failed: j.numFailedTests,
  skipped: j.numPendingTests,
  todo: j.numTodoTests,
  success: j.success
})

/** The counts a test run's summary line on stdout gives, or null when it has none. */
const summaryCounts = (stdout: string) => {
  const m = /Tests\s+(?:(\d+) failed\s*\|\s*)?(?:(\d+) passed)?(?:\s*\|\s*(\d+) skipped)?/.exec(stdout)
  return m
    ? {
      failed: Number(m[1] ?? 0),
      passed: Number(m[2] ?? 0),
      skipped: Number(m[3] ?? 0),
      parsedFrom: "stdout summary line"
    }
    : null
}

/** The test script run in the scripts folder (vitest with its JSON reporter too), timed from spawn to exit. */
const runTests = Effect.fn("bench/measure/tests/run")(function*(s: Setup, scriptName: string, script: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const isVitest = /\bvitest\b/.test(script)
  const jsonOut = path.join(s.tmp, "vitest.json")
  const cmd = [
    "bun",
    "run",
    scriptName,
    ...(isVitest ? ["--reporter=default", "--reporter=json", `--outputFile.json=${jsonOut}`] : [])
  ]
  const ran = yield* Effect.promise(() => runTimed(cmd, { cwd: s.scriptsDir, env: COLORLESS }))
  yield* fs.writeFileString(path.join(s.tmp, "test.log"), ran.stdout + ran.stderr)
  const counts = isVitest && (yield* fs.exists(jsonOut))
    ? vitestCounts(yield* Json.read(jsonOut))
    : summaryCounts(ran.stdout)
  const duration = /Duration\s+([^\n]+)/.exec(ran.stdout)?.[1]
  const node = yield* sh(["node", "--version"], s.worktree)
  return {
    status: ran.code === 0 ? "passed" : "failed",
    command: Array.join(Array.take(cmd, 3), " ") + (isVitest ? " (+ JSON reporter)" : ""),
    runtime: "the script's own (vitest's bin runs under `node` from PATH: " + (String.trim(node.stdout) || "?") + ")",
    exitCode: ran.code,
    wallSeconds: round(ran.ms / 1000, 2),
    vitestDuration: duration === undefined ? null : String.trim(duration),
    counts,
    ...(ran.code === 0 ? {} : { tail: tail(ran.stdout + ran.stderr, 40) })
  }
})

export const measureTests = Effect.fn("bench/measure/tests")(function*(s: Setup) {
  const path = yield* Path.Path
  const dirs = s.config.tests?.dirs ?? ["test"]
  const pattern = new RegExp(s.config.tests?.pattern ?? "\\.(test|spec)\\.(ts|tsx|js|mjs)$")
  const files = Array.flatten(
    yield* Effect.forEach(
      dirs,
      (dir) => walkSorted(path.join(s.worktree, dir), (file) => pattern.test(file)),
      { concurrency: 1 }
    )
  )
  const staticCount = yield* staticCountOf(files, dirs, pattern)
  const scriptName = s.config.tests?.script ?? "test"
  // `bun run` runs the script of the package.json in scriptsDir, so that is the script read here.
  const pkg = (yield* Json.read(path.join(s.scriptsDir, "package.json"))) as Package
  const script = pkg.scripts?.[scriptName]
  if (script === undefined) {
    return { status: "ok", static: staticCount, run: { status: "unsupported", reason: `no ${scriptName} script` } }
  }
  return { status: "ok", static: staticCount, run: yield* runTests(s, scriptName, script) }
})
