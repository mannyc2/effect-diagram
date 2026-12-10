// The server in an MCP client. A client starts `effect-diagram mcp` and speaks JSON-RPC over its stdin and stdout;
// most clients take the command in an `mcpServers` entry like the one below. `exchange` is the start of any
// session, sent as a client sends it: initialize, then tools/list.
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

/** The entry for a client's MCP settings: `bunx -p effect-diagram-cli effect-diagram mcp`, with nothing installed. */
export const config = {
  mcpServers: { "effect-diagram": { command: "bunx", args: ["-p", "effect-diagram-cli", "effect-diagram", "mcp"] } }
}

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Line = Schema.fromJsonString(Schema.Unknown)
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

const encodeLines = Schema.encodeEffect(Schema.Array(Line))
const decodeReplies = Schema.decodeEffect(Schema.Array(Reply))

/** Starts the server, writes the messages to its stdin a line each, and reads its replies: who it is, then its tools. */
export const exchange = Effect.gen(function*() {
  const sent = yield* encodeLines(messages)
  const stdin = Stream.encodeText(Stream.make(`${Array.join(sent, "\n")}\n`))
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const lines = yield* spawner.lines(
    ChildProcess.make({ stdin })`bun --conditions=@effect-diagram/source ${yield* bin} mcp`
  )
  const replies = yield* decodeReplies(Array.filter(lines, String.isNonEmpty))
  const result = (id: number) => Option.getOrUndefined(Array.findFirst(replies, (r) => r.id === id))?.result
  const tools = result(2)?.tools
  return {
    server: result(1)?.serverInfo,
    tools: tools === undefined ? undefined : Array.map(tools, (t) => ({ name: t.name, description: t.description }))
  }
})
