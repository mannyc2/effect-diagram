/**
 * `bun run ready`: every gate, each stage timed. A change merges only when this passes.
 *
 *   bun bench/ready.ts [--only types,lint,...] [--bail]
 *
 * Stages, in order:
 *   types   the Effect-patched tsc on every project, then `effect-tsgo diagnostics --strict` (Effect warnings fail)
 *   lint    oxlint, Effect-patched and type-aware (`effect-tsgo oxlint`; warnings fail), and `dprint check`
 *   tests   vitest (under Node, DECISIONS 10's lead default): the package's tests, the bench's, the docs'
 *           and the examples'
 *   laws    vitest: the laws every type passes
 *   gone    vitest: today's removed paths stay removed
 *   pure    bench/gates/pure.ts        api    bench/gates/api.ts
 *   packed  bench/gates/packed.ts (check-packed)
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { flag, hasFlag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Proc from "./lib/proc.ts"
import { plain, ROOT } from "./lib/workspace.ts"

const STAGES = ["types", "lint", "tests", "laws", "gone", "pure", "api", "packed"] as const
type Stage = (typeof STAGES)[number]
const isStage = (name: string): name is Stage => Array.some(STAGES, (stage) => stage === name)
const listed = flag("--only")
const only = listed === undefined ? undefined : Array.map(String.split(listed, ","), String.trim)
const bail = hasFlag("--bail")
const bun = process.execPath

/** --only named a stage that is not one of STAGES. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
class UnknownStage extends Schema.TaggedError<UnknownStage>()("UnknownStage", {
  stage: Schema.String
}) {
  override get message(): string {
    return `unknown stage ${this.stage}: one of ${Array.join(STAGES, ", ")}`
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

/**
 * Every TypeScript project: each package, its tests, the bench, the root, each app (apps/docs), and each example with
 * its tests (examples/parcel). A project with no inputs yet is skipped.
 */
const projects = Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const found = ["tsconfig.json", "bench/tsconfig.json"]
  for (const pkg of Array.sort(yield* fs.readDirectory(path.join(ROOT, "packages")), String.Order)) {
    for (const rel of ["tsconfig.json", "test/tsconfig.json", "bin/tsconfig.json"]) {
      if (yield* fs.exists(path.join(ROOT, "packages", pkg, rel))) found.push(`packages/${pkg}/${rel}`)
    }
  }
  const apps = path.join(ROOT, "apps")
  const each = (yield* fs.exists(apps)) ? Array.sort(yield* fs.readDirectory(apps), String.Order) : []
  for (const app of each) {
    if (yield* fs.exists(path.join(apps, app, "tsconfig.json"))) found.push(`apps/${app}/tsconfig.json`)
  }
  const examples = path.join(ROOT, "examples")
  const shown = (yield* fs.exists(examples)) ? Array.sort(yield* fs.readDirectory(examples), String.Order) : []
  for (const example of shown) {
    for (const rel of ["tsconfig.json", "test/tsconfig.json"]) {
      if (yield* fs.exists(path.join(examples, example, rel))) found.push(`examples/${example}/${rel}`)
    }
  }
  return found
})

/** Whether a folder holds a test file, of those `keep` takes (by its path inside the folder). */
const hasTests = Effect.fnUntraced(function*(dir: string, keep: (file: string) => boolean = () => true) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const full = path.join(ROOT, dir)
  if (!(yield* fs.exists(full))) return false
  return Array.some(
    yield* fs.readDirectory(full, { recursive: true }),
    (file) => String.endsWith(file, ".test.ts") && keep(file)
  )
})

