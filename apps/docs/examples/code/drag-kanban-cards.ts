// A drag on a board, as a hand makes it. The kanban's Schema marks cards as a collection with an order and a ref to
// their column, so the moves follow: into any column, to any place in it. The page keeps a drop by answering
// `accept`; here it keeps every drop and writes down what it was asked.
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import { mermaid } from "effect-diagram/types/kanban/mermaid"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import example, { cardOf, lanes } from "../drag-kanban-cards.ts"

export const model = Schema.decodeSync(mermaid.codec)(example.text)

/** Drags one lane's card into the Merged column and drops it; returns what the page was asked and the board after. */
export const mergeLane = (lane: string) =>
  Effect.gen(function*() {
    const asked: Array<{ readonly by: string; readonly patch: unknown }> = []
    const board = yield* Testing.TestSession.make(Kanban)(model, {
      animate: false,
      accept: (change) => Effect.sync(() => asked.push({ by: change.by, patch: change.patch })).pipe(Effect.as(true))
    })
    // Picked up, carried over the first merged lane, and let go there.
    const card = yield* board.at(`cards/${cardOf(lane)}`)
    yield* board.drag(card, yield* board.at(`cards/${cardOf(lanes.find((l) => l.merged)?.lane ?? "")}`))
    const after = yield* board.state
    return { asked, column: after.model.cards.find((c) => c.id === cardOf(lane))?.column, version: after.version }
  }).pipe(
    Effect.scoped,
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
    Effect.provide(TestClock.layer())
  )
