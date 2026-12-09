import * as Example from "../src/Example.ts"

// The rewrite has no --fonts flag (the catalog's old source named one): the bin embeds the builtin face. Every verb
// needs Agent.Requirements (refs, text metrics, fonts); a rasterizer is optional, and the bin provides resvg, so
// its PNGs are PNGs (a host without one gets SVG with a note). The story describes the source at `at`.
export default Example.make({
  id: "c4-mcp-containers",
  title: "Inside effect-diagram mcp",
  types: ["c4"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "own",
    cite:
      "packages/effect-diagram-cli/bin/effect-diagram.ts (the layers it provides), src/Cli.ts (the mcp command), src/Agent.ts (mcpStdio, Verbs, refs, Requirements)",
    at: "aa05223d"
  },
  story:
    "An agent adds effect-diagram mcp as a server and calls its tools over stdio. The server runs the verbs over the 33 types the bin serves, and every verb needs what the bin provides: refs in memory, text measured in the builtin face, resvg for PNGs.",
  format: "mermaid",
  text: `C4Container
  title effect-diagram mcp, inside
  UpdateLayoutConfig($c4ShapeInRow="4", $c4BoundaryInRow="1")
  Person(agent, "Agent", "An MCP host with effect-diagram mcp as a server")
  System_Boundary(bin, "bin/effect-diagram.ts on Bun") {
    Container_Boundary(serve, "Serving") {
      Container(server, "MCP server", "Agent.mcpStdio", "Serves guide, check, draw and edit; diff and moves on --verbs")
      Container(verbs, "Verbs", "Agent.Verbs, an RpcGroup", "Two Schemas each; problems are data, never tool errors")
      Container(types, "Types", "Diagram.types", "The 33 types served")
    }
    Container_Boundary(needs, "What every verb needs, which the bin provides") {
      ContainerDb(refs, "Refs", "Agent.refs, in memory", "Diagrams by ref; past 64, the least recently used goes")
      Container(text, "Text", "Text.layerTables, layerFontsBuiltin", "Measures words in the builtin face, embedded")
      Container(png, "PNG writer", "Png.layerWasm", "resvg in WASM")
    }
  }
  Rel(agent, server, "Calls tools", "MCP on stdio")
  Rel(server, verbs, "Runs")
  Rel(verbs, refs, "Puts and gets")
  Rel(verbs, text, "Measures with")
  Rel(verbs, png, "Writes PNGs with")
  Rel(verbs, types, "Reads and draws with")`
})
