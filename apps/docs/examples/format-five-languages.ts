import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import osm from "./er-osm-elements.ts"

// The catalog names er-gtfs-schedule's model; that example is not in this branch, so this one writes the model of
// er-osm-elements, which is.
export default Example.make({
  id: "format-five-languages",
  title: "One model in five languages",
  types: ["er"],
  features: ["mermaid", "yaml", "json", "json5", "toml"],
  level: 1,
  source: { ...osm.source, cite: `${osm.source.cite} (the model of er-osm-elements)` },
  story:
    "OpenStreetMap's elements read from Mermaid, then written as YAML, JSON, JSON5 and TOML by the codecs one type's Schema gives it. Each text reads back to the same model, so a page, a config file and an agent can each keep the one they like.",
  format: osm.format,
  text: osm.text,
  code: code("format-five-languages.ts")
})
