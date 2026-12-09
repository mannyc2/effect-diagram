import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// What a sheet holds that no drawing draws: the page's own boxes, which the character anchors on by id.
const sheet = [
  ["main.sheet", "the sheet"],
  ["figure#drawing", "the drawing"],
  ["h2#source-h", "the text's heading"],
  ["pre#source", "the text"],
  ["h2#cite-h", "where it comes from"],
  ["h2#found-h", "what the library found"]
] as const

export default Example.make({
  id: "character-on-the-page",
  title: "It moves to a heading it doesn't own",
  types: ["treeview"],
  features: ["character", "effect"],
  level: 3,
  source: { from: "own", cite: "apps/docs/src/views.ts: SheetPage, the ids every sheet renders" },
  story:
    "The boxes a sheet is made of. Its tour reads them from the page as it is laid out, and hops between headings no drawing drew.",
  format: "mermaid",
  text: Array.join([
    "treeView-beta",
    `  ${sheet[0][0]} ## ${sheet[0][1]}`,
    ...Array.map(sheet.slice(1), ([el, what]) => `    ${el} ## ${what}`)
  ], "\n")
})
