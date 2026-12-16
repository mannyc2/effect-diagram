// The repair's entry point: the one place that names providers.
import * as Layers from "effect-diagram/Layers"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { answer, drawAndRepair, repaired } from "../../guides/check-and-fix/repair.ts"

// A draw asks for `Text.TextMetrics`; `Layers.headless` provides it, with the fonts and the layout engines.
export const main = repaired.pipe(Effect.provide(Layers.headless))

// A bug is not a problem. Under a text service that dies, the same program ends in a defect, whatever its input:
// its `Exit` is a failure whose cause `Cause.hasDies`, and `Cause.squash` gives back the very error.
export const down = new Error("the text service is down")
export const layerDown = Layer.succeed(Text.TextMetrics, Text.TextMetrics.of({ prepare: () => Effect.die(down) }))
export const underDown = Effect.exit(drawAndRepair(answer, 640).pipe(Effect.provide(layerDown)))
