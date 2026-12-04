import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { broken } from "./code/check-contrast-dark.ts"
import uswds from "./look-uswds-tokens.ts"

export default Example.make({
  id: "check-contrast-dark",
  title: "A look that fails in dark",
  types: ["flowchart"],
  features: ["check", "contrast"],
  level: 2,
  source: { ...uswds.source, cite: `${uswds.source.cite}, one token swapped (the look of look-uswds-tokens)` },
  story:
    "look-uswds-tokens' look with dark text set to base-dark instead of base-lightest. Look.audit measures it on every background it may sit on: under 4.5:1, a low-contrast warning at /dark/text, with the nearest colour that passes as its fix. Read it in dark to see why.",
  format: uswds.format,
  text: uswds.text,
  ...(uswds.data === undefined ? {} : { data: uswds.data }),
  look: broken,
  code: code("check-contrast-dark.ts")
})
