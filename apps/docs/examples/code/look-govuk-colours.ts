// A second public design system as a look: GOV.UK Frontend's colours. Its functional colours name a palette colour
// for each job (text, brand, border, link, error), and those are the look's light palette. GOV.UK Frontend has no
// dark scheme, so the look themes light alone and keeps the standard dark palette. Three jobs move from GOV.UK's
// own: shapes' outlines take black at tint-50 (its border, tint-80, is a divider's 1.5:1, and an outline must reach
// 3:1), the fills under them black at tint-95 (its secondary background), and lines between parts black at tint-25.
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { prepare } from "../../src/draw.ts"
import { dataJson } from "../../src/files.ts"
import c4 from "../c4-library-context.ts"
import swimlane from "../swimlane-release.ts"

const { value } = dataJson(
  "govuk-colours.json",
  Schema.Struct({
    palette: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String)),
    functional: Schema.Record(
      Schema.String,
      Schema.Struct({ name: Schema.String, variant: Schema.optionalKey(Schema.String) })
    )
  })
)
const colour = (name: string, variant = "primary"): string => {
  const c = name === "white" ? "#ffffff" : value.palette[name]?.[variant]
  if (c === undefined) throw new Error(`govuk-colours.json has no ${name} ${variant}`)
  return c
}
/** A functional colour: the job GOV.UK names, and the palette colour it gives that job. */
const job = (name: string): string => {
  const f = value.functional[name]
  if (f === undefined) throw new Error(`govuk-colours.json has no functional colour ${name}`)
  return colour(f.name, f.variant)
}

export const govuk: Look.Override = {
  name: "govuk",
  light: {
    canvas: job("body-background"),
    surface: job("body-background"),
    subtle: job("secondary-background"),
    muted: job("secondary-background"),
    grid: job("border"),
    border: colour("black", "tint-50"),
    edge: colour("black", "tint-25"),
    strong: job("text"),
    text: job("text"),
    text2: job("secondary-text"),
    textOnAccent: job("inverse-text"),
    accent: job("brand"),
    accentTint: job("surface-background"),
    accentLine: job("brand"),
    accentText: job("link"),
    danger: job("error"),
    dangerTint: colour("red", "tint-95"),
    warning: colour("orange", "shade-25"),
    success: job("success"),
    categorical: [
      colour("blue"),
      colour("green"),
      colour("purple"),
      colour("magenta", "shade-25"),
      colour("brown"),
      colour("teal", "shade-25")
    ]
  }
}
export const look = Look.merge(Look.standard, govuk)
export const audit = Look.audit(look)

/** The same look over the two models: what each draw found at 390 px. */
export const two = Array.map([c4, swimlane], (e) => {
  const p = prepare(e.format, e.text, e.types[0] as Parameters<typeof prepare>[2])
  const drawn = Effect.runSync(
    Diagram.draw(p.diagram)(p.checked, { width: 390, look }).pipe(
      Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
    )
  )
  return { type: e.types[0], problems: drawn.problems }
})
