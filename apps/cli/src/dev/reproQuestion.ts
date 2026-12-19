/**
 * The questions about a reproducer (`./questions.ts`): `repro`, which makes one, and `repro-run`, which runs what it
 * recorded again and says whether the same came out (`./repro.ts`).
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { from, unreadable, writeTo } from "./asking.ts"
import * as Bundle from "./bundle.ts"
import { question } from "./question.ts"
import * as Repro from "./repro.ts"
import * as Stats from "./stats.ts"
import { SPAN_LOGS } from "./telemetry.ts"
import * as Page from "./workbench/page.ts"
import * as Report from "./workbench/report.ts"
import { isUnanswered, load, Unanswered } from "./workbench/source.ts"
import * as Text from "./workbench/text.ts"

/** A run's name as a file's. */
const slug = (run: string): string => String.replace(run, /[^\w.-]+/g, "_")

/** A bundle's reproducer, with the recipe that runs it again where there is one. */
const zipOf = Effect.fnUntraced(
  function*(bundle: Observe.TraceBundle, source: string | undefined, recipe: Option.Option<Repro.Recipe>) {
    const runs = yield* Effect.forEach(
      Option.toArray(recipe),
      (value) => Effect.map(Repro.textOf(value), (text) => [Repro.RECIPE_FILE, `${text}\n`] as const),
      { concurrency: 1 }
    )
    const extra = {
      "report.html": yield* Page.render(Report.make(bundle, { source: source ?? bundle.run })),
      "anomalies.md": `${Text.showAnomalies(Stats.anomalies(bundle))}\n`,
      ...Record.fromEntries(runs)
    }
    return {
      name: `repro-${slug(bundle.run)}.zip`,
      zip: yield* Bundle.repro(bundle, extra),
      files: Bundle.reproNames(extra)
    }
  }
)

/**
 * A run's reproducer, made and not written: the zip's bytes (`Bundle.repro`, with the workbench's report, the anomalies
 * and the recipe `repro-run` runs it again by), the files it holds, and the name `repro` writes it under unless told
 * (`repro-<run>.zip`). The recipe is by what the bundle alone says: it is asked over `GET` too, where a file a bundle
 * names must not be read.
 */
export const reproOf = Effect.fn("effect-diagram/dev/reproOf")(function*(source: string | undefined) {
  const bundle = yield* load(source)
  return yield* zipOf(bundle, source, yield* Repro.recipeIn(bundle))
})

/** A reproducer of a run, in one zip. */
export const repro = question({
  name: "repro",
  writes: "always",
  description: "A reproducer of the run in one zip, to attach to an issue: the bundle as NDJSON, its Perfetto, " +
    "speedscope and Jaeger forms, the match-stats and cache tables as CSV, the anomalies, the workbench's report " +
    "as one HTML file, a README, and, where the run says what it ran, the recipe `repro-run` runs it again by: a " +
    "law's or a soak's seed, or the model of the file the command drew.",
  input: Schema.Struct({
    from,
    out: Schema.optionalKey(Schema.String.annotate({ description: "The zip to write (repro-<run>.zip here)." }))
  }),
  output: Schema.Struct({ file: Schema.String, bytes: Schema.Int, files: Schema.Array(Schema.String) }),
  run: ({ from: source, out: file }) =>
    Effect.gen(function*() {
      const bundle = yield* load(source)
      const made = yield* zipOf(bundle, source, yield* Repro.recipeOf(bundle))
      return { file: yield* writeTo(file ?? made.name, made.zip), bytes: made.zip.length, files: made.files }
    }),
  show: ({ bytes, file, files }) =>
    `wrote ${file}: ${ByteSize.format(ByteSize.bytes(bytes))}\n${Array.join(Array.map(files, (f) => `  ${f}`), "\n")}`
})

