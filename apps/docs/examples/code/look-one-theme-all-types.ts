// One look over every type. A look's palette names colours by the job they do (text, edge, accent, the series), and
// every type paints with those names, so one table of a design system's tokens themes all 33. Each type's guide
// example (what `effect-diagram guide --type <type>` answers) drawn in the USWDS look, light and dark, at a phone's
// width and a desktop's.
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import { codecs, keys } from "../../src/types.ts"
import { uswds } from "./look-uswds-tokens.ts"

export const look = Look.merge(Look.standard, uswds)

/** Each type's guide example as the docs read JSON: its type and its model. */
export const texts = keys.map((key) => ({
  key,
  text: JSON.stringify({ type: codecs[key].diagram.name, model: codecs[key].diagram.guide.example }, null, 2)
}))

/** Every type drawn in the look at both widths: its text colour in each scheme, and what drawing found. */
export const drawn = keys.flatMap((key) =>
  [390, 1440].map((width) => {
    const d = codecs[key].diagram
    const { problems, scene } = Effect.runSync(
      Diagram.draw(d)(d.guide.example, { width, look }).pipe(
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
      )
    )
    return { key, width, text: scene.palette["text"], problems: problems.filter((p) => p.severity !== "info") }
  })
)

const everyPart = Look.merge(look, { rules: [{ when: {}, set: { fill: "danger", stroke: "danger" } }] })
/** The types whose drawing a rule that picks every part leaves as it was: a look's rules don't reach them yet. */
export const ignoringRules = keys.filter((key) => {
  const d = codecs[key].diagram
  const paints = (l: Look.Look) =>
    Effect.runSync(
      Diagram.draw(d)(d.guide.example, { width: 1440, look: l }).pipe(
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
      )
    ).scene.marks.map((m) => JSON.stringify(m.paint)).join("\n")
  return paints(look) === paints(everyPart)
})
