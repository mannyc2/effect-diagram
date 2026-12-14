// Walk every state a drag can reach. For each card on the board, the drags the type generates from the drawing
// (`Drag.generate`) reach a list of states (`Drag.reach`, the keyboard's order), each a patch; every patch is applied
// through the type's Schema and the result checked, so a state that would break the model fails here, not in a
// reader's hands.
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/DragV1"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import issues from "../kanban-effect-issues.ts"

export const model = Result.getOrThrow(Schema.decodeResult(Schema.fromJsonString(Kanban.schema))(issues.text))

/** Every card's reachable states, each applied and checked: the state's key and the errors it leaves. */
export const walked = Effect.gen(function*() {
  const { scene } = yield* Diagram.draw(Kanban, model, { width: 960 })
  return Array.flatMap(
    model.cards,
    (card) =>
      Array.map(
        Drag.reach(
          Drag.generate(Diagram.dragTargetV1(Kanban))(model, scene, { collection: "cards", id: card.id ?? "" }).all
        ),
        (choice) => {
          const next = Patch.apply(Kanban)(model, choice.patch)
          const errors = Result.isSuccess(next)
            ? Array.map(Array.filter(Diagram.problems(Kanban, next.success), Problem.isError), (p) => p.code)
            : ["refused"]
          return { card: card.id, state: choice.key, errors }
        }
      )
  )
}).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
