import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import render from "./flowchart-format-render.ts"

export default Example.make({
  id: "testing-testfont",
  title: "Exact box widths with TestFont",
  types: ["flowchart"],
  features: ["test"],
  level: 1,
  source: { ...render.source, cite: `${render.source.cite} (the drawing of flowchart-format-render)` },
  story:
    "Measured with Testing.fixedText, every character is 8 px at 16 px, so a 14 px label of 12 characters is 84 px and its node 112 px with its padding, on any machine. A layout test can say exactly where things are.",
  format: render.format,
  text: render.text,
  code: code("testing-testfont.ts")
})
