// A board without a pointer. With `pin` on, the arrow keys walk every part in reading order (Home and End go to
// the ends) and pin the one they reach; Enter or Space picks up a part that moves and Escape puts it back. The
// board's camera zooms: `+` steps in about the middle and `0` resets. The board says each step aloud, a drop or a part
// put back and each zoom among them, and the view shows its words in its live region (`role="status"`) for a screen
// reader. Each kind of step is said at most once every 250 ms (`A11y.WINDOW_MS`), so the keys come 250 ms apart.
import * as A11y from "effect-diagram/A11y"
import * as Data from "effect-diagram/Data"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import uscis from "../flowchart-uscis-naturalization.ts"

export const keys = ["ArrowDown", "ArrowDown", "Enter", "Escape", "End", "Home", "+", "0"] as const

const decodeFlowchartYaml = Schema.decodeEffect(Data.codec(Flowchart, "yaml"))

/** Each key, what the live region said after it, and the board's camera (its zoom, then the point it centres). */
export const session = Effect.gen(function*() {
  const model = yield* decodeFlowchartYaml(uscis.text)
  const view = yield* TestBoard.make(Flowchart)(model, { animate: false, pin: true, width: 390 })
  const said: Array<readonly [key: string, said: string, camera: string]> = []
  for (const key of keys) {
    yield* key === "+" || key === "0" ? view.zoomKey(key) : view.key(key)
    const { x, y, zoom } = view.camera()
    said.push([key, view.said(), `${zoom} ${x} ${y}`])
    yield* view.frame(A11y.WINDOW_MS)
  }
  return said
}).pipe(
  Effect.scoped,
  Effect.provide(
    Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin).pipe(
      Layer.provideMerge(TestClock.layer())
    )
  )
)
