/**
 * The vitest runs of `bun run mutate` (bench/mutate.ts), under Node as `bun run test` runs vitest. Each run has its own
 * folder in the scratch folder, with a config that calls bench/lib/mutate-vitest.ts's `mutantConfig`: a mutant is
 * served through vite's `load` hook and never written into the workspace. The folder is acquired and released
 * (`staged`), so it goes when its run ends, fails or is interrupted, and an interrupted run's processes go with it
 * (the child leads its own process group, which the spawner kills).
 *
 * The clean run runs every test file, or those asked for, once with each module's statements and one-line arrows
 * counted (bench/lib/mutate-cover.ts): it gives each passing file's time and, for each place counted, the files that
 * ran it. A mutant's run is the passing files that ran its place, quickest first, ended by the first failure or by a
 * timeout three times the estimate of its clean run. A mutant that timed out runs once more when the others are done,
 * alone and with three times that timeout (`outcomes`): what else the machine does can slow a run as much as a mutant.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Json from "./json.ts"
import { apply, type Mutant } from "./mutants.ts"
import type { Setup } from "./mutate-vitest.ts"
import { codeOf } from "./proc.ts"
import { ROOT } from "./workspace.ts"

/** What became of a mutant. */
export type Status = "killed" | "survived" | "timeout" | "no-test" | "error"

/** Vitest's start-up, which a run's estimate adds to its files' time. */
const STARTUP_MS = 10_000

/** No mutant's run times out before this. */
const LEAST_TIMEOUT_MS = 30_000

/** How many times its timeout a mutant gets when it runs again. */
const PATIENCE = 3

/** What vitest's JSON reporter says of a run's files. */
const Report = Schema.fromJsonString(Schema.Struct({
  success: Schema.Boolean,
  testResults: Schema.Array(Schema.Struct({
    name: Schema.String,
    status: Schema.String,
    startTime: Schema.Finite,
    endTime: Schema.Finite
  }))
}))
const decodeReport = Schema.decodeEffect(Report)

/** One test file's hits, as bench/lib/mutate-setup.ts writes them. */
const Hits = Schema.fromJsonString(Schema.Struct({
  test: Schema.String,
  hits: Schema.Record(Schema.String, Schema.Array(Schema.Int))
}))
const decodeHits = Schema.decodeEffect(Hits)

/** The run's config: the workspace's, made by `mutantConfig` from this setup. */
const configText = Effect.fn("bench/mutate-run/configText")(function*(setup: Setup) {
  const factory = yield* Json.line(`${ROOT}/bench/lib/mutate-vitest.ts`)
  return `import { mutantConfig } from ${factory}\nexport default mutantConfig(${yield* Json.line(setup)})\n`
})

/**
 * A run's folder, `name` under `scratch`, holding its config: removed when the scope closes, however it closes. The
 * folder is the only place a mutant's text is written.
 */
export const staged = Effect.fn("bench/mutate-run/staged")(
  function*(scratch: string, name: string, setup: (dir: string) => Setup) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = path.join(scratch, name)
    return yield* Effect.acquireRelease(
      Effect.gen(function*() {
        yield* fs.makeDirectory(dir, { recursive: true })
        yield* fs.writeFileString(path.join(dir, "vitest.config.mts"), yield* configText(setup(dir)))
        return dir
      }),
      () => Effect.ignore(fs.remove(dir, { recursive: true }))
    )
  }
)

/** A finished vitest run: its exit code, its report when it wrote one, and its wall time. */
interface Vitest {
  readonly code: number
  readonly report: Option.Option<Schema.Schema.Type<typeof Report>>
  readonly ms: number
}

