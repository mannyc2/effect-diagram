// The room picks the form. `Diagram.responsive` draws one model across a range of widths and finds where the form
// changes (by bisection); each form is drawn from the width it starts at. The page ships them all, and the view
// shows the one its box fits, so a resize re-forms instead of shrinking the words.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { prepareExample } from "../../src/draw.ts"
import uscis from "../flowchart-uscis-naturalization.ts"

const p = prepareExample(uscis)
const run = <A>(effect: Effect.Effect<A, never, Text.TextMetrics>) =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** Each form from 320 to 1440 px: where it starts, its name, and the smallest text it draws. */
export const forms = Array.map(run(Diagram.responsive(p.diagram)(p.checked, { min: 320, max: 1440 })), (f) => ({
  from: f.from,
  form: f.drawn.scene.fit.form,
  smallestText: f.drawn.scene.fit.smallestText
}))

/** The form one width gets. */
export const formAt = (width: number) => run(Diagram.draw(p.diagram)(p.checked, { width })).scene.fit.form
