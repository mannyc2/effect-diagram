import * as Example from "../src/Example.ts"

export default Example.make({
  id: "block-format-render-steps",
  title: "The pipeline as blocks",
  types: ["block"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Diagram.ts (drawUnknown and draw, their spans)",
    at: "7501d5c2"
  },
  story:
    "Reading and salvage on one row, Diagram.draw's three spans inside one block, and the two files a scene becomes.",
  format: "mermaid",
  text: `block
  columns 2
  read["Mermaid.read"]
  check["salvage"]
  block:draw:2
    columns 3
    measure["measure"]
    layout["layout"]
    paint["paint"]
  end
  svg["Svg.write"]
  png["Png.write"]
  read --> check
  check --> draw
  draw --> svg
  draw --> png`
})