/** Vitest run on `files` (every test file when none) with the config in `dir`, on at most `threads` workers. */
const vitest = Effect.fn("bench/mutate-run/vitest")(
  function*(dir: string, files: ReadonlyArray<string>, threads: number) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const report = path.join(dir, "report.json")
    const [took, code] = yield* Effect.timed(Effect.scoped(Effect.gen(function*() {
      const child = yield* spawner.spawn(ChildProcess.make(path.join(ROOT, "node_modules/.bin/vitest"), [
        "run",
        "--config",
        path.join(dir, "vitest.config.mts"),
        "--reporter=json",
        `--outputFile.json=${report}`,
        `--maxWorkers=${threads}`,
        ...files
      ], {
        cwd: ROOT,
        extendEnv: true,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        forceKillAfter: Duration.seconds(5)
      }))
      yield* Effect.all([Stream.runDrain(child.stdout), Stream.runDrain(child.stderr)], { concurrency: 2 })
      return codeOf(yield* child.exitStatus)
    })))
    const found = (yield* fs.exists(report))
      ? Option.some(yield* decodeReport(yield* fs.readFileString(report)))
      : Option.none()
    return { code, report: found, ms: Duration.toMillis(took) } satisfies Vitest
  }
)

/** The clean run: each passing file's time, the failing files, and for each place in a module the files that ran it. */
export interface Clean {
  /** Each passing test file (absolute path) and its time, in ms. */
  readonly passed: ReadonlyMap<string, number>
  readonly failed: ReadonlyArray<string>
  /** Module path (from the root), then where a place starts, then the test files (absolute paths) that ran it. */
  readonly covers: ReadonlyMap<string, ReadonlyMap<number, ReadonlyArray<string>>>
}

const covered = (all: ReadonlyArray<Schema.Schema.Type<typeof Hits>>): Clean["covers"] => {
  const covers = new Map<string, Map<number, Array<string>>>()
  for (const { test, hits } of all) {
    for (const [module, starts] of Record.toEntries(hits)) {
      const own = covers.get(module) ?? new Map<number, Array<string>>()
      covers.set(module, own)
      for (const start of starts) own.set(start, Array.append(own.get(start) ?? [], test))
    }
  }
  return covers
}

/**
 * Runs the test files whose path holds one of `only` (every one when it is empty) once with each place's hits counted,
 * on at most `threads` workers.
 */
export const cleanRun = Effect.fn("bench/mutate-run/cleanRun")(function*(
  scratch: string,
  threads: number,
  only: ReadonlyArray<string>
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const hits = path.join(scratch, "hits")
  yield* fs.makeDirectory(hits, { recursive: true })
  const ran = yield* Effect.scoped(Effect.flatMap(
    staged(
      scratch,
      "clean",
      (dir) => ({ root: ROOT, mutant: null, hits, order: [], cacheDir: path.join(dir, "vite") })
    ),
    (dir) => vitest(dir, only, threads)
  ))
  const report = yield* Option.match(ran.report, {
    onNone: () => {
      const kept = only.length === 0 ? "" : `, kept to ${Array.join(only, ", ")}`
      return Effect.die(new Error(`the clean run wrote no report (vitest exited ${ran.code}${kept})`))
    },
    onSome: Effect.succeed
  })
  const passing = Array.filter(report.testResults, (t) => t.status === "passed")
  const failing = Array.filter(report.testResults, (t) => t.status !== "passed")
  const all = yield* Effect.forEach(
    yield* fs.readDirectory(hits),
    (name) => Effect.flatMap(fs.readFileString(path.join(hits, name)), decodeHits),
    { concurrency: 8 }
  )
  return {
    passed: new Map(Array.map(passing, (t) => [t.name, t.endTime - t.startTime] as const)),
    failed: Array.map(failing, (t) => t.name),
    covers: covered(all)
  } satisfies Clean
})

