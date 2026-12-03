/** MCP end to end: the bin's `mcp` subcommand on Bun over stdio, driven as an agent's client drives it. */
import { expect, it } from "@effect/vitest"
import { spawn } from "node:child_process"

const BIN = new URL("../bin/effect-diagram.ts", import.meta.url).pathname

interface Reply {
  readonly id: number
  // oxlint-disable-next-line typescript/no-explicit-any -- a JSON-RPC answer, read field by field
  readonly result: any
}

/** A newline-delimited JSON-RPC session with the server. */
const session = (...args: ReadonlyArray<string>) => {
  const child = spawn("bun", ["--conditions=@effect-diagram/source", BIN, "mcp", ...args], {
    stdio: ["pipe", "pipe", "inherit"]
  })
  const waiting = new Map<number, (reply: Reply) => void>()
  let [buffer, next] = ["", 1]
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8")
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (line === "") continue
      const reply: Reply = JSON.parse(line)
      waiting.get(reply.id)?.(reply)
    }
  })
  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
  const call = (method: string, params: object) =>
    new Promise<Reply>((resolve) => {
      const id = next++
      waiting.set(id, resolve)
      send({ id, method, params })
    })
  return { call, notify: (method: string) => send({ method }), close: () => child.kill() }
}

it("serves guide, check, draw and edit; draw answers with a PNG to look at; mistakes are answers", async () => {
  const mcp = session()
  try {
    const init = await mcp.call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" }
    })
    expect(init.result.serverInfo.name).toBe("effect-diagram")
    expect(init.result.instructions).toMatch(/^Draw diagrams with effect-diagram/)
    mcp.notify("notifications/initialized")
    const tools: ReadonlyArray<{ name: string; inputSchema: { type: string } }> = (await mcp.call("tools/list", {}))
      .result.tools
    expect(tools.map((t) => t.name).sort()).toEqual(["check", "draw", "edit", "guide"])
    expect(tools.map((t) => t.inputSchema.type)).toEqual(["object", "object", "object", "object"])
    const drawn = await mcp.call("tools/call", {
      name: "draw",
      arguments: { diagram: "flowchart\na \"Start\"\nb\na -> b" }
    })
    const [image, text] = drawn.result.content
    expect(image).toMatchObject({ type: "image", mimeType: "image/png" })
    expect(Buffer.from(image.data, "base64").subarray(1, 4).toString()).toBe("PNG")
    const answer = JSON.parse(text.text)
    expect(answer).toEqual({ problems: [], words: expect.stringMatching(/^A flowchart/), ref: expect.any(String) })
    const checked = await mcp.call("tools/call", { name: "check", arguments: { diagram: { ref: answer.ref } } })
    expect(checked.result.structuredContent).toMatchObject({ ok: true, type: "flowchart", problems: [] })
    const edited = await mcp.call("tools/call", {
      name: "edit",
      arguments: { diagram: { ref: answer.ref }, lines: "c \"End\"\nb -> c" }
    })
    expect(edited.result.structuredContent).toMatchObject({ ok: true, changes: "added nodes/c; added edges/b->c" })
    const refused = await mcp.call("tools/call", { name: "check", arguments: { diagram: 5 } })
    expect(refused.result.isError).toBe(false)
    expect(refused.result.structuredContent).toMatchObject({ ok: false, problems: [{ code: "wrong-value" }] })
  } finally {
    mcp.close()
  }
}, 60_000)

it("serves the verbs it is asked for: diff and moves too; moves answers with a part's states", async () => {
  const mcp = session("--verbs", "guide,check,draw,edit,diff,moves")
  try {
    await mcp.call("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "t", version: "0" }
    })
    mcp.notify("notifications/initialized")
    const tools: ReadonlyArray<{ name: string }> = (await mcp.call("tools/list", {})).result.tools
    expect(tools.map((t) => t.name).sort()).toEqual(["check", "diff", "draw", "edit", "guide", "moves"])
    const flow = "flowchart\na \"Start\"\nb \"Mid\"\nc \"Other\"\nd \"End\"\na -> b\na -> c\nb -> d\nc -> d"
    const moved = await mcp.call("tools/call", { name: "moves", arguments: { diagram: flow, part: "b" } })
    expect(moved.result.isError).toBe(false)
    expect(moved.result.structuredContent).toEqual({
      problems: [],
      choices: [{
        key: expect.any(String),
        label: "Move Mid after Other",
        patch: [expect.objectContaining({ op: "add" })]
      }]
    })
  } finally {
    mcp.close()
  }
}, 60_000)