/** Each stage's parts, run in turn when the stage runs. */
const steps = (path: Path.Path) => {
  const bin = (name: string): string => path.join(ROOT, "node_modules/.bin", name)
  const vitest = (name: string, projectNames: ReadonlyArray<string>, allowEmpty: boolean) =>
    Effect.map(
      part(name, [
        bin("vitest"),
        "run",
        ...Array.flatMap(projectNames, (project) => ["--project", project]),
        ...(allowEmpty ? ["--passWithNoTests"] : [])
      ]),
      Array.of
    )
  const types = Effect.gen(function*() {
    const out: Array<Part> = []
    for (const project of yield* projects) {
      const ran = yield* run([bun, "--bun", bin("tsc"), "-p", project])
      if (!ran.ok && String.includes(ran.text, "TS18003")) {
        out.push({ name: `tsc ${project} (no inputs yet, skipped)`, ran: { ...ran, ok: true, text: "" } })
        continue
      }
      out.push({ name: `tsc ${project}`, ran })
      out.push(
        yield* part(`effect-tsgo diagnostics ${project}`, [
          bun,
          "--bun",
          bin("effect-tsgo"),
          "diagnostics",
          "--project",
          path.join(ROOT, project),
          "--format",
          "text",
          "--strict"
        ])
      )
    }
    return out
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
    ], { concurrency: 1 }),
    tests: Effect.flatMap(
      hasTests("packages/effect-diagram/test", (file) => !String.startsWith(file, "laws/")),
      (has) =>
        vitest(
          "vitest effect-diagram, cli, bench, docs, examples",
          ["effect-diagram", "cli", "bench", "docs", "examples"],
          !has
        )
    ),
    laws: Effect.flatMap(hasTests("packages/effect-diagram/test/laws"), (has) => vitest("vitest laws", ["laws"], !has)),
    gone: vitest("vitest gone", ["gone"], false),
    pure: Effect.map(part("bench/gates/pure.ts", [bun, "bench/gates/pure.ts"]), Array.of),
    api: Effect.map(part("bench/gates/api.ts", [bun, "bench/gates/api.ts"]), Array.of),
    packed: Effect.map(part("bench/gates/packed.ts", [bun, "bench/gates/packed.ts"]), Array.of)
  } satisfies Record<Stage, Effect.Effect<ReadonlyArray<Part>, unknown, unknown>>
}

/** A stage's lines: its own, then one per part, with the last 40 lines of a part that failed. */
const report = Effect.fnUntraced(function*(stage: Stage, ok: boolean, seconds: number, parts: ReadonlyArray<Part>) {
  yield* Console.log(`${ok ? "ok  " : "FAIL"} ${String.padEnd(stage, 7)} ${String.padStart(seconds.toFixed(2), 6)} s`)
  for (const { name, ran } of parts) {
    const last = Option.getOrElse(
      Array.last(Array.filter(String.split(ran.text, "\n"), (line) => String.trim(line) !== "")),
      () => ""
    )
    yield* Console.log(
      `       ${ran.ok ? "ok  " : "FAIL"} ${String.padStart(ran.seconds.toFixed(2), 6)} s  ${name}${
        ran.ok && last !== "" ? `: ${String.slice(last, 0, 140)}` : ""
      }`
    )
    if (!ran.ok) {
      yield* Console.log(
        Array.join(Array.map(Array.takeRight(String.split(ran.text, "\n"), 40), (line) => `         | ${line}`), "\n")
      )
    }
  }
})

/** The stages --only asks for (all by default), in STAGES' order, each reported as it ends; --bail stops at a failure. */
const stages = Effect.gen(function*() {
  const each = steps(yield* Path.Path)
  const summary: Array<{ readonly stage: Stage; readonly ok: boolean; readonly seconds: number }> = []
  for (const stage of STAGES) {
    if (only !== undefined && !Array.contains(only, stage)) continue
    const [took, parts] = yield* Effect.timed(each[stage])
    const ok = Array.every(parts, (p) => p.ran.ok)
    const seconds = Duration.toMillis(took) / 1000
    summary.push({ stage, ok, seconds })
    yield* report(stage, ok, seconds, parts)
    if (!ok && bail) break
  }
  return summary
})

Host.main(Effect.gen(function*() {
  for (const name of only ?? []) {
    if (!isStage(name)) return yield* new UnknownStage({ stage: name })
  }
  const [took, summary] = yield* Effect.timed(stages)
  const failed = Array.filter(summary, (s) => !s.ok)
  const verdict = failed.length === 0 ? "ok" : `FAIL (${Array.join(Array.map(failed, (s) => s.stage), ", ")})`
  yield* Console.log(
    `ready: ${verdict} in ${(Duration.toMillis(took) / 1000).toFixed(1)} s (${
      Array.join(Array.map(summary, (s) => `${s.stage} ${s.seconds.toFixed(1)}`), ", ")
    })`
  )
  if (failed.length > 0) return yield* new Host.Stop({ code: 1 })
}))
