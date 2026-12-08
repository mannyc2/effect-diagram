// A type's Schema for an agent's prompt. `effect-diagram guide --type gantt` answers with the type's JSON Schema
// (draft 2020-12, generated from the Effect Schema the type is), an example in the line form, and every problem
// code the type can raise with what fixes it: what an agent needs to write a model that checks.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))

export const Answer = Schema.fromJsonString(Schema.Struct({
  schema: Schema.Struct({ dialect: Schema.String, schema: Schema.Record(Schema.String, Schema.Unknown) }),
  example: Schema.String,
  codes: Schema.Array(Schema.Struct({ code: Schema.String, summary: Schema.String }))
}))

/** What the bin answers for a type. */
export const guide = (type: string) => {
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, "guide", "--type", type], {
    encoding: "utf8"
  })
  return Schema.decodeSync(Answer)(run.stdout)
}
