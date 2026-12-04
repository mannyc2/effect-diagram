import * as Example from "../src/Example.ts"

export default Example.make({
  id: "requirement-mcp-tools",
  title: "MCP's requirements for tools, each verified by a test",
  types: ["requirement"],
  features: ["mermaid", "mcp", "test"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "Model Context Protocol specification 2025-11-25, Server Features, Tools: Tool, Tool Names, Security Considerations; packages/effect-diagram/test/Mcp.test.ts and src/Agent.ts (mcpStdio) at aa05223d",
    url: "https://modelcontextprotocol.io/specification/2025-11-25/server/tools",
    at: "2026-12-03",
    licence: "Apache-2.0 (MIT for earlier contributions)"
  },
  story:
    "Three of the spec's rules for tools, two MUSTs and a SHOULD, each verified by a test that drives the library's stdio server (Agent.mcpStdio, Effect's McpServer under the verbs) as an agent's client would: every input schema an object, a diagram of 5 answered with a wrong-value problem, and six plain, distinct names for six verbs.",
  format: "mermaid",
  text: `requirementDiagram
  interfaceRequirement "inputSchema" {
    id: "Tool"
    text: "MUST: a tool's inputSchema is a valid JSON Schema object, not null"
    risk: low
    verifymethod: test
  }
  interfaceRequirement "Tool names" {
    id: "Tool Names"
    text: "SHOULD: tool names are unique within a server, of letters, digits, _, - and ."
    risk: low
    verifymethod: test
  }
  functionalRequirement "Validate inputs" {
    id: "Security Considerations"
    text: "MUST: servers validate all tool inputs"
    risk: medium
    verifymethod: test
  }
  element "serves guide, check, draw, edit" {
    type: "test"
    docref: "test/Mcp.test.ts"
  }
  element "serves the verbs asked for" {
    type: "test"
    docref: "test/Mcp.test.ts"
  }
  "serves guide, check, draw, edit" - verifies -> "inputSchema"
  "serves guide, check, draw, edit" - verifies -> "Validate inputs"
  "serves the verbs asked for" - verifies -> "Tool names"`
})
