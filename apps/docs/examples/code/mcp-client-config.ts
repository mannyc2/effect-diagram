// The server in an MCP client. A client starts `effect-diagram mcp` and speaks JSON-RPC over its stdin and stdout;
// most clients take the command in an `mcpServers` entry like the one below. `exchange` is the start of any
// session, sent as a client sends it: initialize, then tools/list.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

/** The entry for a client's MCP settings: `bunx -p effect-diagram-cli effect-diagram mcp`, with nothing installed. */
export const config = {
  mcpServers: { "effect-diagram": { command: "bunx", args: ["-p", "effect-diagram-cli", "effect-diagram", "mcp"] } }
}

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const line = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))
const Reply = Schema.fromJsonString(Schema.Struct({
  id: Schema.Finite,
  result: Schema.Struct({
    serverInfo: Schema.optionalKey(Schema.Struct({ name: Schema.String, version: Schema.String })),
    tools: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String })))
  })
}))

const client = { name: "docs", version: "0.0.0" }
const messages = [
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: client }
  },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" }
]

/** Starts the server, sends the messages, and reads its replies: who it is, then its tools. */
export const exchange = () => {
  const input = messages.map((m) => line(m)).join("\n") + "\n"
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, "mcp"], { input, encoding: "utf8" })
  const replies = run.stdout.split("\n").filter((l) => l !== "").map((l) => Schema.decodeSync(Reply)(l))
  return {
    server: replies.find((r) => r.id === 1)?.result.serverInfo,
    tools: replies.find((r) => r.id === 2)?.result.tools?.map((t) => ({ name: t.name, description: t.description }))
  }
}
