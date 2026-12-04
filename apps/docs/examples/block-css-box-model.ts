import * as Example from "../src/Example.ts"

// A group draws no words of its own, so each area's name is a block at its top, painted as the area is.
export default Example.make({
  id: "block-css-box-model",
  title: "The CSS box model",
  types: ["block"],
  features: ["mermaid", "paint"],
  level: 1,
  source: {
    from: "spec",
    cite:
      "CSS Box Model Module Level 4 (W3C Working Draft, 4 August 2024), §2 The CSS Box Model and §2.1 Boxes and Edges",
    url: "https://www.w3.org/TR/css-box-4/#box-model",
    at: "2026-12-03",
    licence: "W3C permissive document license"
  },
  story:
    "A box's content inside its padding, its padding inside its border, its border inside its margin: four areas, nested, each painted a colour of its own by a classDef line.",
  format: "mermaid",
  text: `block
  accDescr: The CSS box model, content inside padding inside border inside margin
  columns 1
  block:margin
    columns 1
    marginName["margin"]
    block:border
      columns 1
      borderName["border"]
      block:padding
        columns 1
        paddingName["padding"]
        content["content"]
      end
    end
  end
  classDef margin fill:orange,stroke:orange
  classDef border fill:gold,stroke:gold
  classDef padding fill:yellowgreen,stroke:yellowgreen
  classDef content fill:steelblue
  class margin,marginName margin
  class border,borderName border
  class padding,paddingName padding
  class content content`
})
