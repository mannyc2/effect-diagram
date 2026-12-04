import * as Example from "../src/Example.ts"

export default Example.make({
  id: "railroad-mermaid-pie",
  title: "The lines the pie reader reads",
  types: ["railroad"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/types/pie/mermaid.ts (its header, title, accTitle, accDescr and slice lines)",
    at: "7501d5c2"
  },
  story:
    "The pie reader's grammar as tracks: a header with showData and a title, then title, accessibility and slice lines in any order.",
  format: "mermaid",
  text: `railroad-ebnf-beta
  title The pie reader
  pie = header { line } ;
  header = "pie" [ "showData" ] [ "title" text ] ;
  line = "title" text | "accTitle:" text | "accDescr:" text | slice ;
  slice = label ":" number ;`
})
