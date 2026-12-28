/**
 * Mutation scores (FINISH T6): how many generated mutants of a package's source its tests kill. On demand, outside
 * the gate, on gpu for a long run.
 *
 *   bun run mutate <package...> | --all  [--in <part,part>] [--tests <part,part>] [--sample 40] [--seed 1] [--workers 4]
 *                                        [--threads 3] [--out <file>]
 *
 * A package is a folder of packages/ (`scale`, `core`). Its mutants are made from `src/**\/*.ts` (bench/lib/mutants.ts,
 * which lists the operators); `--sample` takes that many of each package's, the same ones for the same `--seed`, and
 * all of them when it is left out. `--in` plants only in the source files whose path holds one of its parts
 * (`scene/src/Color.ts,internal/look/`), for a large package's tests written part by part. One clean run first runs every test file with the hits of each statement and
 * one-line arrow counted (bench/lib/mutate-cover.ts), on `--workers` × `--threads` vitest workers; `--tests` keeps it,
 * and so the whole score, to the test files whose path holds one of its parts (`packages/morph/test/`). Then
 * `--workers` mutants run at a time, each on `--threads` workers, on the passing test files that ran its code, quickest
 * first, until one fails or a timeout of three times their clean estimate; those that timed out run once more at the
 * end, alone and for three times as long, since a busy machine is slow too (bench/lib/mutate-run.ts): a mutant that
 * never ends costs two minutes or more. A mutant is served to vitest in place of its file and never written into the
 * workspace.
 *
 * The report: per package, mutants killed, survived, timed out (counted as killed), with no test that runs them
 * (counted as survived) and errors (left out), the score with its 95% interval, and the workers' time; then each
 * survivor's file:line and operator. The JSON run, every mutant's outcome with it, goes to bench/runs/mutate-<time>.json
 * unless `--out` names a file.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import { flag, hasFlag } from "./lib/cli.ts"
import { walk } from "./lib/files.ts"
import * as Host from "./lib/host.ts"
import * as Json from "./lib/json.ts"
import { type Mutant, mutantsOf, sample } from "./lib/mutants.ts"
import { type Result, survivorLine, table, tally } from "./lib/mutate-report.ts"
import { cleanRun, outcomes, runMutant, unmatched } from "./lib/mutate-run.ts"
import { folders, ROOT } from "./lib/workspace.ts"

const USAGE = "bun run mutate <package...> | --all  [--in <part,part>] [--tests <part,part>] [--sample N] [--seed S] " +
  "[--workers W] [--threads T] [--out <file>]"

/** The options that take a value, so a value is never read as a package. */
const VALUED = ["--in", "--tests", "--sample", "--seed", "--workers", "--threads", "--out"]

const count = (name: string, fallback: number): number => {
  const given = globalThis.Number(flag(name) ?? globalThis.Number.NaN)
  return globalThis.Number.isInteger(given) && given > 0 ? given : fallback
}

/** The packages asked for, by folder name: all of them under --all. */
const chosen = Effect.fn("bench/mutate/chosen")(function*() {
  const path = yield* Path.Path
  const all = Array.map(yield* folders(path.join(ROOT, "packages")), (dir) => path.basename(dir))
  const argv = Array.drop(process.argv, 2)
  const named = Array.filter(
    argv,
    (arg, i) => !String.startsWith(arg, "--") && !Array.contains(VALUED, argv[i - 1] ?? "")
  )
  const picked = hasFlag("--all") ? all : named
  const unknown = Array.filter(picked, (name) => !Array.contains(all, name))
  if (picked.length === 0 || unknown.length > 0) {
    yield* Console.error(unknown.length > 0 ? `mutate: no package ${Array.join(unknown, ", ")} under packages/` : "")
    yield* Console.error(`usage: ${USAGE}`)
    return yield* new Host.Stop({ code: 2 })
  }
  return picked
})

/** The parts of `--in` or `--tests`: none keeps every file, so the option with nothing after it stops the run. */
const asked = Effect.fn("bench/mutate/asked")(function*(option: "--in" | "--tests") {
  const parts = Array.filter(String.split(flag(option) ?? "", ","), String.isNonEmpty)
  if (hasFlag(option) && parts.length === 0) {
    yield* Console.error(`mutate: ${option} names no file\nusage: ${USAGE}`)
    return yield* new Host.Stop({ code: 2 })
  }
  return parts
})

/** A package's source files with their text, in path order, and the faults of those that `--in` keeps. */
interface Source {
  readonly pkg: string
  readonly texts: ReadonlyMap<string, string>
  readonly mutants: ReadonlyArray<Mutant>
}

