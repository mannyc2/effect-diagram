/**
 * Microbenchmarks of `Data.check` (`Diagram.check`): a type's documents decoded and checked against its model Schema.
 * Each type has the corpus input `typeDraw` measures (`bench/fixtures/types.json`) and the largest of the models
 * the laws generate, each as three documents:
 *
 *   valid     the model's own encoding: the model comes back
 *   mistyped  the same with the last element of its last non-empty collection a number: one error, at the far end
 *   unknown   the same with a field the Schema does not name: a warning, and the model
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts bench/micro/check.bench.ts'
 *   ED_BENCH_TYPES=all bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts bench/micro/check.bench.ts'
 *   ED_SCHEMA_JIT=1 bash -lc '...'     (Effect's JIT schema compiler on, as a host that allows eval can have it)
 */
import * as Data from "effect-diagram/Data"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as fs from "node:fs"
import * as path from "node:path"
import { describe, test } from "vitest"

if (process.env["ED_SCHEMA_JIT"] === "1") await import("effect/schema/SchemaJITCompiler/enable")

const DEFAULT_TYPES = ["flowchart", "sequence", "xychart", "architecture", "gantt", "sankey"]
const asked = Array.filter(String.split(process.env["ED_BENCH_TYPES"] ?? "", ","), String.isNonEmpty)
const codecs = Array.filter(
  Types.all,
  (codec) =>
    Array.contains(asked, "all") || Array.contains(asked.length === 0 ? DEFAULT_TYPES : asked, codec.diagram.name)
)
const options = { time: globalThis.Number(process.env["ED_BENCH_MS"] ?? 500), warmupTime: 200 }

type Codec = (typeof Types.all)[number]
type Doc = { readonly [key: string]: unknown }

const Fixtures = Schema.fromJsonString(Schema.Struct({
  types: Schema.Array(Schema.Struct({
    name: Schema.String,
    fixture: Schema.Struct({ mermaid: Schema.String })
  }))
}))
const fixtures = Result.getOrThrow(
  Schema.decodeResult(Fixtures)(fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/types.json"), "utf8"))
).types

/** A model as plain JSON, as a document arrives: no class instance, and nothing shared. */
const docOf = (codec: Codec, model: unknown): Doc =>
  JSON.parse(JSON.stringify(Result.getOrThrow(Schema.encodeUnknownResult(codec.diagram.schema)(model))))

const corpus = (codec: Codec): Option.Option<Doc> =>
  Array.findFirst(fixtures, (type) => type.name === codec.diagram.name).pipe(
    Option.flatMap((type) => Result.getSuccess(Mermaid.read([codec])(type.fixture.mermaid))),
    Option.map((read) => docOf(codec, read.model))
  )

/** Of 20 models a law run at its largest size can draw, the one with the most parts: many are empty. */
const generated = (codec: Codec): Doc => {
  const sample = Arbitrary.sampleEffect(Testing.arbitrary(codec.diagram), { count: 20, seed: 1, size: 8 })
  const docs = Array.map(Effect.runSync(sample), (model) => docOf(codec, model))
  return Array.reduce(docs, {}, (most: Doc, doc) => (sizeOf(codec, doc) > sizeOf(codec, most) ? doc : most))
}

const mistyped = (codec: Codec, doc: Doc): Doc => {
  const held = Array.findLast(codec.diagram.catalog.collections, (c) => {
    const elements = doc[c.key]
    return Array.isArray(elements) && elements.length > 0
  })
  return Option.match(held, {
    onNone: () => ({ ...doc, title: 42 }),
    onSome: ({ key }) => {
      const elements = doc[key]
      return { ...doc, [key]: [...(Array.isArray(elements) ? elements.slice(0, -1) : []), 42] }
    }
  })
}

const sizeOf = (codec: Codec, doc: Doc): number =>
  Array.reduce(codec.diagram.catalog.collections, 0, (n, c) => {
    const elements = doc[c.key]
    return n + (Array.isArray(elements) ? elements.length : 0)
  })

for (const codec of codecs) {
  const name = codec.diagram.name
  const schema: Schema.Codec<unknown, unknown> = codec.diagram.schema
  describe(name, () => {
    const inputs = [
      ...Array.map(Option.toArray(corpus(codec)), (doc) => ["corpus", doc] as const),
      ["generated", generated(codec)] as const
    ]
    for (const [what, doc] of inputs) {
      test(what, async ({ bench }) => {
        const bad = mistyped(codec, doc)
        const extra = { ...doc, notAField: 1 }
        const ok = Result.isSuccess(Data.check(schema, doc))
        if (!ok || Result.isSuccess(Data.check(schema, bad)) || Result.isFailure(Data.check(schema, extra))) {
          throw new Error(`${name} ${what}: a document checks as it should not`)
        }
        const parts = `${sizeOf(codec, doc)} parts`
        await bench.compare(
          bench(`${name} ${what} valid (${parts})`, () => {
            Data.check(schema, doc)
          }),
          bench(`${name} ${what} mistyped (${parts})`, () => {
            Data.check(schema, bad)
          }),
          bench(`${name} ${what} unknown (${parts})`, () => {
            Data.check(schema, extra)
          }),
          options
        )
      })
    }
  })
}
