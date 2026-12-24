/**
 * `bun run ready`: every gate, each stage timed. A change merges only when this passes.
 *
 *   bun bench/ready.ts [--only types,lint,...] [--fast] [--since <ref>] [--bail] [--workers <n>]
 *
 * Stages:
 *   types     the Effect-patched tsc on every project, a few at a time. The patch puts Effect's diagnostics in tsc's exit
 *             code (tsconfig.base.json: an Effect warning or error fails it), so the stage first checks that tsc is the
 *             patched one (`bun install` patches it: the root's prepare runs `effect-tsgo patch`)
 *   lint      oxlint, Effect-patched and type-aware (`effect-tsgo oxlint`; warnings fail), and `dprint check`
 *   tests     vitest (under Node, DECISIONS 10's lead default): the package's tests, the bench's, the docs'
 *             and the examples'
 *   laws      vitest: the laws every type passes
 *   gone      vitest: today's removed paths stay removed
 *   pure      bench/gates/pure.ts
 *   pinned    bench/gates/pinned.ts: each type test's @ts-expect-error names its codes, and the line fails with them
 *   curation  bench/audit/curation-diff.ts: every package's exports match specs/curation/01..05.md
 *   build     bench/build.ts: every package's dist/, once, for packed
 *   packed    bench/gates/packed.ts (check-packed) on that build
 *
 * The stages run side by side, each reported as it ends. tests, laws and gone are one vitest run, so their files share
 * one pool of workers; each stage is the files of its projects. build waits for lint (lint's import rules read a
 * package through its dist/), and packed for build. A stage left out of --only is not run; packed brings build with it.
 * The API reports are no stage: `bun run api` writes them to review the public surface (bench/api.ts).
 *
 * --fast is the loop before a commit: every stage but build and packed (a change to what a package ships still needs
 * the whole run before it merges). --since <ref> runs only the test files that the changes since <ref> reach (vitest's
 * --changed). --bail stops every stage at the first failure. --workers <n> caps vitest's workers (READY_WORKERS in the
 * environment does the same): lanes that gate side by side on one machine set it, or their fork pools swap.
 */
import * as Array from "effect/Array"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { flag, hasFlag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Proc from "./lib/proc.ts"
import { folders, plain, ROOT } from "./lib/workspace.ts"

const STAGES = ["types", "lint", "tests", "laws", "gone", "pure", "pinned", "curation", "build", "packed"] as const
type Stage = (typeof STAGES)[number]
const isStage = (name: string): name is Stage => Array.some(STAGES, (stage) => stage === name)
const listed = flag("--only")
const only = listed === undefined ? undefined : Array.map(String.split(listed, ","), String.trim)
const fast = hasFlag("--fast")
const since = flag("--since")
const bail = hasFlag("--bail")
/** The cap on vitest's workers, from --workers or READY_WORKERS; none leaves vitest its default. */
const workers = Config.option(Config.Int("READY_WORKERS")).pipe(
  Effect.map((env) =>
    Option.orElse(Option.fromUndefinedOr(flag("--workers")), () => Option.map(env, globalThis.String))
  ),
  Effect.orDie
)
const bun = process.execPath

/** The stages --fast leaves out: they build every package and check its tarball. */
const SHIPPING: ReadonlyArray<Stage> = ["build", "packed"]

/** How many projects tsc checks at once: each tsc checks on several threads of its own. */
const TYPES_AT_ONCE = 4

/** --only named a stage that is not one of STAGES. */
class UnknownStage
  extends Schema.TaggedError<UnknownStage, { readonly "~effect-diagram/bench/UnknownStage": unique symbol }>()(
    "UnknownStage",
    {
      stage: Schema.String
    }
  )
{
  override get message(): string {
    return `unknown stage ${this.stage}: one of ${Array.join(STAGES, ", ")}`
  }
}

/** A stage failed under --bail: the others stop. */
class Bailed
  extends Schema.TaggedError<Bailed, { readonly "~effect-diagram/bench/Bailed": unique symbol }>()("Bailed", {
    stage: Schema.String
  })
{
  override get message(): string {
    return `${this.stage} failed`
  }
}

/** One command of a stage, run to its end: whether it passed, its seconds, and its output, plain and trimmed. */
interface Ran {
  readonly ok: boolean
  readonly seconds: number
  readonly text: string
}

/** A command of a stage, by name, and how it ran. */
interface Part {
  readonly name: string
  readonly ran: Ran
}

/** A stage that ended: whether it passed, and its seconds. */
interface Done {
  readonly stage: Stage
  readonly ok: boolean
  readonly seconds: number
}

/** A command run in the repository with no colours, timed from its spawn to its exit. */
const run = Effect.fnUntraced(function*(cmd: Array.NonEmptyReadonlyArray<string>) {
  const [took, ran] = yield* Effect.timed(Proc.run(cmd, { cwd: ROOT, env: { NO_COLOR: "1", FORCE_COLOR: "0" } }))
  return {
    ok: ran.code === 0,
    seconds: Duration.toMillis(took) / 1000,
    text: String.trim(plain(`${ran.stdout}${ran.stderr}`))
  } satisfies Ran
})

/** A part of a stage: one command, by name. */
const part = (name: string, cmd: Array.NonEmptyReadonlyArray<string>) =>
  Effect.map(run(cmd), (ran): Part => ({ name, ran }))

/** A part that did not run, failed, saying why. */
const notRun = (name: string, why: string): Part => ({ name, ran: { ok: false, seconds: 0, text: why } })

/**
 * Every TypeScript project: each package with its tests, the bench, the root, each app with its tests and bins
 * (apps/docs, apps/cli), and each example with its tests (examples/parcel). Only folders count, so a stray file under
 * packages/, apps/ or examples/ (macOS's .DS_Store) is never read as one. A project with no inputs yet is skipped.
 */
const projects = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const found = ["tsconfig.json", "bench/tsconfig.json"]
  const places = [
    ["packages", ["tsconfig.json", "test/tsconfig.json", "bin/tsconfig.json"]],
    ["apps", ["tsconfig.json", "test/tsconfig.json", "bin/tsconfig.json"]],
    ["examples", ["tsconfig.json", "test/tsconfig.json"]]
  ] as const
  for (const [place, rels] of places) {
    for (const folder of yield* folders(path.join(ROOT, place))) {
      for (const rel of rels) {
        if (yield* fs.exists(path.join(ROOT, place, folder, rel))) found.push(`${place}/${folder}/${rel}`)
      }
    }
  }
  return found
})

