import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { quakes, text } from "./code/effect-stream-earthquakes.ts"

export default Example.make({
  id: "effect-stream-earthquakes",
  title: "A diagram fed by a live Stream",
  types: ["xychart", "timeline"],
  features: ["effect", "motion"],
  level: 3,
  source: {
    from: "data",
    cite: "USGS Earthquake Hazards Program, all earthquakes in the past day (GeoJSON summary feed)",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
    at: "2026-12-04",
    licence: "public domain (U.S. Geological Survey)"
  },
  story:
    `One day's ${quakes.length} earthquakes of M4.5 and more, arriving one at a time as a Stream: each folds into the next chart, which is drawn, and the transition from the drawing before brings in the new bar and slides the others over. The feed was read once and committed.`,
  format: "mermaid",
  text,
  data: [data("usgs-quakes-day.json")],
  code: code("effect-stream-earthquakes.ts")
})
