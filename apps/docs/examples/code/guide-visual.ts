// The entry point: the one place that names providers. `Layers.headless` is the measure, the fonts and the layout
// engines, with no platform, so this runs on a server, in a browser and in a test.
import * as Layers from "effect-diagram/Layers"
import * as Effect from "effect/Effect"
import { places, problems, svg } from "../../guides/visual/card.ts"
import { figure, forms } from "../../guides/visual/ferries.ts"

export const main = Effect.all({ svg, problems, places, figure, forms }, { concurrency: 1 }).pipe(
  Effect.provide(Layers.headless)
)

// A script ends with `Effect.runPromise(main)`: `main` asks for nothing more, which its type says
// (`Effect<..., LayoutError, never>`).