/** Whether a folder holds a test file, of those `keep` takes (by its path inside the folder). */
const hasTests = Effect.fnUntraced(function*(dir: string, keep: (file: string) => boolean = () => true) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const full = path.join(ROOT, dir)
  if (!(yield* fs.exists(full))) return false
  return Array.some(
    yield* fs.readDirectory(full, { recursive: true }),
    (file) => String.endsWith(file, ".test.ts") && keep(file)
  )
})

/** The stages vitest runs, as one run. */
const VITEST = ["tests", "laws", "gone"] as const
type VitestStage = (typeof VITEST)[number]

/** Each vitest stage's projects (vitest.config.ts), and where the files of the laws' and gone's projects are. */
const PROJECTS: Record<VitestStage, ReadonlyArray<string>> = {
  tests: ["effect-diagram", "cli", "bench", "docs", "examples"],
  laws: ["laws"],
  gone: ["gone"]
}
const LAWS = "packages/effect-diagram/test/laws/"
const GONE = "bench/test/gone.test.ts"

/** The vitest stage a test file belongs to, by its path from the root. */
const stageOf = (file: string): VitestStage => String.startsWith(file, LAWS) ? "laws" : file === GONE ? "gone" : "tests"

/** What vitest's JSON reporter says of each test file. */
const VitestReport = Schema.fromJsonString(Schema.Struct({
  testResults: Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String }))
}))
const decodeVitestReport = Schema.decodeEffect(VitestReport)

/**
 * The vitest stages asked for, as one vitest run: each stage's part says how many of its files ran and which failed.
 * A failure outside every file (vitest's own, an unhandled error) fails every stage of the run.
 */
