// Seeded valid models for every type. `Testing.arbitrary` draws random models from a type's Schema, joins their
// references with the checker's own fixes and keeps only the models that check; sampled with a seed, the same models
// come every run, so a model that fails is named by its seed and its place. Each is drawn at 390 px, and a drawing's
// errors are what a property test would report.
import * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import { codecs, keys } from "../../src/types.ts"

export const seed = 7

/** Models of a type for the seed, three unless asked; a longer sample starts with the same models. */
export const sample = <M, E>(diagram: Diagram.Diagram<M, E>, count = 3) =>
  Arbitrary.sampleEffect(Testing.arbitrary(diagram), { count, seed, size: 8 })

/** Every type's sample, drawn: how many models came, how many parts they have, and the errors drawing raised. */
export const every = Effect.forEach(keys, (key) =>
  Effect.gen(function*() {
    const diagram = codecs[key].diagram
    const models = yield* sample(diagram)
    const drawn = yield* Effect.forEach(models, (model) => Diagram.draw(diagram)(model, { width: 390 }), {
      concurrency: 1
    })
    return {
      key,
      models: models.length,
      marks: drawn.map((d) => d.scene.marks.length),
      errors: drawn.flatMap((d) => d.problems.filter(Problem.isError).map((p) => p.code))
    }
  }), { concurrency: 1 }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))

const strings = (v: unknown): ReadonlyArray<string> =>
  typeof v === "string"
    ? [v]
    : Array.isArray(v)
    ? v.flatMap(strings)
    : typeof v === "object" && v !== null
    ? Object.values(v).flatMap(strings)
    : []

/** Whether a model's strings are all whole UTF-16 (a lone surrogate cannot be written to a UTF-8 file). */
export const wellFormed = (model: unknown): boolean => strings(model).every((s) => !/\p{Cs}/u.test(s))
