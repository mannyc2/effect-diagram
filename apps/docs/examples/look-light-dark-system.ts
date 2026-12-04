import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import render from "./flowchart-format-render.ts"

export default Example.make({
  id: "look-light-dark-system",
  title: "One diagram in light, dark and the reader's setting",
  types: ["flowchart"],
  features: ["look", "theme"],
  level: 1,
  source: { ...render.source, cite: `${render.source.cite} (the drawing of flowchart-format-render)` },
  story:
    "The first drawing follows the reader's setting; the two under it are written in light and in dark. One layout: a scene carries both palettes as tokens, and the writer picks one or leaves the choice to the page.",
  format: render.format,
  text: render.text,
  also: [
    { caption: "Written with scheme: light", scheme: "light" },
    { caption: "Written with scheme: dark", scheme: "dark" }
  ],
  code: code("look-light-dark-system.ts")
})
