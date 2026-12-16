/**
 * measure.ts's arguments and config: what one run measures, in which worktree, with which settings, and the little
 * state its measures share (the runner processes counted, the dist build once built).
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as os from "node:os"
import { flag, hasFlag, home } from "../lib/cli.ts"
import { Stop } from "../lib/host.ts"
import * as Json from "../lib/json.ts"
import type { Loose } from "./common.ts"

export const TOOL_VERSION = 2
export const ALL = [
  "loc",
  "examples",
  "exports",
  "bytes",
  "layout",
  "drag",
  "typeDraw",
  "elements",
  "heap",
  "firstDraw",
  "firstBoard",
  "hot",
  "motion",
  "tests",
  "ready"
] as const
export type MeasureName = (typeof ALL)[number]
export const GROUPS: Readonly<Record<string, ReadonlyArray<MeasureName>>> = {
  generic: ["loc", "examples", "exports", "bytes", "tests", "ready"],
  probe: ["layout", "drag", "typeDraw", "elements", "heap", "firstDraw", "firstBoard", "hot", "motion"]
}

const USAGE =
  "usage: bun bench/measure.ts --worktree <path> --probe <probe.ts> --out <file.json> [--config <cfg.json>] [--only a,b] [--quick] [--types a,b] [--tmp <dir>] [--keep-tmp]"

export interface Generated {
  readonly file: string
  readonly generator?: string
  /** For a file generated only above a marker line: the marker (the line and everything above it are generated). */
  readonly through?: string
}
export interface FixtureRow {
  readonly name: string
  readonly entry?: string
  readonly file: string
  readonly first?: boolean
}
export interface FirstRun {
  readonly runtime: "bun" | "node"
  readonly from: "source" | "dist"
  readonly flags?: ReadonlyArray<string>
}
export interface Config {
  readonly name?: string
  readonly note?: string
  readonly probe?: string
  readonly packageDir?: string
  readonly scriptsDir?: string
  readonly sourceConditions?: ReadonlyArray<string>
  readonly loc?: {
    /** The source: one of the groups, or the folders and files that hold it together (a package split in several). */
    readonly src?: string | ReadonlyArray<string>
    readonly groups?: ReadonlyArray<string>
    readonly autoGroups?: ReadonlyArray<string>
    readonly generated?: ReadonlyArray<Generated>
  }
  readonly bytes?: {
    readonly external?: ReadonlyArray<string>
    readonly fixtures?: ReadonlyArray<FixtureRow>
    readonly outside?: Readonly<Record<string, string>>
  }
  readonly exports?: { readonly skip?: ReadonlyArray<string> }
  readonly examples?: {
    readonly dir?: string
    readonly importSpecifiers?: ReadonlyArray<string>
    readonly moduleFile?: string
    readonly patterns?: ReadonlyArray<string>
    readonly mermaid?: boolean
  }
  readonly tests?: { readonly dirs?: ReadonlyArray<string>; readonly pattern?: string; readonly script?: string }
  readonly ready?: { readonly script?: string }
  readonly first?: {
    readonly runs?: ReadonlyArray<FirstRun>
    readonly quickRuns?: ReadonlyArray<FirstRun>
    readonly spawns?: number
    readonly build?: string
  }
  /** r5's hot paths: also on node (the consumer runtime the budgets' node rows name), with draw's allocation. */
  readonly hot?: { readonly node?: boolean; readonly nodeFlags?: ReadonlyArray<string> }
}

/** The package.json fields the yardstick reads. */
export interface Package {
  readonly name?: string
  readonly version?: string
  readonly exports?: Loose
  readonly scripts?: Readonly<Record<string, string>>
}

/** The dist build firstDraw and firstBoard run before a dist mode: whether it built, and how long it took. */
export interface Dist {
  readonly ok: boolean
  readonly seconds: number
  readonly tail?: string
}

/** One run of the yardstick: its arguments, its config, and the state its measures share. */
export interface Setup {
  /** bench/: the runner, the fixtures and the yardstick's own files. */
  readonly here: string
  readonly worktree: string
  readonly outFile: string
  readonly quick: boolean
  readonly keepTmp: boolean
  readonly probeFile: string | undefined
  readonly configFile: string | undefined
  readonly config: Config
  readonly packageDir: string
  readonly scriptsDir: string
  readonly pkg: Package
  readonly sourceConditions: ReadonlyArray<string>
  /** --only as given. */
  readonly only: string | undefined
  readonly selected: ReadonlyArray<MeasureName>
  /** --types: typeDraw's types. */
  readonly types: ReadonlyArray<string> | undefined
  readonly tmp: string
  readonly fixturesDir: string
  /** The runner processes spawned so far: each one's files are numbered. */
  readonly probeRuns: Ref.Ref<number>
  /** The dist build, once a first measure has run it. */
  readonly dist: Ref.Ref<Option.Option<Dist>>
}

