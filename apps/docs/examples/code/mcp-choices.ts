// An agent picks a drag state, through the verbs `effect-diagram mcp` serves. No model is called: the agent's side
// is written down. It asks `moves` where the newest untriaged issue can go: each state comes numbered, in words, with
// its patch. The issue reports a bug, so the agent picks the state that moves it into Bug and sends that patch to
// `edit`, which checks and applies it.
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import issues from "../kanban-effect-issues.ts"

export const model = Result.getOrThrow(Schema.decodeResult(Schema.fromJsonString(Kanban.schema))(issues.text))
const host = Layer.mergeAll(Agent.refs(), Text.layerBuiltin, Text.layerFontsBuiltin, Diagram.register([Kanban]))

const encodeKanban = Schema.encodeEffect(Kanban.schema)

/** The session: the numbered states, the one the agent picks, and what the edit answers. */
export const session = Effect.gen(function*() {
  const card = Array.findFirst(model.cards, (c) => c.column === "untriaged")
  if (Option.isNone(card)) return yield* Effect.die(new Error("no untriaged issue"))
  const diagram = { type: "kanban", model: yield* encodeKanban(model) }
  const moves = yield* Agent.moves({ diagram, part: `/cards/${card.value.id}` })
  const numbered = Array.map(moves.choices, (c, i) => `${i + 1}. ${c.label}`)
  const found = Array.findFirstWithIndex(moves.choices, (c) => c.key === "into:column:columns/bug")
  if (Option.isNone(found)) return yield* Effect.die(new Error("no move into Bug"))
  const [choice, picked] = found.value
  const edited = yield* Agent.edit({ diagram, ops: choice.patch, reply: "none" })
  return {
    card: card.value.id,
    numbered,
    picked: picked + 1,
    patch: choice.patch,
    ok: edited.ok,
    changes: edited.changes
  }
}).pipe(Effect.provide(host))