const vitest = Effect.fnUntraced(function*(stages: Array.NonEmptyReadonlyArray<VitestStage>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const empty: Record<VitestStage, boolean> = {
    tests: !(yield* hasTests("packages/effect-diagram/test", (file) => !String.startsWith(file, "laws/"))),
    laws: !(yield* hasTests("packages/effect-diagram/test/laws")),
    gone: false
  }
  // Under --since a stage may have no file the changes reach.
  const allowEmpty = since !== undefined || Array.every(stages, (stage) => empty[stage])
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "ed-ready-" })
  const json = path.join(dir, "vitest.json")
  const ran = yield* run([
    path.join(ROOT, "node_modules/.bin/vitest"),
    "run",
    ...Array.flatMap(stages, (stage) => Array.flatMap(PROJECTS[stage], (project) => ["--project", project])),
    ...(allowEmpty ? ["--passWithNoTests"] : []),
    ...(since === undefined ? [] : ["--changed", since]),
    ...Option.match(yield* workers, { onNone: () => [], onSome: (n) => [`--maxWorkers=${n}`] }),
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${json}`
  ])
  const files = (yield* fs.exists(json))
    ? Array.map((yield* decodeVitestReport(yield* fs.readFileString(json))).testResults, (f) => ({
      file: path.relative(ROOT, f.name),
      passed: f.status === "passed"
    }))
    : []
  // A failed run with no failed file failed outside them all, and so fails every stage; else a stage fails by its own.
  const outside = !ran.ok && Array.every(files, (f) => f.passed)
  return Array.map(stages, (stage) => {
    const own = Array.filter(files, (f) => stageOf(f.file) === stage)
    const failed = Array.map(Array.filter(own, (f) => !f.passed), (f) => f.file)
    const ok = !outside && failed.length === 0 && (own.length > 0 || allowEmpty || empty[stage])
    const name = `vitest ${Array.join(PROJECTS[stage], ", ")}: ${own.length} files${
      failed.length === 0 ? "" : `, ${failed.length} failed (${Array.join(failed, ", ")})`
    }`
    return [stage, [{ name, ran: { ...ran, ok, text: ok ? "" : ran.text } }]] as const
  })
}, Effect.scoped)

/** Each stage but the vitest ones: its parts, run in turn when the stage runs. */
const steps = (path: Path.Path) => {
  const bin = (name: string): string => path.join(ROOT, "node_modules/.bin", name)
  const types = Effect.gen(function*() {
    const version = yield* run([bun, "--bun", bin("tsc"), "--version"])
    if (!String.includes(version.text, "+effect-tsgo.")) {
      return [
        notRun(
          `tsc is the Effect-patched one (${version.text})`,
          "tsc is not Effect-patched, so an Effect diagnostic would not fail it: run `bun install`, whose prepare runs `effect-tsgo patch`"
        )
      ]
    }
    return yield* Effect.forEach(
      yield* projects,
      (project) =>
        Effect.map(
          run([bun, "--bun", bin("tsc"), "-p", project]),
          (ran): Part =>
            !ran.ok && String.includes(ran.text, "TS18003")
              ? { name: `tsc ${project} (no inputs yet, skipped)`, ran: { ...ran, ok: true, text: "" } }
              : { name: `tsc ${project}`, ran }
        ),
      { concurrency: TYPES_AT_ONCE }
    )
  })
  return {
    types,
    lint: Effect.all([
      part("effect-tsgo oxlint --type-aware", [
        bun,
        "--bun",
        bin("effect-tsgo"),
        "oxlint",
        "--type-aware",
        "--deny-warnings"
      ]),
      part("dprint check", [bun, "--bun", bin("dprint"), "check"])
    ], { concurrency: 2 }),
    pure: Effect.map(part("bench/gates/pure.ts", [bun, "bench/gates/pure.ts"]), Array.of),
    pinned: Effect.map(part("bench/gates/pinned.ts", [bun, "bench/gates/pinned.ts"]), Array.of),
    curation: Effect.map(part("bench/audit/curation-diff.ts", [bun, "bench/audit/curation-diff.ts"]), Array.of),
    build: Effect.map(part("bench/build.ts", [bun, "bench/build.ts"]), Array.of),
    packed: Effect.map(part("bench/gates/packed.ts --built", [bun, "bench/gates/packed.ts", "--built"]), Array.of)
  } satisfies Record<Exclude<Stage, VitestStage>, Effect.Effect<ReadonlyArray<Part>, unknown, unknown>>
}

/** A stage's lines, as one text: its own, then one per part, with the last 40 lines of a part that failed. */
const report = (stage: Stage, ok: boolean, seconds: number, parts: ReadonlyArray<Part>): string =>
  Array.join(
    [
      `${ok ? "ok  " : "FAIL"} ${String.padEnd(stage, 8)} ${String.padStart(seconds.toFixed(2), 6)} s`,
      ...Array.flatMap(parts, ({ name, ran }) => {
        const last = Option.getOrElse(
          Array.last(Array.filter(String.split(ran.text, "\n"), (line) => String.trim(line) !== "")),
          () => ""
        )
        return [
          `       ${ran.ok ? "ok  " : "FAIL"} ${String.padStart(ran.seconds.toFixed(2), 6)} s  ${name}${
            ran.ok && last !== "" ? `: ${String.slice(last, 0, 140)}` : ""
          }`,
          ...(ran.ok
            ? []
            : Array.map(Array.takeRight(String.split(ran.text, "\n"), 40), (line) => `         | ${line}`))
        ]
      })
    ],
    "\n"
  )

/** The stages to run: --only's, else all (all but build and packed under --fast); packed needs build. */
const chosen = (stage: Stage): boolean => {
  const asked = (s: Stage) => only !== undefined ? Array.contains(only, s) : !(fast && Array.contains(SHIPPING, s))
  return asked(stage) || (stage === "build" && asked("packed"))
}

/**
 * Every stage chosen, side by side: the vitest run, types, pure then pinned then curation, and lint then build and packed,
 * each stage reported as it ends and kept in `done`. packed does not run on a failed build.
 */
const stages = (done: Ref.Ref<ReadonlyArray<Done>>) =>
  Effect.gen(function*() {
    const each = steps(yield* Path.Path)
    const finish = Effect.fnUntraced(function*(stage: Stage, seconds: number, parts: ReadonlyArray<Part>) {
      const ok = Array.every(parts, (p) => p.ran.ok)
      yield* Ref.update(done, Array.append({ stage, ok, seconds }))
      yield* Console.log(report(stage, ok, seconds, parts))
      if (!ok && bail) return yield* new Bailed({ stage })
      return ok
    })
    const timed = Effect.fnUntraced(function*(stage: Exclude<Stage, VitestStage>) {
      const [took, parts] = yield* Effect.timed(each[stage])
      return yield* finish(stage, Duration.toMillis(took) / 1000, parts)
    })
    const vitestStages = Array.filter(VITEST, chosen)
    const tested = Array.isReadonlyArrayNonEmpty(vitestStages)
      ? Effect.gen(function*() {
        const [took, results] = yield* Effect.timed(vitest(vitestStages))
        for (const [stage, parts] of results) yield* finish(stage, Duration.toMillis(took) / 1000, parts)
      })
      : Effect.void
    const shipped = Effect.gen(function*() {
      if (chosen("lint")) yield* timed("lint")
      const built = chosen("build") ? yield* timed("build") : true
      if (chosen("packed")) {
        if (built) yield* timed("packed")
        else yield* finish("packed", 0, [notRun("bench/gates/packed.ts", "not run: the build failed")])
      }
    })
    yield* Effect.all([
      tested,
      chosen("types") ? timed("types") : Effect.void,
      Effect.gen(function*() {
        if (chosen("pure")) yield* timed("pure")
        if (chosen("pinned")) yield* timed("pinned")
        if (chosen("curation")) yield* timed("curation")
      }),
      shipped
    ], { concurrency: 4, discard: true })
  })

Host.main(Effect.gen(function*() {
  for (const name of only ?? []) {
    if (!isStage(name)) return yield* new UnknownStage({ stage: name })
  }
  const done = yield* Ref.make<ReadonlyArray<Done>>([])
  const [took] = yield* Effect.timed(stages(done).pipe(Effect.catchTag("Bailed", () => Effect.void)))
  const ended = yield* Ref.get(done)
  const summary = Array.flatMap(STAGES, (stage) => Array.filter(ended, (d) => d.stage === stage))
  const failed = Array.filter(summary, (s) => !s.ok)
  const left = Array.filter(STAGES, (stage) => !chosen(stage))
  // Under --bail, the stages a failure stopped before they ended.
  const stopped = Array.filter(STAGES, (stage) => chosen(stage) && !Array.some(ended, (d) => d.stage === stage))
  const verdict = failed.length === 0 ? "ok" : `FAIL (${Array.join(Array.map(failed, (s) => s.stage), ", ")})`
  yield* Console.log(
    `ready: ${verdict} in ${(Duration.toMillis(took) / 1000).toFixed(1)} s (${
      Array.join(Array.map(summary, (s) => `${s.stage} ${s.seconds.toFixed(1)}`), ", ")
    })${stopped.length === 0 ? "" : `; stopped: ${Array.join(stopped, ", ")}`}${
      left.length === 0 ? "" : `; not run: ${Array.join(left, ", ")}`
    }${since === undefined ? "" : `; tests since ${since}`}`
  )
  if (failed.length > 0) return yield* new Host.Stop({ code: 1 })
}))
