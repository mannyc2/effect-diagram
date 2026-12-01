// The speed and size gates of MAP.md's Performance section. Each measure reads a fixed input and holds it
// to a budget in budgets.json, which moves only by a decision.
//
//   bun run bench                  every measure, as a table
//   bun run bench --check          the same, and exits 1 when a gated row misses its budget
//   bun run bench --only time,bytes
//
// Measures 1, 2, 3, 4 and 6 are here: layout time, the worst input, a drag's start and step, bytes per entry
// point as a page uses it (a fixture in fixtures/ that imports and draws) and type-check time. With them is the
// heap a board's draws and a drag's drops leave, which the plan watches and gives no number.
// Press targets are no measure here: a mark under 24 by 24 pixels is an error of `Picture.problems`, and a box
// or a flow's label the diagram sizes under it is a warning of `Check.scene`.
// HTML per board and layout shift are effect-diagram/ui's bench/elements.ts, a gate of its own: both read the
// string a board ships.
//
// Rule 12: bytes don't move with the machine, so they gate alone. The repo's gate, `bun run check`, runs
// `--check --only bytes,heap`: bytes and the heap a draw leaves read the same on a busy machine as a quiet
// one. The times don't, so they're `bun run bench` at the repo's root, run by hand before and after a change
// to layout or drag. A time is held on a median: layout time to `ratio` times the plan's figure for a quiet
// machine, which a busy machine can miss, since nothing runs beside it now that Pele is gone (HISTORY.md, "The
// budgets"). A drag's two budgets are the plan's own, in milliseconds.
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Option, Path, Result, Runtime, Schema, Stream } from "effect"
import { Command, Flag } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as Algorithm from "../src/draw/Algorithm.ts"
import * as Arrange from "../src/internal/draw/Arrange.ts"
import * as Data from "../src/internal/draw/graph/Data.ts"
import budgets from "./budgets.json" with { type: "json" }
import { built, ENTRIES } from "./bytes.ts"
import * as DragBench from "./drag.ts"
import { random, SIZES, stress } from "./graphs.ts"
import * as HeapBench from "./heap.ts"

type Row = Readonly<{
  measure: string
  input: string
  value: string
  against: string
  budget: string
  /** Whether the row met its budget, or undefined for a row that is only watched. */
  isMet: boolean | undefined
}>

const rootDir = Effect.map(Path.Path, (path) => path.resolve(import.meta.dirname, ".."))

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

const ms = (value: number): string => (value < 10 ? `${value.toFixed(2)} ms` : `${value.toFixed(1)} ms`)

const kb = (bytes: number): string => `${(bytes / 1000).toFixed(1)} kB`

/** Each function's runs, taken in turn so that both see the same machine, and the median of each. */
const inTurn = (runs: number, ...fns: ReadonlyArray<() => unknown>): ReadonlyArray<number> => {
  for (let warm = 0; warm < Math.min(10, runs); warm++) for (const fn of fns) fn()
  const times = fns.map((): Array<number> => [])
  for (let run = 0; run < runs; run++) {
    fns.forEach((fn, index) => {
      const started = performance.now()
      fn()
      times[index]?.push(performance.now() - started)
    })
  }
  return times.map(median)
}

const drawn = (diagram: Parameters<typeof Arrange.draw>[0]) => () => {
  if (Result.isFailure(Arrange.draw(diagram, Algorithm.choose(Data.ALL, diagram.layout?.type)))) throw new Error(`${diagram.title} didn't draw`)
}

/** Measure 1: layout time on the plan's random graphs, against quiet-machine targets. */
const time = (): ReadonlyArray<Row> =>
  SIZES.map(([nodes, groups]) => {
    const diagram = random(nodes, groups)
    const runs = budgets.time.runs[String(nodes) as keyof typeof budgets.time.runs] ?? 20
    const [ours = 0] = inTurn(runs, drawn(diagram))
    const isGated = budgets.time.gated.includes(nodes)
    const quiet = budgets.time.quiet[String(nodes) as keyof typeof budgets.time.quiet]
    return {
      measure: "layout time",
      input: `${nodes} nodes, ${diagram.edges.length} edges`,
      value: ms(ours),
      against: `${runs} runs`,
      budget: isGated && quiet !== undefined ? `${quiet} ms` : "watched",
      isMet: isGated && quiet !== undefined ? ours <= quiet * budgets.time.ratio : undefined
    }
  })

