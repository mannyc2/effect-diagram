// Every state one drag can leave, as data. The drags come from the type's Schema (cards are an ordered collection
// with a ref to their column), so the states a card can reach are known before any pointer moves: each with its
// label and the JSON Patch that makes it. The agent's `moves` verb answers them, and so does the bin:
//
//   effect-diagram moves board.mmd --part lane_14_character
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Patch from "effect-diagram/Patch"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import { mermaid } from "effect-diagram/types/kanban/mermaid"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import kanban from "../drag-kanban-cards.ts"

export const part = "lane_14_character"
const model = Schema.decodeSync(mermaid.codec)(kanban.text)

/** The choices, from the verbs in this process. */
export const choices = Effect.runSync(
  Agent.moves({ diagram: kanban.text, part }).pipe(
    Effect.provide(Layer.mergeAll(Agent.refs(), Text.layerBuiltin, Diagram.register([mermaid])))
  )
).choices

/** Each choice's board, as Mermaid: the drawings under the first. */
export const boards = choices.map((choice, i) => {
  const next = Patch.apply(Kanban)(model, choice.patch)
  if (Result.isFailure(next)) throw next.failure
  return { caption: `${i + 1}. ${choice.label}`, text: Schema.encodeSync(mermaid.codec)(next.success) }
})

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const Answer = Schema.fromJsonString(Schema.Struct({ choices: Schema.Array(Schema.Unknown) }))

/** The same question asked of the bin, in `dir`. */
export const fromBin = (dir: string) => {
  writeFileSync(join(dir, "board.mmd"), kanban.text)
  const args = ["moves", "board.mmd", "--part", part]
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })
  return Schema.decodeSync(Answer)(run.stdout).choices
}
