import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import { uswds } from "./code/look-uswds-tokens.ts"

const { data, value } = dataJson(
  "uswds-theme-colors.json",
  Schema.Struct({
    fetched: Schema.String,
    tokens: Schema.Record(Schema.String, Schema.Struct({ system: Schema.String, value: Schema.String }))
  })
)

// The light palette's jobs this drawing names, each with the theme token the look gives it.
const jobs: ReadonlyArray<readonly [job: string, token: string, does: string]> = [
  ["text", "base-ink", "words"],
  ["accent", "primary", "data marks and focus"],
  ["accentText", "primary-dark", "accent words"],
  ["accentTint", "primary-lighter", "tinted fills"],
  ["edge", "base-dark", "lines between parts"],
  ["border", "base", "shapes' outlines"],
  ["danger", "error-dark", "errors"],
  ["success", "success-dark", "passes"]
]
const light = uswds.light as Readonly<Record<string, unknown>>
const id = (s: string) => String.replace(s, /-/g, "_")
const lines = Array.flatMap(jobs, ([job, token, does]) => {
  const t = value.tokens[token]
  if (t === undefined || light[job] !== t.value) throw new Error(`the look no longer gives ${job} the token ${token}`)
  return [`  ${id(token)}["${token}, ${t.system}"] --> ${job}["${job}: ${does}"]`]
})

export default Example.make({
  id: "look-uswds-tokens",
  title: "A theme from USWDS colour tokens",
  types: ["flowchart", "xychart", "gantt", "sequence", "pie", "er"],
  features: ["theme", "contrast"],
  level: 2,
  source: {
    from: "docs",
    cite: "U.S. Web Design System, the default theme's colour tokens (uswds-core settings and system tokens)",
    url: "https://designsystem.digital.gov/design-tokens/color/overview/",
    at: value.fetched,
    licence: "public domain (a work of the US government)"
  },
  story:
    "The U.S. government's design tokens as a look: each colour job (text, accent, edge) given a USWDS theme token, in light and in dark. The drawing shows eight of the pairs in that look; its code draws six types with it, and the audit finds every text at 4.5:1 and every line at 3:1.",
  format: "mermaid",
  text: Array.join(["flowchart LR", ...lines], "\n"),
  data: [data],
  look: uswds,
  code: code("look-uswds-tokens.ts")
})