/** --only named a measure there is not. */
export class UnknownMeasure
  extends Schema.TaggedError<UnknownMeasure, { readonly "~effect-diagram/bench/UnknownMeasure": unique symbol }>()(
    "UnknownMeasure",
    {
      measure: Schema.String
    }
  )
{
  override get message(): string {
    return `unknown measure ${this.measure}: one of ${Array.join(ALL, ", ")}, generic, probe`
  }
}

/** A comma list given on the command line: its names, trimmed, none empty. */
const names = (list: string): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(list, ","), String.trim), String.isNonEmpty)

/** The measures --only asks for (a group by its members), in the order of ALL; all but ready on --quick without it. */
const selectedOf = (only: string | undefined, quick: boolean): Effect.Effect<Array<MeasureName>, UnknownMeasure> => {
  if (only === undefined) return Effect.succeed(Array.filter(ALL, (name) => !(quick && name === "ready")))
  const asked = Array.flatMap(
    names(only),
    (name): ReadonlyArray<string> => Option.getOrElse(Record.get(GROUPS, name), () => [name])
  )
  return Option.match(Array.findFirst(asked, (name) => !Array.some(ALL, (known) => known === name)), {
    onNone: () => Effect.succeed(Array.filter(ALL, (name) => Array.contains(asked, name))),
    onSome: (name) => Effect.fail(new UnknownMeasure({ measure: name }))
  })
}

/** The package's source conditions: every custom condition in `exports` ending in /source, as they come. */
const sourceConditionsOf = (exports: unknown): ReadonlyArray<string> => {
  const found = new Set<string>()
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== "object") return
    for (const [key, item] of Record.toEntries(value as Readonly<Record<string, unknown>>)) {
      if (String.endsWith(key, "/source")) found.add(key)
      walk(item)
    }
  }
  walk(exports)
  return [...found]
}

/**
 * The config beside a probe: <name>.json beside it, else configs/<name>.json beside its folder (how
 * probes/rewrite.ts finds configs/rewrite.json).
 */
const configBeside = Effect.fn("bench/measure/configBeside")(function*(probe: string | undefined) {
  if (probe === undefined) return undefined
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const name = String.replace(path.basename(probe), /\.[^.]+$/, "")
  const found = yield* Effect.findFirst(
    [path.join(path.dirname(probe), `${name}.json`), path.join(path.dirname(probe), "..", "configs", `${name}.json`)],
    (file) => fs.exists(file)
  )
  return Option.getOrUndefined(found)
})

/** A path given on the command line, resolved; none when the flag is absent. */
const homeOf = (given: string | undefined) => given === undefined ? Effect.undefined : home(given)

/** The run's config file and config: --config, else the one beside the probe, else none (the defaults). */
const configOf = Effect.fn("bench/measure/configOf")(function*(probe: string | undefined) {
  const configFile = (yield* homeOf(flag("--config"))) ?? (yield* configBeside(probe))
  const config = (configFile === undefined ? {} : yield* Json.read(configFile)) as Config
  return { configFile, config }
})

/** The arguments read, the config found, the worktree's package read and the run's tmp folder made. */
export const setup = Effect.fn("bench/measure/setup")(function*(here: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const worktreeArg = flag("--worktree")
  const outArg = flag("--out")
  if (worktreeArg === undefined || outArg === undefined) {
    yield* Console.error(USAGE)
    return yield* new Stop({ code: 2 })
  }
  const worktree = yield* fs.realPath(yield* home(worktreeArg))
  const outFile = yield* home(outArg)
  const quick = hasFlag("--quick")
  const probe = yield* homeOf(flag("--probe"))
  const { config, configFile } = yield* configOf(probe)
  const probeFile = probe ??
    (config.probe !== undefined && configFile !== undefined
      ? path.resolve(path.dirname(configFile), config.probe)
      : undefined)
  const packageDir = path.resolve(worktree, config.packageDir ?? ".")
  const pkg = (yield* Json.read(path.join(packageDir, "package.json"))) as Package
  const only = flag("--only")
  const selected = yield* selectedOf(only, quick)
  const tmpRoot = yield* home(flag("--tmp") ?? path.join(os.tmpdir(), "ed-measure"))
  const tmp = path.join(
    tmpRoot,
    `run-${String.replace(DateTime.formatIso(yield* DateTime.now), /[:.]/g, "-")}-${process.pid}`
  )
  yield* fs.makeDirectory(tmp, { recursive: true })
  const typesArg = flag("--types")
  return {
    here,
    worktree,
    outFile,
    quick,
    keepTmp: hasFlag("--keep-tmp"),
    probeFile,
    configFile,
    config,
    packageDir,
    scriptsDir: path.resolve(worktree, config.scriptsDir ?? "."),
    pkg,
    sourceConditions: config.sourceConditions ?? sourceConditionsOf(pkg.exports),
    only,
    selected,
    types: typesArg === undefined ? undefined : names(typesArg),
    tmp,
    fixturesDir: path.join(here, "fixtures"),
    probeRuns: yield* Ref.make(0),
    dist: yield* Ref.make(Option.none<Dist>())
  } satisfies Setup
})
