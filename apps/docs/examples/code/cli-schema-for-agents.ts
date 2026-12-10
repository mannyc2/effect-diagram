// A type's Schema for an agent's prompt. `effect-diagram guide --type gantt` answers with the type's JSON Schema
// (draft 2020-12, generated from the Effect Schema the type is), an example in the line form, and every problem
// code the type can raise with what fixes it: what an agent needs to write a model that checks.
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)

export const Answer = Schema.fromJsonString(Schema.Struct({
  schema: Schema.Struct({ dialect: Schema.String, schema: Schema.Record(Schema.String, Schema.Unknown) }),
  example: Schema.String,
  codes: Schema.Array(Schema.Struct({ code: Schema.String, summary: Schema.String }))
}))

const decodeAnswer = Schema.decodeEffect(Answer)

/** What the bin answers for a type. */
export const guide = Effect.fn("docs/cli-schema-for-agents/guide")(function*(type: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const answer = yield* spawner.string(
    ChildProcess.make`bun --conditions=@effect-diagram/source ${yield* bin} guide --type ${type}`
  )
  return yield* decodeAnswer(answer)
})
