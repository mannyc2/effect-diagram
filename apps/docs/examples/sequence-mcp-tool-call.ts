import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-mcp-tool-call",
  title: "An agent's first session with effect-diagram over MCP",
  types: ["sequence"],
  features: ["mcp", "mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Agent.ts (mcpStdio, its verbs and instructions); the MCP specification",
    url: "https://modelcontextprotocol.io/specification/2025-11-25",
    at: "7501d5c2"
  },
  story:
    "initialize, tools/list answering the four default verbs, then the loop the server's instructions teach: check, edit with the fix, draw a PNG.",
  format: "mermaid",
  text: `sequenceDiagram
  participant agent as Agent
  participant mcp as effect-diagram mcp
  agent->>mcp: initialize, protocol 2025-11-25
  mcp-->>agent: server info and its instructions
  agent->>mcp: notifications/initialized
  agent->>mcp: tools/list
  mcp-->>agent: guide, check, draw, edit
  agent->>mcp: tools/call check
  mcp-->>agent: problems, each with at and a fix
  agent->>mcp: tools/call edit with the fix
  mcp-->>agent: the new diagram and its undo
  agent->>mcp: tools/call draw as png
  mcp-->>agent: an image/png and the parts in words`
})
