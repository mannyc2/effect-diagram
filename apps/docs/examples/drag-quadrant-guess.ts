import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { language, yours } from "./code/drag-quadrant-guess.ts"
import languages from "./quadrant-languages-admired-desired.ts"

export default Example.make({
  id: "drag-quadrant-guess",
  title: "Place it, then see the data",
  types: ["quadrant"],
  features: ["drag", "motion"],
  level: 2,
  source: languages.source,
  story:
    `The 2025 survey's chart with ${language} at its middle: drag it to where you think it sits. On the drop your guess stays as a point of its own, "${yours}", and ${language} moves in to the survey's figures. The quadrant offers no drag of its own for a point, so the page writes one, a Drag.vary over the point's x and y kept inside the chart, and Drag.onDrop turns the drop into the reveal.`,
  problems: ["overlap"],
  format: "json",
  text: languages.text,
  data: [...(languages.data ?? [])],
  code: code("drag-quadrant-guess.ts"),
  island: "Guess"
})