/** The parts of `only` that are in no path of `files`: a mistyped one would score fewer tests than were asked for. */
export const unmatched = (only: ReadonlyArray<string>, files: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.filter(only, (part) => !Array.some(files, (file) => String.includes(file, part)))

/** A mutant's test files: the passing files that ran its place, quickest first. */
export const testsOf = (clean: Clean, m: Mutant): ReadonlyArray<string> => {
  const ran = Option.getOrElse(
    Option.fromUndefinedOr(clean.covers.get(m.file)?.get(m.place)),
    () => Array.empty<string>()
  )
  const timed = Array.getSomes(
    Array.map(ran, (file) => Option.map(Option.fromUndefinedOr(clean.passed.get(file)), (ms) => [file, ms] as const))
  )
  return Array.map(
    Array.sort(timed, Order.mapInput(Order.Number, ([, ms]: readonly [string, number]) => ms)),
    ([file]) => file
  )
}

/** Three times the estimate of the files' clean run on `threads` workers: start-up, then the longer of the longest file and their share each. */
export const timeoutOf = (clean: Clean, files: ReadonlyArray<string>, threads: number): number => {
  const times = Array.map(files, (file) => clean.passed.get(file) ?? 0)
  const estimate = STARTUP_MS +
    Math.max(Array.reduce(times, 0, Math.max), Number.sumAll(times) / threads)
  return Math.max(LEAST_TIMEOUT_MS, 3 * estimate)
}

/** What became of one mutant's run, its time, and the first failing file's path when it was killed. */
export interface Outcome {
  readonly status: Status
  readonly ms: number
  readonly tests: number
  readonly killedBy?: string | undefined
}

/**
 * The status of a finished run: survived when all of it passed, killed on a failing file. A run that failed with no
 * failing file (it found none, or something threw outside them) says nothing of the mutant.
 */
export const statusOf = (ran: Vitest): Outcome => {
  const base = { ms: ran.ms, tests: 0 }
  const failed = Option.flatMap(
    ran.report,
    (report) => Array.findFirst(report.testResults, (t) => t.status === "failed")
  )
  if (Option.isSome(failed)) {
    return { ...base, status: "killed", killedBy: String.slice(failed.value.name, ROOT.length + 1) }
  }
  const passed = ran.code === 0 && Option.exists(ran.report, (report) => report.success)
  return { ...base, status: passed ? "survived" : "error" }
}

/**
 * Runs one mutant (the `index`th) of `text` on its test files, on at most `threads` workers, for `patience` times its
 * timeout.
 */
export const runMutant = Effect.fn("bench/mutate-run/runMutant")(
  function*(
    scratch: string,
    index: number,
    m: Mutant,
    text: string,
    clean: Clean,
    threads: number,
    patience: number
  ) {
    const path = yield* Path.Path
    const tests = testsOf(clean, m)
    if (!Array.isReadonlyArrayNonEmpty(tests)) return { status: "no-test", ms: 0, tests: 0 } satisfies Outcome
    const timeout = patience * timeoutOf(clean, tests, threads)
    const setup = (dir: string): Setup => ({
      root: ROOT,
      mutant: { target: path.join(ROOT, m.file), source: apply(text, m) },
      hits: null,
      order: tests,
      cacheDir: path.join(dir, "vite")
    })
    const ran = yield* Effect.scoped(Effect.flatMap(
      staged(scratch, `mutant-${index}`, setup),
      (dir) => Effect.timeoutOption(vitest(dir, tests, threads), Duration.millis(timeout))
    ))
    return Option.match(ran, {
      onNone: () => ({ status: "timeout", ms: timeout, tests: tests.length }) satisfies Outcome,
      onSome: (done) => ({ ...statusOf(done), tests: tests.length })
    })
  }
)

/**
 * What became of each item: `run` on `workers` items at a time, then again, one at a time and with more patience, on
 * each that timed out. So a timeout is a mutant that does not end, and not a machine that was busy. The time of one
 * that ran twice is that of both runs.
 */
export const outcomes = Effect.fn("bench/mutate-run/outcomes")(function*<A, B extends Outcome, E, R>(
  items: ReadonlyArray<A>,
  run: (item: A, index: number, patience: number) => Effect.Effect<B, E, R>,
  workers: number
) {
  const first = yield* Effect.forEach(
    items,
    (item, i) => Effect.map(run(item, i, 1), (outcome) => [item, outcome] as const),
    { concurrency: workers }
  )
  return yield* Effect.forEach(
    first,
    ([item, outcome], i) =>
      outcome.status === "timeout"
        ? Effect.map(run(item, i, PATIENCE), (again) => ({ ...again, ms: outcome.ms + again.ms }))
        : Effect.succeed(outcome),
    { concurrency: 1 }
  )
})
