// A look from a public design system's tokens. A look is data: a palette for light and one for dark, each colour
// named by the job it does (text, edge, accent), so a theme is a table from those jobs to the system's tokens. The
// same look then draws any type, and `Look.audit` measures every pair it promises: 4.5:1 for text, 3:1 for lines.
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { prepare } from "../../src/draw.ts"
import { dataJson } from "../../src/files.ts"
import er from "../er-osm-elements.ts"
import flowchart from "../flowchart-format-render.ts"
import gantt from "../gantt-rewrite-lanes.ts"
import pie from "../pie-corpus-by-type.ts"
import sequence from "../sequence-oauth-pkce.ts"
import xychart from "../xychart-bytes-vs-budget.ts"

const { value } = dataJson(
  "uswds-theme-colors.json",
  Schema.Struct({
    tokens: Schema.Record(Schema.String, Schema.Struct({ system: Schema.String, value: Schema.String }))
  })
)
const token = (name: string): string => {
  const t = value.tokens[name]
  if (t === undefined) throw new Error(`uswds-theme-colors.json has no theme token ${name}`)
  return t.value
}

// Each job the look's palette names, and the USWDS theme token that does it (`base-ink` is the token USWDS calls
// `ink`); white is USWDS's own white.
const white = "#ffffff"
export const uswds: Look.Override = {
  name: "uswds",
  light: {
    canvas: white,
    surface: white,
    subtle: token("base-lightest"),
    muted: token("base-lighter"),
    grid: token("base-lighter"),
    border: token("base"),
    edge: token("base-dark"),
    strong: token("base-darkest"),
    text: token("base-ink"),
    text2: token("base-darker"),
    textOnAccent: white,
    accent: token("primary"),
    accentTint: token("primary-lighter"),
    accentLine: token("primary-vivid"),
    accentText: token("primary-dark"),
    danger: token("error-dark"),
    dangerTint: token("error-lighter"),
    warning: token("warning-darker"),
    success: token("success-dark"),
    categorical: [
      token("primary"),
      token("secondary-dark"),
      token("success-dark"),
      token("accent-warm-dark"),
      token("base-dark"),
      token("primary-darker")
    ]
  },
  dark: {
    canvas: token("base-darkest"),
    surface: token("base-darkest"),
    subtle: token("base-darker"),
    muted: token("base-darker"),
    grid: token("base-dark"),
    border: token("base-light"),
    edge: token("base-lighter"),
    strong: token("base-lightest"),
    text: token("base-lightest"),
    text2: token("base-lighter"),
    textOnAccent: token("base-ink"),
    accent: token("primary-light"),
    accentTint: token("primary-darker"),
    accentLine: token("primary-light"),
    accentText: token("primary-lighter"),
    danger: token("error-light"),
    dangerTint: token("error-darker"),
    warning: token("warning"),
    success: token("success-light"),
    categorical: [
      token("primary-light"),
      token("secondary-light"),
      token("accent-cool"),
      token("accent-warm"),
      token("success-light"),
      token("primary-lighter"),
      token("base-light"),
      token("warning")
    ]
  }
}

export const look = Look.merge(Look.standard, uswds)

/** What the audit finds in the look: every promised pair measured, in light and in dark. */
export const audit = Look.audit(look)

/** The same look over six types: each one-liner the docs draw, drawn at 390 px. */
export const six = Array.map([flowchart, xychart, gantt, sequence, pie, er], (e) => {
  const p = prepare(e.format, e.text, e.types[0] as Parameters<typeof prepare>[2])
  const drawn = Effect.runSync(
    Diagram.draw(p.diagram)(p.checked, { width: 390, look }).pipe(
      Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
    )
  )
  return { type: e.types[0], id: e.id, problems: drawn.problems, palette: drawn.scene.palette }
})
