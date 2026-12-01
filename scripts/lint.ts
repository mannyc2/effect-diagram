/**
 * The lint gate: `bun run lint`. It runs oxlint once for each config in `lint-counts.json`, and holds each to
 * what that file keeps for it: how many rules ran, and each rule's findings.
 *
 * - `.oxlintrc.json` has the plain rules, on a length, on a cast and such.
 * - `.oxlintrc.imports.json` says which folder of src may import which, and that no modules import each other.
 * - `.oxlintrc.effect.json` has every rule `@effect/tsgo` writes for Effect, but three, which it says. They
 *   read types, through a linter the package patches in place, so the patch runs first.
 *
 * A rule with more findings than are kept fails, and the new ones are mended. A rule with fewer fails too until
 * its count is lowered, so what a mend saves can't be spent later. A config that runs fewer rules than are kept
 * fails: a rule was turned off, or the linter didn't load them. So a number here only goes one way, findings
 * down and rules up, and the gate never passes by changing what it counts.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, Path, Runtime, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import kept from "./lint-counts.json" with { type: "json" }

export type Counts = Readonly<Record<string, number>>

/** What a run of a config found: how many rules ran, and each rule's findings by its code. */
export type Ran = Readonly<{ rules: number; findings: Counts }>

export type Moved = Readonly<{ rule: string; kept: number; now: number }>

const Report = Schema.fromJsonString(Schema.Struct({
  number_of_rules: Schema.Number,
  diagnostics: Schema.Array(Schema.Struct({ code: Schema.optionalKey(Schema.String) }))
}))

class LintFailed extends Schema.TaggedError<LintFailed>()("LintFailed", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

/** What oxlint's JSON report says ran and was found. A finding of no rule, as a file that doesn't parse gives, counts as `unparsed`. */
export const read = (report: string): Ran => {
  const { number_of_rules: rules, diagnostics } = Schema.decodeUnknownSync(Report)(report)
  const findings: Record<string, number> = {}
  for (const { code = "unparsed" } of diagnostics) findings[code] = (findings[code] ?? 0) + 1
  return { rules, findings }
}

/** The rules whose findings differ from what is kept, in the rules' order. */
export const moved = (kept: Counts, now: Counts): ReadonlyArray<Moved> =>
  [...new Set([...Object.keys(kept), ...Object.keys(now)])]
    .sort()
    .map((rule) => ({ rule, kept: kept[rule] ?? 0, now: now[rule] ?? 0 }))
    .filter((row) => row.kept !== row.now)

/** What to do about a rule whose findings moved. */
export const asked = (config: string, { rule, kept, now }: Moved): string =>
  now > kept
    ? `${rule}: ${now} findings where ${kept} are kept. Mend the ${now - kept} new. \`bun x oxlint -c ${config} <file>\` lists a file's.`
    : `${rule}: ${now} findings where ${kept} are kept. Write ${now} for it under ${config} in scripts/lint-counts.json.`

/** What to do about a config that ran another number of rules than is kept, or nothing when it ran as many. */
export const rulesAsked = (config: string, kept: number, now: number): string | undefined =>
  now === kept
    ? undefined
    : now < kept
      ? `${config} ran ${now} rules where ${kept} are kept. A rule was turned off, or the linter didn't load them all. Turn it back on.`
      : `${config} ran ${now} rules where ${kept} are kept. Write ${now} for its rules in scripts/lint-counts.json.`

const exec = (cmd: string, args: ReadonlyArray<string>, cwd: string, env?: Readonly<Record<string, string | undefined>>) =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(ChildProcess.make(cmd, [...args], { cwd, ...(env === undefined ? {} : { env, extendEnv: true }) }))
    const [stdout, stderr, exitCode] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      handle.exitCode
    ], { concurrency: "unbounded" })
    return { stdout, stderr, exitCode }
  }))


const main = Effect.gen(function*() {
  const path = yield* Path.Path
  const cwd = path.join(import.meta.dirname, "..")
  const patch = yield* exec("bun", ["x", "effect-tsgo", "patch", "--no-typescript", "--oxlint"], cwd)
  if (patch.exitCode !== 0) {
    yield* Console.log(`The linter's patch failed:\n${patch.stdout}${patch.stderr}`)
    return yield* LintFailed.make()
  }
  const coreResults = yield* Effect.forEach(
    Object.entries(kept),
    Effect.fnUntraced(function*([config, held]) {
      const run = yield* exec("bun", ["x", "oxlint", "-c", config, "-f", "json", "src"], cwd)
      const report = run.stdout
      if (!report.startsWith("{")) {
        yield* Console.log(`oxlint didn't run with ${config}:\n${report}${run.stderr}`)
        return yield* LintFailed.make()
      }
      const now = read(report)
      const rules = rulesAsked(config, held.rules, now.rules)
      const said = [
        ...(rules === undefined ? [] : [rules]),
        // With a rule off, its findings are gone for that reason alone, and nothing is to be written down for them.
        ...(now.rules >= held.rules ? moved(held.findings, now.findings).map((row) => asked(config, row)) : [])
      ]
      const total = `${config}: ${Object.values(now.findings).reduce((sum, count) => sum + count, 0)} findings of ${Object.keys(now.findings).length} rules, of the ${now.rules} that ran`
      return { said, total }
    }),
    { concurrency: "unbounded" }
  )
  const all = coreResults
  const said = all.flatMap((item) => item.said)
  const totals = all.map((item) => item.total)
  yield* Effect.forEach(said.length === 0 ? [...totals, "each as kept"] : said, (line) => Console.log(line), { discard: true })
  if (said.length > 0) return yield* LintFailed.make()
})

if (import.meta.main) {
  main.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
