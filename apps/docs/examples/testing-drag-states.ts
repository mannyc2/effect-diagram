import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { model, walked } from "./code/testing-drag-states.ts"
import issues from "./kanban-effect-issues.ts"

const states = Effect.runSync(walked)
const into = Array.filter(states, (s) => String.startsWith(s.state, "into:")).length

export default Example.make({
  id: "testing-drag-states",
  title: "Walk every state a drag can reach",
  types: ["kanban"],
  features: ["test", "drag"],
  level: 2,
  source: issues.source,
  story:
    `Effect's newest open issues (kanban-effect-issues; kanban-repo-issues, the catalog's source, has no example). Each of the ${model.cards.length} cards can be dragged to ${states.length} states in all: ${into} moves into another column and ${
      states.length - into
    } places in its own. The walk applies every one through the type's Schema and checks what it leaves, and none breaks the model; on the board, the same states are where each card can go.`,
  format: "json",
  text: issues.text,
  code: code("testing-drag-states.ts")
})
