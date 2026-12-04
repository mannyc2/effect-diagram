import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import render from "./flowchart-format-render.ts"

export default Example.make({
  id: "effect-layers-fonts",
  title: "Fonts and measurement as Layers",
  types: ["flowchart"],
  features: ["effect", "test"],
  level: 2,
  source: {
    from: "own",
    cite:
      "packages/effect-diagram/src/Text.ts (layerTables, layerFontsBuiltin) and the Geist tables it bundles; the drawing of flowchart-format-render",
    at: "683dd840"
  },
  story:
    "One drawing program, two Layers. Given Geist's own glyph tables, Mermaid text measures 87.7 px; given the test font, 84. The program never names either: it asks for TextMetrics, and whoever runs it provides one.",
  format: render.format,
  text: render.text,
  code: code("effect-layers-fonts.ts")
})