const sourceOf = Effect.fn("bench/mutate/sourceOf")(function*(pkg: string, within: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files = Array.sort(
    yield* walk(
      path.join(ROOT, "packages", pkg, "src"),
      (name) => String.endsWith(name, ".ts") && !String.endsWith(name, ".d.ts")
    ),
    Order.String
  )
  const read = yield* Effect.forEach(files, (file) =>
    Effect.gen(function*() {
      const text = yield* fs.readFileString(file)
      return [path.relative(ROOT, file), text] as const
    }), { concurrency: 8 })
  const kept = Array.filter(
    read,
    ([file]) => within.length === 0 || Array.some(within, (part) => String.includes(part)(file))
  )
  const mutants = yield* Effect.forEach(kept, ([file, text]) => mutantsOf(file, text), { concurrency: 1 })
  return { pkg, texts: new Map(read), mutants: Array.flatten(mutants) } satisfies Source
})

/** The local time as yyyymmdd-hhmmss, for the run's file name. */
const stamp = Effect.map(DateTime.now, (now) => {
  const p = DateTime.toParts(DateTime.setZone(now, DateTime.zoneMakeLocal()))
  const two = (x: number) => String.padStart(`${x}`, 2, "0")
  return `${p.year}${two(p.month)}${two(p.day)}-${two(p.hour)}${two(p.minute)}${two(p.second)}`
})

Host.main(
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const pkgs = yield* chosen()
    const seed = count("--seed", 1)
    const workers = count("--workers", 4)
    const threads = count("--threads", 3)
    const within = yield* asked("--in")
    const only = yield* asked("--tests")
    const sources = yield* Effect.forEach(pkgs, (pkg) => sourceOf(pkg, within), { concurrency: 1 })
    const runs = Array.flatMap(
      sources,
      (s) =>
        Array.map(sample(s.mutants, count("--sample", s.mutants.length), seed), (mutant) => ({ source: s, mutant }))
    )
    yield* Console.log(
      `mutate: ${runs.length} mutants of ${pkgs.length} packages (seed ${seed}), ${workers} at a time on ${threads} workers each`
    )
    const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "ed-mutate-" })
    const [cleanTook, clean] = yield* Effect.timed(cleanRun(scratch, workers * threads, only))
    yield* Console.log(
      `mutate: clean run ${Duration.format(cleanTook)}, ${clean.passed.size} test files passed` +
        (clean.failed.length === 0
          ? ""
          : `, ${clean.failed.length} failed and left out: ${Array.join(clean.failed, ", ")}`)
    )
    const unknown = unmatched(only, [...clean.passed.keys(), ...clean.failed])
    if (unknown.length > 0) {
      yield* Console.error(`mutate: no test file's path holds ${Array.join(unknown, " or ")}`)
      return yield* new Host.Stop({ code: 2 })
    }

    const done = yield* Ref.make(0)
    const [took, results] = yield* Effect.timed(
      outcomes(runs, ({ mutant, source }, i, patience) =>
        Effect.gen(function*() {
          const text = source.texts.get(mutant.file) ?? ""
          const outcome = yield* runMutant(scratch, i, mutant, text, clean, threads, patience)
          const n = yield* patience > 1 ? Effect.succeed("again") : Ref.updateAndGet(done, Number.increment)
          yield* Effect.logInfo(
            `[${n}/${runs.length}] ${outcome.status} ${mutant.file}:${mutant.line} ${mutant.operator} (${
              (outcome.ms / 1000).toFixed(0)
            } s)`
          )
          return { pkg: source.pkg, mutant, ...outcome } satisfies Result
        }), workers)
    )
    const tallies = Array.map(sources, (s) =>
      tally(
        s.pkg,
        s.mutants.length,
        Array.filter(results, (r) => r.pkg === s.pkg)
      ))
    const survivors = Array.filter(results, (r) => r.status === "survived" || r.status === "no-test")
    yield* Console.log(`\n${table(tallies)}\n`)
    yield* Console.log(
      `mutate: ${Duration.format(took)} for the mutants, ${Duration.format(cleanTook)} for the clean run`
    )
    yield* Effect.forEach(survivors, (r) => Console.log(`  survived: ${survivorLine(r)}`), {
      concurrency: 1,
      discard: true
    })
    const out = flag("--out") ?? path.join(ROOT, "bench/runs", `mutate-${yield* stamp}.json`)
    yield* fs.makeDirectory(path.dirname(out), { recursive: true })
    yield* Json.write(out, {
      seed,
      sample: flag("--sample") ?? null,
      in: within,
      tests: only,
      workers,
      threads,
      cleanMs: Duration.toMillis(cleanTook),
      mutantsMs: Duration.toMillis(took),
      cleanFailed: clean.failed,
      tallies,
      survivors: Array.map(survivors, survivorLine),
      results
    })
    yield* Console.log(`mutate: written to ${path.relative(ROOT, out)}`)
  }).pipe(Effect.scoped)
)
