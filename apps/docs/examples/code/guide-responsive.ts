// The entry point: the one place that names providers. `Layers.headless` is the measure, the fonts and the layout
// engines, with no platform. A script ends with `Bun.write("refund.html", (await Effect.runPromise(main)).page)`.
import * as Layers from "effect-diagram/Layers"
import * as Effect from "effect/Effect"
import { forms, graphic, page } from "../../guides/responsive/page.ts"

export const main = Effect.all({ forms, graphic, page }, { concurrency: 1 }).pipe(Effect.provide(Layers.headless))
