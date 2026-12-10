// A large graph on a phone: zoom and pin instead of smaller words. Given the `zoom` feature (a value from
// `effect-diagram/ui`; a board without it loads none of its code), Control or Command with the wheel zooms about
// the pointer, a pinch zooms, `+` zooms about the middle and `0` resets, bounded so a quarter of the room still
// shows the drawing; with `pin` on, the arrow keys walk the parts and pin the one they reach. Neither lays the
// graph out again: a zoom moves the view (its `data-zoom`: scale, then pan) and a pin marks a part, so `cost()`
// counts no draw for either.
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import { zoom } from "effect-diagram/ui"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import graph from "../flowchart-effect-module-graph.ts"

export interface Step {
  readonly did: string
  readonly zoom: string
  readonly said: string
  readonly draws: number
}

const decodeMermaid = Schema.decodeEffect(mermaid.codec)

/** Each action on the board: the view's zoom after it, what the live region said, and the draws it ran. */
export const session = Effect.gen(function*() {
  const model = yield* decodeMermaid(graph.text)
  const view = yield* TestBoard.make(Flowchart)(model, { animate: false, pin: true, zoom, width: 390 })
  const steps: Array<Step> = []
  const note = (did: string) =>
    steps.push({ did, zoom: view.svg()["data-zoom"] ?? "", said: view.said(), draws: view.cost().draws })
  note("mounted")
  yield* view.zoomKey("+")
  note("+")
  yield* view.zoomKey("+")
  note("+")
  yield* view.wheel({ x: 100, y: 400 }, -200)
  note("Control and the wheel")
  yield* view.key("ArrowDown")
  note("ArrowDown")
  yield* view.zoomKey("0")
  note("0")
  return steps
}).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))
