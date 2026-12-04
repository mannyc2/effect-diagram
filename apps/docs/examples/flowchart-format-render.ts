import * as Example from "../src/Example.ts"

export default Example.make({
  id: "flowchart-format-render",
  title: "What effect-diagram does with a text",
  types: ["flowchart"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src: Mermaid.ts, Diagram.ts (drawUnknown, draw), Svg.ts, Png.ts",
    at: "7501d5c2"
  },
  story: "Read, check, draw, write: the library's own pipeline, each arrow the function that does that step.",
  format: "mermaid",
  text: `flowchart LR
  text["Mermaid text"] -->|"Mermaid.read"| model["Model"]
  model -->|"Diagram.salvage"| checked["Checked model"]
  checked -->|"Diagram.draw"| scene["Scene"]
  scene -->|"Svg.write"| svg["SVG"]
  scene -->|"Png.write"| png["PNG"]`
})