/** Measure 2: the worst input, each stress graph under its budget. */
const worst = (): ReadonlyArray<Row> =>
  stress().map(({ name, diagram }) => {
    const [ours = 0] = inTurn(budgets.worst.runs, drawn(diagram))
    return {
      measure: "worst input",
      input: `${name}: ${diagram.nodes.length} nodes, ${diagram.edges.length} edges`,
      value: ms(ours),
      against: `${budgets.worst.runs} runs`,
      budget: `${budgets.worst.ms} ms`,
      isMet: ours < budgets.worst.ms
    }
  })

/** Measure 3: a drag in Bun, each input's start and step under the plan's two budgets, as bench/drag.ts times them. */
const drag = (): ReadonlyArray<Row> =>
  DragBench.rows().map((row) => ({
    measure: "drag",
    input: row.input,
    value: `start ${ms(row.start)}, step ${row.step.toFixed(3)} ms`,
    against: `${row.candidates} ${row.candidates === 1 ? "candidate" : "candidates"}, worst frame ${ms(row.worst)}`,
    budget: `start ${budgets.drag.start} ms, step ${budgets.drag.step} ms`,
    isMet: row.start <= budgets.drag.start && row.step <= budgets.drag.step
  }))

// Measure 4 reads what a page loads for each entry point, by its use (MAP.md's rule 1). An entry's fixture
// in budgets.json is a page in fixtures/ that imports from it and draws, so the gate counts what a page
// carries, not the entry's whole, which is a library's sum and is printed beside it. One entry can be gated as
// two uses, as each presenter is, as the board a reader uses and as the still board (rule 2). An entry with no fixture
// is measured whole: ./layered is what a page that draws adds to draw with it, since the rest of what it
// imports the drawing has already, and the CSS is all a page loads of it. An entry marked `first` loads its
// parts on first use, and is measured as what it loads at first. bytes.ts builds each, and says what fills it.

const named = (file: string): string => file.replace(/^.*\//, "")

const exec = (cmd: string, args: ReadonlyArray<string>, cwd: string) =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(ChildProcess.make(cmd, [...args], { cwd }))
    const [stdout, stderr, exitCode] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      handle.exitCode
    ], { concurrency: "unbounded" })
    return { stdout, stderr, exitCode: Number(exitCode) }
  }))

/** Measure 4: bytes per entry point as a page uses it, minified and gzipped, with Effect and Effect UI outside. */
const bytes = Effect.fnUntraced(function*() {
  return yield* Effect.forEach(
    ENTRIES,
    Effect.fnUntraced(function*([entry, { file, budget, fixture: use, first }]) {
      const page = yield* built(use ?? file, first)
      const whole = use === undefined ? undefined : yield* built(file)
      return {
        measure: "bytes",
        input: use === undefined ? entry : `${entry} as ${named(use)}`,
        value: `${kb(page.gzipped)} (${page.gzipped})`,
        against: `${kb(page.minified)} minified${whole === undefined ? "" : `, the whole entry ${kb(whole.gzipped)}`}`,
        budget: kb(budget),
        isMet: page.gzipped <= budget
      } satisfies Row
    })
  )
})

/** Measure 6: what a 50-node `Diagram.make` adds to `tsc`, against a file that imports the same and makes nothing. */
const types = Effect.fnUntraced(function*() {
  const [fs, path, root] = yield* Effect.all([FileSystem.FileSystem, Path.Path, rootDir])
  const dir = path.join(root, "node_modules/.cache/effect-diagram-bench")
  yield* fs.makeDirectory(dir, { recursive: true })
  const noneFile = path.join(dir, "none.ts")
  yield* fs.writeFileString(noneFile, `import * as Diagram from "${path.join(root, "src/model/Diagram.ts")}"\nexport const none: Diagram.Diagram | undefined = undefined\n`)
  const writeConfig = Effect.fnUntraced(function*(name: string, file: string) {
    const configPath = path.join(dir, `tsconfig.${name}.json`)
    yield* fs.writeFileString(configPath, JSON.stringify({ extends: path.join(root, "tsconfig.json"), include: [], files: [file] }))
    return configPath
  })
  const configs = yield* Effect.all([writeConfig("make50", path.join(root, "bench/make50.ts")), writeConfig("none", noneFile)])
  const runTsc = Effect.fnUntraced(function*(configPath: string) {
    const out = yield* exec(path.join(root, "node_modules/.bin/tsc"), ["-p", configPath, "--noEmit", "--extendedDiagnostics"], root)
    if (out.exitCode !== 0) return yield* Effect.die(`tsc failed on ${configPath}:\n${out.stdout}${out.stderr}`)
    const seconds = Number(/Total time:\s+([\d.]+)s/.exec(out.stdout)?.[1] ?? NaN)
    const instantiations = Number(/Instantiations:\s+(\d+)/.exec(out.stdout)?.[1] ?? NaN)
    return { seconds, instantiations }
  })
  const made: Array<number> = []
  const none: Array<number> = []
  let instantiations = 0
  for (let round = 0; round < budgets.types.runs; round++) {
    const [withMake, without] = yield* Effect.forEach(configs, (configPath) => runTsc(configPath))
    made.push(withMake?.seconds ?? NaN)
    none.push(without?.seconds ?? NaN)
    instantiations = (withMake?.instantiations ?? 0) - (without?.instantiations ?? 0)
  }
  const added = (median(made) - median(none)) * 1000
  return [{
    measure: "type check",
    input: "a 50-node Diagram.make",
    value: `${added.toFixed(0)} ms added`,
    against: `${ms(median(none) * 1000)} without, ${instantiations} instantiations added`,
    budget: `${budgets.types.ms} ms`,
    isMet: added < budgets.types.ms
  }] satisfies ReadonlyArray<Row>
})

