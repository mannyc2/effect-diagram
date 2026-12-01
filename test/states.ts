/**
 * The states test/Motion.test.ts holds the motion laws between, which `TestStates` edits and walks. Each type's are
 * Mermaid's documented examples of it (test/corpus), with the package's own diagrams for the flowchart, kept where
 * the type's own check finds no error in them, and random models drawn from its Schema. Each of dragology's examples
 * rebuilt on the library has the states its own drags reach.
 */
import { Effect, Result } from "effect"
import { readdirSync } from "node:fs"
import { Problem } from "effect-diagram"
import { type Example, EXAMPLES, LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { TestStates } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid, TYPES } from "./reading.ts"

const isChecked = (model: Flowchart.Model): boolean => Problem.errors(Flowchart.type.check(model)).length === 0

/** The package's own diagrams, each a flowchart: three of the labels bank's, the PTR feeds and every record of where a payment is recorded. */
const OWN: ReadonlyArray<Flowchart.Model> = [LabelsBank.links, LabelsBank.flowing, LabelsBank.explained, Ptr.feeds, Where.everyRecord]

/** Every documented example of every type that reads and passes its type's check, and the package's own diagrams, by the type's name. */
export const SEEDS: ReadonlyMap<string, ReadonlyArray<TestStates.State>> = (() => {
  const all = new Map<string, Array<TestStates.State>>()
  const add = (state: TestStates.State): void => {
    all.set(state.type.name, [...(all.get(state.type.name) ?? []), state])
  }
  for (const file of readdirSync(new URL("./corpus/", import.meta.url)).filter((each) => each.endsWith("-docs.json"))) {
    for (const text of corpus(file.slice(0, -"-docs.json".length))) {
      // Render checks the model and refuses one with an error.
      const rendered = renderMermaid(text)
      if (Result.isSuccess(rendered)) add({ type: rendered.success.type, model: rendered.success.model })
    }
  }
  for (const model of OWN) if (isChecked(model)) add({ type: Flowchart.type, model })
  return all
})()

/** Each of dragology's examples with the states its drags reach: its first, and each the first 100 drags drop and its check passes. */
export const DRAGGED: ReadonlyArray<Readonly<{ example: Example.Any; states: ReadonlyArray<unknown> }>> = EXAMPLES.map((example) => ({
  example,
  states: TestStates.dragged(example, { actions: 100 })
}))

/**
 * Of 24 random models of each type, drawn from its Schema with each field that names a part naming one the model
 * holds, those its check accepts and it draws (`TestStates.models`), by the type's name: none for a type whose random
 * models its check refuses.
 */
export const MODELS: ReadonlyMap<string, ReadonlyArray<TestStates.State>> = new Map(
  TYPES.map((module) => [module.type.name, Effect.runSync(TestStates.models(module, { count: 24, seed: `laws ${module.type.name}` })).map((model) => ({ type: module.type, model }))])
)
