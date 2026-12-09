// An agent picks a drag state, through the verbs `effect-diagram mcp` serves. No model is called: the agent's side
// is written down. It asks `moves` where the newest untriaged issue can go: each state comes numbered, in words, with
// its patch. The issue reports a bug, so the agent picks the state that moves it into Bug and sends that patch to
// `edit`, which checks and applies it.
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import issues from "../kanban-effect-issues.ts"

export const model = Schema.decodeSync(Schema.fromJsonString(Kanban))(issues.text)
const host = Layer.mergeAll(Agent.refs(), Text.layerBuiltin, Text.layerFontsBuiltin, Diagram.register([Kanban]))

/** The session: the numbered states, the one the agent picks, and what the edit answers. */
export const session = Effect.gen(function*() {
  const card = model.cards.find((c) => c.column === "untriaged")
  if (card === undefined) return yield* Effect.die(new Error("no untriaged issue"))
  const diagram = { type: "kanban", model: Schema.encodeSync(Kanban)(model) }
  const moves = yield* Agent.moves({ diagram, part: `/cards/${card.id}` })
  const numbered = moves.choices.map((c, i) => `${i + 1}. ${c.label}`)
  const picked = moves.choices.findIndex((c) => c.key === "into:column:columns/bug")
  const choice = moves.choices[picked]
  if (choice === undefined) return yield* Effect.die(new Error("no move into Bug"))
  const edited = yield* Agent.edit({ diagram, ops: choice.patch, reply: "none" })
  return { card: card.id, numbered, picked: picked + 1, patch: choice.patch, ok: edited.ok, changes: edited.changes }
}).pipe(Effect.provide(host))
