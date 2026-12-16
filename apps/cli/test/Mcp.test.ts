/** MCP end to end: the bin's `mcp` subcommand on Bun over stdio, driven as an agent's client drives it. */
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

/** Bun's processes, and the files and paths they need. */
const platform = BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))

/** A line the server writes: a JSON-RPC message, the id of the call it answers, and its result, read field by field. */
const reply = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({
  id: Schema.optionalKey(Schema.Finite),
  result: Schema.optionalKey(Schema.Any)
})))
/** A tool's answer, JSON read field by field. */
const answerOf = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))
const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** A newline-delimited JSON-RPC session with the server, which the scope ends. */
const session = (...args: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const path = yield* Path.Path
    const input = yield* Queue.unbounded<string>()
    const child = yield* spawner.spawn(
      ChildProcess.make("bun", [
        "--conditions=@effect-diagram/source",
        path.join(import.meta.dirname, "../bin/effect-diagram.ts"),
        "mcp",
        ...args
      ], {
        stdin: Stream.encodeText(Stream.fromQueue(input)),
        stderr: "inherit"
      })
    )
    const replies = yield* Stream.decodeText(child.stdout).pipe(
      Stream.splitLines,
      Stream.map(String.trim),
      Stream.filter((line) => line !== ""),
      Stream.mapEffect((line) => reply(line)),
      Stream.toQueue({ capacity: "unbounded" })
    )
    let next = 1
    const send = (message: object) =>
      Effect.flatMap(toJson({ jsonrpc: "2.0", ...message }), (line) => Queue.offer(input, `${line}\n`))
    const call = (method: string, params: object) =>
      Effect.gen(function*() {
        const id = next++
        yield* send({ id, method, params })
        // A message that answers no call of ours is passed over.
        let answered = yield* Queue.take(replies)
        while (answered.id !== id) answered = yield* Queue.take(replies)
        return answered
      })
    return { call, notify: (method: string) => send({ method }) }
  })

it.live(
  "serves guide, check, draw and edit; draw answers with a PNG to look at; mistakes are answers",
  () =>
    Effect.gen(function*() {
      const mcp = yield* session()
      const init = yield* mcp.call("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "0" }
      })
      expect(init.result.serverInfo.name).toBe("effect-diagram")
      expect(init.result.instructions).toMatch(/^Draw diagrams with effect-diagram/)
      yield* mcp.notify("notifications/initialized")
      const tools: ReadonlyArray<{ name: string; inputSchema: { type: string } }> = (yield* mcp.call("tools/list", {}))
        .result.tools
      expect(Array.map(tools, (t) => t.name).sort()).toEqual(["check", "draw", "edit", "guide"])
      expect(Array.map(tools, (t) => t.inputSchema.type)).toEqual(["object", "object", "object", "object"])
      const drawn = yield* mcp.call("tools/call", {
        name: "draw",
        arguments: { diagram: "flowchart\na \"Start\"\nb\na -> b" }
      })
      const [image, text] = drawn.result.content
      expect(image).toMatchObject({ type: "image", mimeType: "image/png" })
      expect(Buffer.from(image.data, "base64").subarray(1, 4).toString()).toBe("PNG")
      const answer = yield* answerOf(text.text)
      expect(answer).toEqual({
        _tag: "Png",
        problems: [],
        words: expect.stringMatching(/^A flowchart/),
        ref: expect.any(globalThis.String)
      })
      const checked = yield* mcp.call("tools/call", { name: "check", arguments: { diagram: { ref: answer.ref } } })
      expect(checked.result.structuredContent).toMatchObject({ ok: true, type: "flowchart", problems: [] })
      const edited = yield* mcp.call("tools/call", {
        name: "edit",
        arguments: { diagram: { ref: answer.ref }, lines: "c \"End\"\nb -> c" }
      })
      expect(edited.result.structuredContent).toMatchObject({ ok: true, changes: "added nodes/c; added edges/b->c" })
      const refused = yield* mcp.call("tools/call", { name: "check", arguments: { diagram: 5 } })
      expect(refused.result.isError).toBe(false)
      expect(refused.result.structuredContent).toMatchObject({ ok: false, problems: [{ code: "wrong-value" }] })
    }).pipe(Effect.provide(platform)),
  60_000
)
