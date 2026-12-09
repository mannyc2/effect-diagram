import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "mcp-client-config.session.json",
  Schema.Struct({
    at: Schema.String,
    turns: Schema.Struct({
      server: Schema.Struct({ name: Schema.String, version: Schema.String }),
      tools: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String }))
    })
  })
)
const { server, tools } = value.turns

// The catalog cites a docs/cli.md that holds the client's JSON; there is none, so the command is the README's
// (`effect-diagram mcp`, from the package `effect-diagram-cli`), and the exchange is recorded from the server itself.
export default Example.make({
  id: "mcp-client-config",
  title: "Add the server to an MCP client",
  types: ["sequence"],
  features: ["mcp"],
  level: 1,
  source: {
    from: "own",
    cite: "README.md (Command line and MCP server) and effect-diagram mcp's answers, recorded",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at: value.at
  },
  story:
    `A client's mcpServers entry starts effect-diagram mcp (bunx -p effect-diagram-cli effect-diagram mcp); the server answers initialize as ${server.name} ${server.version} and lists ${tools.length} tools: ${
      Array.join(Array.map(tools, (t) => t.name), ", ")
    }. diff and moves join them with --verbs.`,
  format: "mermaid",
  text: Array.join([
    "sequenceDiagram",
    "  participant client as MCP client",
    "  participant server as effect-diagram mcp",
    "  client->>server: start effect-diagram mcp, then initialize",
    `  server-->>client: serverInfo ${server.name} ${server.version}, tools, logging`,
    "  client->>server: notifications/initialized",
    "  client->>server: tools/list",
    `  server-->>client: ${Array.join(Array.map(tools, (t) => t.name), ", ")}`
  ], "\n"),
  data: [data],
  code: code("mcp-client-config.ts")
})
