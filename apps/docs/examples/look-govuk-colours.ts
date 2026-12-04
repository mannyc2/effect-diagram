import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import c4 from "./c4-library-context.ts"
import { govuk } from "./code/look-govuk-colours.ts"
import swimlane from "./swimlane-release.ts"

const { data, value } = dataJson("govuk-colours.json", Schema.Struct({ fetched: Schema.String }))

export default Example.make({
  id: "look-govuk-colours",
  title: "A theme from the GOV.UK palette",
  types: ["c4", "swimlane"],
  features: ["theme"],
  level: 2,
  source: {
    from: "docs",
    cite: "GOV.UK Frontend's colour palette and functional colours (settings/_colours-palette and _colours-functional)",
    url: "https://design-system.service.gov.uk/styles/colour/",
    at: value.fetched,
    licence: "MIT (GOV.UK Frontend)"
  },
  story:
    "GOV.UK Frontend's functional colours as a look: text black, brand blue, links in blue's shade, errors red. c4-library-context and swimlane-release, the same models, re-themed; the audit passes every pair. GOV.UK has no dark scheme, so dark keeps the standard palette.",
  format: c4.format,
  text: c4.text,
  data: [data],
  look: govuk,
  also: [{ caption: "swimlane-release in the same look", text: swimlane.text }],
  code: code("look-govuk-colours.ts")
})