/**
 * What the plan watches of memory: the heap a thousand draws on a board and a hundred drags leave, as bench/heap.ts
 * reads it. It runs in a process of its own, so what the measures before it left on this one's heap is in no reading.
 */
const heap = Effect.fnUntraced(function*() {
  const [path, root] = yield* Effect.zip(Path.Path, rootDir)
  const out = yield* exec("bun", [path.join(root, "bench/heap.ts"), "--json"], root)
  if (out.exitCode !== 0) return yield* Effect.die(`bench/heap.ts failed:\n${out.stdout}${out.stderr}`)
  return Schema.decodeUnknownSync(Schema.fromJsonString(HeapBench.Rows))(out.stdout).map((row): Row => {
    const more = (row.after - row.before) / 1000
    const budget = budgets.heap.kB[row.key]
    return {
      measure: "heap",
      input: row.input,
      value: `${more.toFixed(0)} kB more`,
      against: `${(row.before / 1e6).toFixed(1)} MB before, the work ${ms(row.ms)}`,
      budget: `${budget} kB`,
      isMet: more <= budget
    }
  })
})

class BudgetMissed extends Schema.TaggedError<BudgetMissed>()("BudgetMissed", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

const MEASURES = [
  { name: "time", run: () => Effect.sync(time) },
  { name: "worst", run: () => Effect.sync(worst) },
  { name: "drag", run: () => Effect.sync(drag) },
  { name: "heap", run: heap },
  { name: "bytes", run: bytes },
  { name: "types", run: types }
] as const

const command = Command.make(
  "bench",
  {
    check: Flag.Boolean("check").pipe(Flag.withDefault(false)),
    only: Flag.String("only").pipe(Flag.optional)
  },
  Effect.fnUntraced(function*({ check, only: rawOnly }) {
    const only = Option.isSome(rawOnly) ? new Set(rawOnly.value.split(",")) : undefined
    const started = performance.now()
    const selected = MEASURES.filter((measure) => only === undefined || only.has(measure.name))
    const rows = (yield* Effect.forEach(selected, (measure) => measure.run())).flat()
    const columns = ["measure", "input", "value", "against", "budget"] as const
    const widths = columns.map((column) => Math.max(column.length, ...rows.map((row) => row[column].length)))
    const line = (cells: ReadonlyArray<string>, mark: string): string =>
      `${mark} ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ")}`.trimEnd()
    yield* Console.log(line(columns, " "))
    for (const row of rows) {
      yield* Console.log(line(columns.map((column) => row[column]), row.isMet === undefined ? " " : row.isMet ? "✓" : "✗"))
    }
    const missed = rows.filter((row) => row.isMet === false)
    const gated = rows.filter((row) => row.isMet !== undefined).length
    yield* Console.log(`\n${gated - missed.length} of ${gated} gated rows within budget, in ${((performance.now() - started) / 1000).toFixed(1)} s`)
    if (check && missed.length > 0) {
      for (const row of missed) yield* Console.log(`missed: ${row.measure}, ${row.input}: ${row.value} against ${row.budget}`)
      return yield* BudgetMissed.make()
    }
  })
)

Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
