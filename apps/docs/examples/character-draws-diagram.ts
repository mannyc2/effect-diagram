import * as Example from "../src/Example.ts"
import formatRender from "./flowchart-format-render.ts"

// W12: the library's own pipeline, which the character builds on its sheet (tours/e-character-draws-diagram.json).
export default Example.make({
  id: "character-draws-diagram",
  title: "The character draws a diagram in front of you",
  types: ["flowchart"],
  features: ["character", "motion", "score"],
  level: 2,
  source: {
    from: "own",
    cite:
      "The text of flowchart-format-render: Mermaid.ts, Diagram.ts, Svg.ts and Png.ts in packages/effect-diagram/src"
  },
  story:
    "Press its tour and it rolls out each line and pops each stop off its body, on the layout the page already drew, so nothing jumps.",
  format: "mermaid",
  text: formatRender.text
})