/** The bundle and the recipe a reproducer's zip holds: its recipe where it has one, else what its bundle says. */
const unzipped = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const files = yield* Effect.flatMap(fs.readFile(file), Bundle.unzip)
  const named = (name: string) => Option.map(Array.findFirst(files, (f) => f.path === name), (f) => f.content)
  const bytes = yield* Effect.mapError(
    Effect.fromOption(named("bundle.ndjson")),
    () => new Unanswered({ message: `${file} holds no bundle.ndjson: it is no reproducer`, reason: "source" })
  )
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-repro-" })
  yield* fs.writeFile(`${folder}/bundle.ndjson`, bytes)
  const bundle = yield* Bundle.readBundle(`${folder}/bundle.ndjson`)
  const recipe = yield* Effect.transposeOption(
    Option.map(named(Repro.RECIPE_FILE), (text) => Repro.decodeRecipe(new TextDecoder().decode(text)))
  )
  return { bundle, recipe: Option.isSome(recipe) ? recipe : yield* Repro.recipeOf(bundle) }
}, Effect.scoped)

/** The run to run again and how: a reproducer's zip, or any source a question takes. */
const recorded = Effect.fnUntraced(function*(source: string | undefined) {
  if (source !== undefined && String.endsWith(".zip")(source)) {
    return yield* Effect.mapError(
      unzipped(source),
      (error) => (isUnanswered(error) ? error : unreadable(`no reproducer to read at ${source}`)(error))
    )
  }
  const bundle = yield* load(source)
  return { bundle, recipe: yield* Repro.recipeOf(bundle) }
})

/** A recorded run, run again. */
export const reproRun = question({
  name: "repro-run",
  // It runs the library over what a file says, so the workbench, which answers any page's `GET`, never does.
  writes: "always",
  description: "Runs a recorded run again and says whether the same came out: the draw, the law or soak seed, or the " +
    "board and what was done to it, under a fixed clock, and the two runs' problems, failed laws and finished " +
    "scenes compared. `from` may be a reproducer's zip. The fresh run's bundle is written to `out`, for " +
    "`geometry-diff`, `diff` or `slice` to ask.",
  input: Schema.Struct({
    from,
    out: Schema.optionalKey(
      Schema.String.annotate({ description: "The fresh run's bundle to write (.cache/telemetry/rerun-<run>.ndjson)." })
    )
  }),
  output: Schema.Struct({
    ...Repro.Reproduced.fields,
    recipe: Schema.Struct({ kind: Schema.String, type: Schema.String, seed: Schema.optionalKey(Schema.Int) }),
    freshBundle: Schema.String
  }),
  run: Effect.fn("effect-diagram/dev/reproRun")(function*({ from: source, out }) {
    const { bundle, recipe } = yield* recorded(source)
    if (Option.isNone(recipe)) {
      return yield* new Unanswered({
        message: `repro-run: ${bundle.run} does not say what it ran: it has no recipe (Repro.metaOf), no law's or ` +
          "soak's seed, and no draw of a file that is still here",
        reason: "source"
      })
    }
    const { fresh, recipe: ran, ...compared } = yield* Effect.mapError(
      Repro.rerunRepro(bundle, recipe.value),
      ({ message }) => new Unanswered({ message: `repro-run: ${message}`, reason: "source" })
    )
    const file = out ?? `${SPAN_LOGS}/rerun-${slug(bundle.run)}.ndjson`
    yield* Effect.mapError(
      Bundle.writeBundle(file, fresh),
      ({ reason }) => new Unanswered({ message: `could not write ${file}: ${reason}`, reason: "output" })
    )
    return {
      ...compared,
      recipe: { kind: ran._tag, type: ran.type, ...(Repro.isLaws(ran) ? { seed: ran.seed } : {}) },
      freshBundle: file
    }
  }),
  show: ({ diffSummary, freshBundle, recipe, reproduced }) =>
    Array.join([
      `${reproduced ? "reproduced" : "NOT reproduced"}: ${recipe.kind} of ${recipe.type}` +
      (recipe.seed === undefined ? "" : `, seed ${recipe.seed}`),
      diffSummary,
      `the fresh run: ${freshBundle}`
    ], "\n")
})
