import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import render from "./flowchart-format-render.ts"

export default Example.make({
  id: "layout-page-cards",
  title: "Effect UI components measured and placed by the layout",
  types: ["flowchart"],
  features: ["cards", "effect"],
  level: 2,
  source: { ...render.source, cite: `${render.source.cite} (the flow of flowchart-format-render)` },
  story:
    "The page puts a card of its own, 240 by 160 px, in the Scene node and tells the board its size. The layout makes room: the node grows to hold it and the SVG and PNG nodes move clear, with nothing overlapping.",
  format: render.format,
  text: render.text,
  code: code("layout-page-cards.ts")
})
