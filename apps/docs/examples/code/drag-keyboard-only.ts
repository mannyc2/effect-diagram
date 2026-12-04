// The same drag with no pointer. With nothing held, the arrow keys walk the parts that move; Space picks one up,
// the arrows then go from target to target, and Space drops (Escape puts it back). `BoardView` says each step in
// its live region (`role="status"`), which a screen reader reads out. `TestBoard` mounts the view on Effect UI's
// test host, fires the keys at it, and reads back what the live region said.
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { model } from "./drag-kanban-cards.ts"

export const keys = ["ArrowRight", "ArrowRight", "Space", "ArrowRight", "Space"] as const

/** Each key, and what the live region said after it; then where the first card ended up. */
export const session = Effect.gen(function*() {
  const view = yield* TestBoard.make(Kanban)(model, { animate: false })
  const said: Array<readonly [key: string, said: string]> = []
  for (const key of keys) {
    yield* view.key(key)
    said.push([key, view.said()])
  }
  const after = yield* SubscriptionRef.get(view.board.state)
  return { said, column: after.model.cards[0]?.column, version: after.version }
}).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))
