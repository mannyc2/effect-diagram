import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { text } from "./code/effect-schema-problems.ts"
import osm from "./er-osm-elements.ts"

// The catalog names er-gtfs-schedule's model; that example is not in this branch, so this one misspells a field
// of er-osm-elements' model, which is.
export default Example.make({
  id: "effect-schema-problems",
  title: "Schema decode errors as problems",
  types: ["er"],
  features: ["effect", "check", "json"],
  level: 1,
  source: { ...osm.source, cite: `${osm.source.cite} (the model of er-osm-elements, one field misspelt)` },
  story:
    "OpenStreetMap's elements as JSON, with lat's name typed nmae. The Schema's decode issue comes back as problems at JSON pointers: an unknown-field warning that asks whether nmae meant name and carries the patch that moves it, and the missing-field error that patch clears.",
  format: "json",
  text,
  problems: ["unknown-field", "missing-field"],
  code: code("effect-schema-problems.ts")
})
