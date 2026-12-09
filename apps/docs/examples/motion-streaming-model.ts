import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { chunks } from "./code/motion-streaming-model.ts"
import tour from "./genui-recorded-tour.ts"

export default Example.make({
  id: "motion-streaming-model",
  title: "A diagram drawn as its model streams in",
  types: ["flowchart"],
  features: ["motion", "genui"],
  level: 3,
  source: tour.source,
  story:
    `The answer genui-recorded-tour replays (no model is called), drawn as it streams in: after each of its ${chunks.length} chunks Diagram.prefixes draws the parts complete so far, and each drawing joins a timeline as a Show that moves in from the one before. When the layout makes room for a new step, the steps already drawn glide to their places instead of jumping.`,
  format: "json",
  text: Array.join(chunks, ""),
  data: [...(tour.data ?? [])],
  code: code("motion-streaming-model.ts")
})
