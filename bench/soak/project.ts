/**
 * The soak's vitest project, which vitest.config.ts adds only when a run names it (`--project soak`), so neither
 * `vitest run` nor `bun run ready` runs it. Its settings are read here once, in vitest's main process, and given to
 * every shard (`inject("soak")`), so a random first seed is the same one in every worker.
 *
 *   SOAK_SEEDS     how many seeds each type is checked from; 10 when unset
 *   SOAK_FROM      the first seed; a random one from 2 to 1,000,000 when unset (the gate keeps seed 1)
 *   SOAK_RUNS      how many models each law draws a seed; 50 when unset
 *   SOAK_TYPES     the types, by name and comma-separated; every built-in type when unset
 *   READY_WORKERS  the workers the shards run on; 4 when unset, at most 6; vitest's `--maxWorkers`, when given, instead
 */
import * as Array from "effect/Array"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import * as String from "effect/String"
import type { TestProjectInlineConfiguration } from "vitest/config"

/** What every shard is told: the seeds, the runs and the types it checks. */
export interface Settings {
  readonly seeds: number
  readonly from: number
  readonly runs: number
  /** The types' names; empty for every built-in type. */
  readonly types: ReadonlyArray<string>
}

declare module "vitest" {
  export interface ProvidedContext {
    soak: Settings
  }
}

/** The project's name, as `--project` gives it. */
export const NAME = "soak"

/** The workers when READY_WORKERS is unset, and the most READY_WORKERS gives (gpu must never swap). */
export const WORKERS = 4
export const MOST_WORKERS = 6

/** The values vitest's arguments give `option`, as `--option value` or `--option=value`. */
const values = (argv: ReadonlyArray<string>, option: string): ReadonlyArray<string> =>
  Array.flatMap(argv, (arg, i) =>
    arg === option
      ? Array.fromOption(Array.get(argv, i + 1))
      : String.startsWith(arg, `${option}=`)
      ? [String.slice(option.length + 1)(arg)]
      : [])

/** Whether vitest's arguments name the soak's project. */
export const named = (argv: ReadonlyArray<string>): boolean => Array.contains(values(argv, "--project"), NAME)

/** A positive whole number from the environment variable `name`, else `fallback`. */
const positive = (name: string, fallback: Effect.Effect<number>): Effect.Effect<number> =>
  Config.option(Config.Int(name)).pipe(
    Effect.map(Option.filter((n: number) => n > 0)),
    Effect.flatMap(Option.match({ onNone: () => fallback, onSome: Effect.succeed })),
    Effect.orDie
  )

/** The settings, from the environment. */
export const settings: Effect.Effect<Settings> = Effect.gen(function*() {
  const seeds = yield* positive("SOAK_SEEDS", Effect.succeed(10))
  const from = yield* positive("SOAK_FROM", Random.nextIntBetween(2, 1_000_000))
  const runs = yield* positive("SOAK_RUNS", Effect.succeed(50))
  const listed = yield* Config.String("SOAK_TYPES").pipe(Config.withDefault(""), Effect.orDie)
  const types = Array.filter(Array.map(String.split(listed, ","), String.trim), String.isNonEmpty)
  return { seeds, from, runs, types }
})

/** The workers: READY_WORKERS, at most `MOST_WORKERS`; `WORKERS` when unset. */
const workers: Effect.Effect<number> = Effect.map(
  positive("READY_WORKERS", Effect.succeed(WORKERS)),
  (n) => Number.min(n, MOST_WORKERS)
)

/** The soak's project, when vitest's arguments name it; else none, so a run of every project leaves it out. */
export const projects = (argv: ReadonlyArray<string>): Array<TestProjectInlineConfiguration> => {
  if (!named(argv)) return []
  const soak = Effect.runSync(settings)
  const given = Array.head(values(argv, "--maxWorkers"))
  const maxWorkers = Option.isSome(given) ? undefined : Effect.runSync(workers)
  Effect.runSync(Console.log(
    `soak: seeds ${soak.from}..${soak.from + soak.seeds - 1}, ${soak.runs} runs each, ${
      soak.types.length === 0 ? "every type" : Array.join(soak.types, ",")
    }, ${Option.getOrElse(given, () => `${maxWorkers}`)} workers`
  ))
  return [{
    extends: true,
    test: {
      name: NAME,
      include: ["bench/soak/*.test.ts"],
      provide: { soak },
      ...(maxWorkers === undefined ? {} : { maxWorkers })
    }
  }]
}
