/**
 * A readable Markdown table of every number in a measure.ts JSON, with each method and its noise.
 *
 *   bun bench/report.ts --in <run.json> --out <run.md> [--calibration calibration.json] [--repeat run2.json] [--against baseline.json]
 *
 * --repeat adds a second run of the same tree and the run-to-run change of each headline number (its noise).
 * --against adds another run's headline numbers and the change, for a spike against the baseline.
 *
 * The sections are in bench/report/: the head and headline numbers, the generic measures, the probes, the calibration.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import { flag, home } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Json from "./lib/json.ts"
import { calibration } from "./report/calibration.ts"
import { type Loose, ok } from "./report/format.ts"
import { bytes, examples, exports, loc, ready, tests } from "./report/generic.ts"
import { header, headlines, type Other } from "./report/head.ts"
import { drag, elements, first, heap, layout, typeDraw } from "./report/probes.ts"

const USAGE =
  "usage: report.ts --in <run.json> --out <run.md> [--calibration c.json] [--repeat run2.json] [--against base.json]"

/** A JSON file named on the command line, read field by field. */
const readRun = Effect.fn("bench/report/readRun")(function*(file: string) {
  const run: Loose = yield* Json.read(yield* home(file))
  return run
})

/** The run named by `--name`, with its file's name, when one is. */
const other = Effect.fn("bench/report/other")(function*(name: string) {
  const path = yield* Path.Path
  const file = flag(name)
  if (file === undefined) return Option.none<Other>()
  return Option.some<Other>({ name: path.basename(file), run: yield* readRun(file) })
})

/** A measure's section when it ran and came back ok, else nothing. */
const section = (m: Loose, write: (m: Loose) => ReadonlyArray<string>): ReadonlyArray<string> => ok(m) ? write(m) : []

Host.main(Effect.gen(function*() {
  const inFile = flag("--in")
  const outFile = flag("--out")
  if (inFile === undefined || outFile === undefined) {
    yield* Console.error(USAGE)
    return yield* new Host.Stop({ code: 1 })
  }
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const run = yield* readRun(inFile)
  const calFile = flag("--calibration")
  const cal = calFile === undefined ? Option.none<Loose>() : Option.some<Loose>(yield* readRun(calFile))
  const against = yield* other("--against")
  const repeat = yield* other("--repeat")
  const M = run.measures
  const lines = [
    ...header(run, path.basename(inFile)),
    ...headlines(run, repeat, against),
    ...section(M.loc, loc),
    ...section(M.bytes, bytes),
    ...section(M.exports, exports),
    ...section(M.examples, examples),
    ...section(M.tests, tests),
    ...section(M.ready, ready),
    ...section(M.layout, layout),
    ...section(M.drag, drag),
    ...section(M.heap, heap),
    ...section(M.elements, elements),
    ...Array.flatMap(["firstDraw", "firstBoard"] as const, (what) => section(M[what], (F) => first(what, F))),
    ...section(M.typeDraw, typeDraw),
    ...Option.match(cal, { onNone: () => [], onSome: calibration })
  ]
  yield* fs.writeFileString(yield* home(outFile), `${Array.join(lines, "\n")}\n`)
  yield* Console.log(`wrote ${outFile}`)
}))
