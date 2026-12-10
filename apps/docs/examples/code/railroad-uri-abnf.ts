// Zooming a tall grammar on a phone without re-running layout. With `zoom` enabled on a board, `+` zooms about the
// middle, Control or Command with the wheel zooms about the pointer, and `0` resets: each updates `data-zoom` and
// keeps `cost().draws` at 0.
import * as Text from "effect-diagram/Text"
import { Railroad } from "effect-diagram/types/railroad"
import { mermaid } from "effect-diagram/types/railroad/mermaid"
import { zoom } from "effect-diagram/ui"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import uri from "../railroad-uri-abnf.ts"

export interface Step {
  readonly did: string
  readonly zoom: string
  readonly draws: number
}

const decodeMermaid = Schema.decodeEffect(mermaid.codec)

export const session = Effect.gen(function*() {
  const model = yield* decodeMermaid(uri.text)
  const view = yield* TestBoard.make(Railroad)(model, { animate: false, zoom, width: 390 })
  const steps: Array<Step> = []
  const note = (did: string) => steps.push({ did, zoom: view.svg()["data-zoom"] ?? "", draws: view.cost().draws })
  note("mounted")
  yield* view.zoomKey("+")
  note("+")
  yield* view.wheel({ x: 180, y: 600 }, -200)
  note("Control and the wheel")
  yield* view.zoomKey("0")
  note("0")
  return steps
}).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))
