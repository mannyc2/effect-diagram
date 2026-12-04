// A board without a pointer. With `pin` on, the arrow keys walk every part in reading order (Home and End go to
// the ends) and pin the one they reach; Enter or Space picks up a part that moves and Escape puts it back. The view
// says each step in its live region (`role="status"`) for a screen reader. Zoom has no key: the wheel and a pinch
// zoom a board, the keyboard does not yet.
import * as Data from "effect-diagram/Data"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import uscis from "../flowchart-uscis-naturalization.ts"

export const keys = ["ArrowDown", "ArrowDown", "Enter", "Escape", "End", "Home"] as const

/** Each key, and what the live region said after it. */
export const session = Effect.gen(function*() {
  const view = yield* TestBoard.make(Flowchart)(Schema.decodeSync(Data.codec(Flowchart, "yaml"))(uscis.text), {
    animate: false,
    pin: true
  })
  const said: Array<readonly [key: string, said: string]> = []
  for (const key of keys) {
    yield* view.key(key)
    said.push([key, view.said()])
  }
  return said
}).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))
