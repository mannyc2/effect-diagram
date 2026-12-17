/**
 * Microbenchmarks of the draw hot path, a stage at a time, for a few types on two kinds of input: the corpus input
 * `typeDraw` measures (`bench/fixtures/types.json`, a documented Mermaid example), and the models the laws generate
 * (`Testing.arbitrary`: a fixed handful, one a size from 0 to 8, as the sizes of a law's run grow to 8). They say what
 * one draw of each costs and where in it; `bench/measure.ts` and its budgets stay the yardstick.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts'
 *   ED_BENCH_TYPES=packet,usecase bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts'
 *
 * The stages, each on one model a call (the generated models in turn, so a mean is a model's mean):
 *
 *   read    `Mermaid.read`: the text parsed and checked (corpus only: a generated model has no text)
 *   check   `Diagram.salvage` of the model's document: checked, and repaired where it must be
 *   layout  `Pipeline.prepare` and `Pipeline.fit`, run to their end in place (`Kernel.drain`): the type's drawing,
 *           fitted to the look's reading width; the `effect-diagram/layout` span of a draw
 *   paint   `Pipeline.finish` on that fitting: the look painted, the scene linted (overlaps, legibility), its
 *           problems gathered; the `effect-diagram/paint` span
 *   draw    `Diagram.drawTotal` whole, in Effect, measuring with `Testing.fixedText()` as the laws do
 *
 * `ED_BENCH_TYPES` names the types (`all` for every built-in one; flowchart, sequence, pie, packet and usecase unless
 * set), `ED_BENCH_MODELS` how many models are generated a type (9: sizes 0 to 8), `ED_BENCH_SEED` the seed of the
 * first (1; each next model takes the next seed), and `ED_BENCH_MS` how long each benchmark samples (500).
 *
 * The config (`./vitest.config.ts`) runs the files by Node's own loader, not Vite's module runner, whose export
 * getters would be timed with the code.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as fs from "node:fs"
import * as path from "node:path"
import { describe, test } from "vitest"
import * as Draw from "../../packages/core/src/internal/run/draw.ts"
import * as Pipeline from "../../packages/core/src/internal/run/pipeline.ts"

const DEFAULT_TYPES = ["flowchart", "sequence", "pie", "packet", "usecase"]

const count = (name: string, fallback: number): number => {
  const given = globalThis.Number(process.env[name] ?? globalThis.Number.NaN)
  return globalThis.Number.isInteger(given) && given > 0 ? given : fallback
}

const asked = Array.filter(String.split(process.env["ED_BENCH_TYPES"] ?? "", ","), String.isNonEmpty)
const codecs = Array.filter(
  Types.all,
  (codec) =>
    Array.contains(asked, "all") || Array.contains(asked.length === 0 ? DEFAULT_TYPES : asked, codec.diagram.name)
)
const MODELS = count("ED_BENCH_MODELS", 9)
const SEED = count("ED_BENCH_SEED", 1)
const options = { time: count("ED_BENCH_MS", 500), warmupTime: 100 }

/** The corpus inputs `typeDraw` measures: one documented Mermaid example a type. */
const Fixtures = Schema.fromJsonString(Schema.Struct({
  types: Schema.Array(Schema.Struct({
    name: Schema.String,
    fixture: Schema.Struct({ mermaid: Schema.String })
  }))
}))
const decodeFixtures = Schema.decodeEffect(Fixtures)
const fixtures = Effect.map(
  Effect.suspend(() =>
    decodeFixtures(fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/types.json"), "utf8"))
  ),
  (read) => read.types
)

/** The laws' text service, built once: a draw is timed, not the layer. */
const runtime = ManagedRuntime.make(Testing.fixedText())

type Codec = (typeof Types.all)[number]

/** What a model's stages are made from: its type, its document as `salvage` reads it, and the laws' measure. */
interface Input {
  readonly codec: Codec
  readonly doc: unknown
  readonly measure: Parameters<typeof Pipeline.prepare>[2]["measure"]
}

/** A model with what its stages are made from: the document is its Schema's encoding. */
const inputOf = (codec: Codec, model: unknown) =>
  Effect.gen(function*() {
    const measure = yield* Draw.measureFor(Look.standard)
    const doc = yield* Schema.encodeUnknownEffect(codec.diagram.schema)(model)
    return stagesOf(model, { codec, doc, measure })
  })

/** One model's stages, each ready to time: what a stage needs from the one before is made here, outside the timing. */
const stagesOf = (model: unknown, { codec, doc, measure }: Input) => {
  const diagram: Diagram.Diagram<unknown, unknown> = codec.diagram
  const salvage = Diagram.salvage
  const drawTotal = Diagram.drawTotal
  const prepare = Pipeline.prepare
  const fit = Pipeline.fit
  const finish = Pipeline.finish
  const drain = Kernel.drain
  const units = Kernel.limits().maxUnits
  const look = Look.standard
  const prepared = prepare(diagram, model, { look, measure })
  const fitted = Option.getOrThrow(drain(fit(diagram, model, prepared), units))
  return {
    marks: finish(diagram, model, prepared, fitted).scene.marks.length,
    check: () => {
      salvage(diagram, doc)
    },
    layout: () => {
      drain(fit(diagram, model, prepare(diagram, model, { look, measure })), units)
    },
    paint: () => {
      finish(diagram, model, prepared, fitted)
    },
    draw: () => runtime.runPromise(drawTotal(diagram, model, { look }))
  }
}

/** A law run's largest size: its models grow to it (`packages/testing/src/internal/testing/run.ts`). */
const SIZE = 8

/** The generated models of a type: `MODELS` of them, their sizes spread from 0 to `SIZE` as a law run's are. */
const generated = (codec: Codec) =>
  Effect.map(
    Effect.forEach(
      Array.range(0, MODELS - 1),
      (i) =>
        Arbitrary.sampleEffect(Testing.arbitrary(codec.diagram), {
          count: 1,
          seed: SEED + i,
          size: MODELS === 1 ? SIZE : Math.round((i * SIZE) / (MODELS - 1))
        }),
      { concurrency: 1 }
    ),
    Array.flatten
  )

/** Each call runs the next of `runs`, in turn: over many calls, the mean is one run's mean. */
const inTurn = <A>(runs: ReadonlyArray<() => A>) => {
  const state = { next: 0 }
  return (): A | undefined => runs[state.next++ % runs.length]?.()
}

const mean = (ns: ReadonlyArray<number>): number => (ns.length === 0 ? 0 : Math.round(Number.sumAll(ns) / ns.length))

for (const codec of codecs) {
  const name = codec.diagram.name
  describe(name, () => {
    test("corpus", async ({ bench, skip }) => {
      const all = await Effect.runPromise(fixtures)
      const text = Array.findFirst(all, (type) => type.name === name)
      if (Option.isNone(text)) return skip(`bench/fixtures/types.json has no ${name}`)
      const mermaid = text.value.fixture.mermaid
      const reader = Mermaid.read([codec])
      const read = reader(mermaid)
      if (Result.isFailure(read)) return skip(`the ${name} fixture does not read`)
      const stages = await runtime.runPromise(inputOf(codec, read.success.model))
      const marks = `${stages.marks} marks`
      await bench.compare(
        bench(`${name} corpus read (${marks})`, () => {
          reader(mermaid)
        }),
        bench(`${name} corpus check (${marks})`, stages.check),
        bench(`${name} corpus layout (${marks})`, stages.layout),
        bench(`${name} corpus paint (${marks})`, stages.paint),
        bench(`${name} corpus draw (${marks})`, stages.draw),
        options
      )
    })

    test("generated", async ({ bench }) => {
      const models = await Effect.runPromise(generated(codec))
      const each = await runtime.runPromise(
        Effect.forEach(models, (model) => inputOf(codec, model), { concurrency: 1 })
      )
      const sizes = Array.map(each, (stages) => stages.marks)
      const marks = `${models.length} models, ${mean(sizes)} marks a model, ${Math.max(0, ...sizes)} at most`
      await bench.compare(
        bench(`${name} generated check (${marks})`, inTurn(Array.map(each, (stages) => stages.check))),
        bench(`${name} generated layout (${marks})`, inTurn(Array.map(each, (stages) => stages.layout))),
        bench(`${name} generated paint (${marks})`, inTurn(Array.map(each, (stages) => stages.paint))),
        bench(`${name} generated draw (${marks})`, inTurn(Array.map(each, (stages) => stages.draw))),
        options
      )
    })
  })
}
