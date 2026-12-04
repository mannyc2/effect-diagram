import * as Example from "../src/Example.ts"

export default Example.make({
  id: "usecase-mcp-roles",
  title: "Host, client, server, user: what each does in MCP",
  types: ["usecase"],
  features: ["mermaid", "look"],
  level: 2,
  source: {
    from: "spec",
    cite: "Model Context Protocol specification 2025-11-25, Architecture: Core Components (Host, Clients, Servers)",
    url: "https://modelcontextprotocol.io/specification/2025-11-25/architecture",
    at: "2026-12-03",
    licence: "Apache-2.0 (MIT for earlier contributions)"
  },
  story:
    "The spec's three roles and the person at the host. The host creates clients, coordinates sampling and takes the user's authorization and consent; each client holds one session with one server and negotiates capabilities with it; a server exposes resources, tools and prompts and asks for sampling. A look rule marks the one use case a person takes part in.",
  format: "mermaid",
  text: `---
look:
  rules:
    - when: { ids: [consent] }
      set: { fill: accentTint, stroke: accentLine }
---
usecase-beta
  actor User
  actor Host
  actor Client
  actor Server
  systemBoundary mcp["MCP"]
    consent("Decide authorization, consent")
    clients("Create and manage clients")
    sampling("Coordinate AI sampling")
    session("Hold one session per server")
    negotiate("Negotiate capabilities")
    expose("Expose resources, tools, prompts")
    ask("Request sampling")
  end
  User --> consent
  Host --> consent
  Host --> clients
  Host --> sampling
  Client --> session
  Client --> negotiate
  Server --> negotiate
  Server --> expose
  Server --> ask`
})
