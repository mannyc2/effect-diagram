/** The release gate's arguments: the stages it runs, the budgets it judges against, and the folder a run writes. */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { flag, hasFlag, home, localConfig } from "../lib/cli.ts"
import { Stop } from "../lib/host.ts"
import * as Json from "../lib/json.ts"
import { ROOT } from "../lib/workspace.ts"

/** The stages in the order they run: the names --only and --skip take. */
export const STAGES = ["ready", "yardstick", "drag", "behind", "character", "audit", "hydration"] as const
export type Stage = (typeof STAGES)[number]

const isStage = (name: string): name is Stage => Array.some(STAGES, (stage) => stage === name)

/** Where Chrome is when neither --chrome nor bench/local.json says. */
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

/** A run's arguments, the budgets it judges against, and where it writes. */
export interface Options {
  /** The arguments as given, which the report's Markdown quotes. */
  readonly argv: ReadonlyArray<string>
  /** --only's stages, or none when it is not given. */
  readonly only: Option.Option<ReadonlyArray<Stage>>
  readonly skip: ReadonlyArray<Stage>
  readonly dryRun: boolean
  readonly quick: boolean
  readonly chrome: string
  readonly budgetsFile: string
  /** The budgets file's rows, read field by field. */
  readonly budgets: any
  /** The run's start, as its files name it. */
  readonly stamp: string
  /** Where the report goes (--out, or bench/runs), and the run's folder there: each stage's log and files. */
  readonly outBase: string
  readonly dir: string
  /** This Bun, which runs each stage's script. */
  readonly bun: string
  /** A path relative to the workspace, or the path itself when it is outside. */
  readonly rel: (p: string) => string
}

/** --only's or --skip's stages, or none when the flag is not given; a name that is no stage stops the script. */
const stagesOf = Effect.fn("bench/release/options/stagesOf")(function*(argv: ReadonlyArray<string>, name: string) {
  const value = flag(name, argv)
  if (value === undefined) return Option.none<ReadonlyArray<Stage>>()
  const names = Array.filter(Array.map(String.split(value, ","), (s) => String.trim(s)), String.isNonEmpty)
  const unknown = Array.findFirst(names, (n) => !isStage(n))
  if (Option.isSome(unknown)) {
    yield* Console.error(`release: ${name}: no stage ${unknown.value} (${Array.join(STAGES, ", ")})`)
    return yield* new Stop({ code: 1 })
  }
  return Option.some<ReadonlyArray<Stage>>(Array.filter(names, isStage))
})

/** The script's arguments, bench/local.json and the budgets. */
export const read = Effect.fn("bench/release/options/read")(function*() {
  const path = yield* Path.Path
  const argv = Array.drop(process.argv, 2)
  const only = yield* stagesOf(argv, "--only")
  const skip = Option.getOrElse(yield* stagesOf(argv, "--skip"), () => Array.empty<Stage>())
  const local = yield* localConfig()
  const budgetsFile = yield* home(flag("--budgets", argv) ?? path.join(ROOT, "bench/budgets.json"))
  const budgets: any = yield* Json.read(budgetsFile)
  const stamp = String.replace(DateTime.formatIso(yield* DateTime.now), /[:.]/g, "-")
  const outBase = yield* home(flag("--out", argv) ?? path.join(ROOT, "bench/runs"))
  const rel = (p: string): string => {
    const r = path.relative(ROOT, p)
    return String.startsWith(r, "..") ? p : r === "" ? "." : r
  }
  return {
    argv,
    only,
    skip,
    dryRun: hasFlag("--dry-run", argv),
    quick: hasFlag("--quick", argv),
    chrome: flag("--chrome", argv) ?? local.chrome ?? CHROME,
    budgetsFile,
    budgets,
    stamp,
    outBase,
    dir: path.join(outBase, `release-${stamp}`),
    bun: process.execPath,
    rel
  } satisfies Options
})
