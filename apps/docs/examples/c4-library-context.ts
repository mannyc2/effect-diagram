import * as Example from "../src/Example.ts"

export default Example.make({
  id: "c4-library-context",
  title: "effect-diagram in its context",
  types: ["c4"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "README.md, RELEASING.md, packages/effect-diagram/package.json (peers and dependencies), src/Agent.ts",
    at: "7501d5c2"
  },
  story:
    "Who uses the library (authors, agents, readers) and the systems it stands on: Effect, resvg for PNG, npm for releases.",
  format: "mermaid",
  text: `C4Context
  Person(author, "Author", "Writes diagrams as text or data")
  Person(agent, "Agent", "Checks, edits and draws over MCP")
  Person(reader, "Reader", "Reads and drags the drawings on a page")
  System(lib, "effect-diagram", "Reads, checks and draws 33 diagram types")
  System_Ext(effect, "Effect", "Schema, the runtime and Effect UI")
  System_Ext(resvg, "resvg", "Renders PNG in WASM")
  System_Ext(npm, "npm", "Publishes each release")
  Rel(author, lib, "Draws with")
  Rel(agent, lib, "Calls", "MCP")
  Rel(reader, lib, "Views", "SVG")
  Rel(lib, effect, "Is built on")
  Rel(lib, resvg, "Renders PNG with")
  Rel(npm, lib, "Publishes")`
})
