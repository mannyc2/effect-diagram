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
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import kanban from "../drag-kanban-cards.ts"

export const part = "lane_14_character"
const model = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(kanban.text))

/** The choices, from the verbs in this process. */
export const choices = Effect.runSync(
  Agent.moves({ diagram: kanban.text, part }).pipe(
    Effect.provide(Layer.mergeAll(Agent.refs(), Text.layerBuiltin, Diagram.register([mermaid])))
  )
).choices

const encodeMermaid = Schema.encodeResult(mermaid.codec)

/** Each choice's board, as Mermaid: the drawings under the first. */
export const boards = Array.map(choices, (choice, i) => {
  const next = Patch.apply(Kanban)(model, choice.patch)
  if (Result.isFailure(next)) throw next.failure
  return {
    caption: `${i + 1}. ${choice.label}`,
    text: Result.getOrThrow(encodeMermaid(next.success))
  }
})

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Answer = Schema.fromJsonString(Schema.Struct({ choices: Schema.Array(Schema.Unknown) }))

const decodeAnswer = Schema.decodeEffect(Answer)

/** The same question asked of the bin, in `dir`. */
export const fromBin = Effect.fn("docs/drag-choices-sheet/fromBin")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  yield* fs.writeFileString(path.join(dir, "board.mmd"), kanban.text)
  const answer = yield* spawner.string(
    ChildProcess.make({
      cwd: dir
    })`bun --conditions=@effect-diagram/source ${yield* bin} moves board.mmd --part ${part}`
  )
  return (yield* decodeAnswer(answer)).choices
})
