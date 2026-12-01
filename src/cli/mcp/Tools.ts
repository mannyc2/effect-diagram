/**
 * The contract's requests as an MCP server's tools, through effect/ai's McpServer. A request whose answer is a
 * drawing to look at answers with its SVG as a PNG beside its words, drawn by the `Png` writer the tools ask for,
 * and every other with its data. `effect-diagram/cli/mcp` exports `layerTools` from here, a module apart from
 * `Diagrams` and `Handlers`, so a page that imports only those bundles none of the MCP server.
 */
import { Context, Effect, Layer, Result, Schema } from "effect"
import { McpProtocol, McpSchema, McpServer, Tool } from "effect/ai"
import type { RpcGroup } from "effect/rpc"
import { Png, type Writer } from "effect-diagram/png/service"
import { Format, Problem } from "effect-diagram"
import * as Types from "effect-diagram/types"
import { report } from "../internal/rpc/Answers.ts"
import * as Handled from "../internal/rpc/Handlers.ts"
import { Diagrams, Image, Summary, Title } from "../rpc/Diagrams.ts"
import { Served } from "./Served.ts"

type Request = RpcGroup.Rpcs<typeof Diagrams>

/**
 * A tool's arguments take no key its payload doesn't name: a misspelt one is refused, with the nearest it names, where
 * it would be dropped and the tool answer as if it were never given. Its input schema says so.
 */
const STRICT = { onExcessProperty: "error" } as const

/** A payload's JSON Schema, closed to keys it doesn't name, as `STRICT` decodes it. */
const inputOf = (schema: Request["payloadSchema"]) => {
  const document = Schema.toJsonSchemaDocument(schema, STRICT)
  return Object.keys(document.definitions).length === 0 ? document.schema : { ...document.schema, $defs: document.definitions }
}

/**
 * A request as a tool: its tag, title and summary, its payload's JSON Schema, and its answer's where it answers with
 * data. Every request only reads: the same text gets the same answer, and nothing outside it is touched.
 */
const toolOf = (rpc: Request): Effect.Effect<McpSchema.Tool> => {
  const title = Context.get(rpc.annotations, Title)
  return Schema.decodeUnknownEffect(McpSchema.Tool)({
    name: rpc._tag,
    title,
    description: Context.get(rpc.annotations, Summary),
    inputSchema: inputOf(rpc.payloadSchema),
    ...(Context.get(rpc.annotations, Image) ? {} : { outputSchema: Tool.getJsonSchemaFromSchema(rpc.successSchema) }),
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }).pipe(Effect.orDie)
}

const words = (text: string) => ({ type: "text" as const, text })

/** An answer that is an error: the tool's own, which the MCP schema asks for in the result, so the agent sees it and can try again. */
const refused = (text: string) => McpSchema.CallToolResult.make({ isError: true, content: [words(text)] })

/**
 * An answer that is an error because a Schema refused a value: its problems, as `Problem.fromIssue` finds them and
 * the command line writes them, by the name of what was refused.
 */
const refusedBy = (name: string, about: Readonly<{ why: string; fix: string }>) => (error: Schema.SchemaError) =>
  refused(report([[name, Problem.fromIssue(error.issue, about)]]))

/** Arguments the tool's payload refuses. */
const badArguments = refusedBy("arguments", { why: "The tool's arguments don't match its input schema", fix: "Give each argument as the input schema says" })

/** An answer the tool's own Schema refuses, which is effect-diagram's bug, not the caller's. */
const badAnswer = refusedBy("answer", { why: "The tool's answer doesn't match its own Schema, which is effect-diagram's bug", fix: "Report it with the arguments given" })

/** What a drawing's answer shows: its SVG where something was drawn, the words of what changed where it says, and its report. */
const Shown = Schema.Struct({ svg: Schema.optionalKey(Schema.String), words: Schema.optionalKey(Schema.String), report: Schema.String })

/**
 * A drawing's answer: its SVG as a PNG, by the writer given, with its words after it. Where nothing was drawn the
 * words say why, as an error. Where the PNG can't be made, words that say what changed answer without it, and others
 * as an error.
 */
const pictured = (writer: Writer) => (shown: typeof Shown.Type): Effect.Effect<McpSchema.CallToolResult> => {
  const text = shown.words === undefined ? shown.report : `${shown.words}\n\n${shown.report}`
  const svg = shown.svg
  if (svg === undefined) return Effect.succeed(refused(text))
  return writer.png(svg).pipe(
    Effect.match({
      onSuccess: (image) => McpSchema.CallToolResult.make({ isError: false, content: [{ type: "image", data: image, mimeType: "image/png" }, words(text)] }),
      onFailure: (failed) => {
        const missing = `The PNG couldn't be made: ${failed.message}. Install @resvg/resvg-js, or use draw for the SVG.`
        return shown.words === undefined ? refused(missing) : McpSchema.CallToolResult.make({ isError: false, content: [words(text), words(missing)] })
      }
    })
  )
}

/** A data answer: its value as its Schema writes it in JSON, as the structured content and as text. */
const data = (encoded: Result.Result<unknown, Schema.SchemaError>): McpSchema.CallToolResult =>
  Result.match(encoded, {
    onFailure: badAnswer,
    onSuccess: (json) => McpSchema.CallToolResult.make({ isError: false, structuredContent: json, content: [words(JSON.stringify(json))] })
  })

/**
 * A tool for each of the contract's requests. Its arguments are decoded by the request's payload, and ones it
 * refuses are answered as problems, every argument it refuses at once, as an error the agent sees. A drawing's PNG is the `Png` writer's,
 * which the host provides: the bin, resvg's.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const layerTools = Layer.effectDiscard(Effect.gen(function*() {
  const { server, handlers, formats, types, writer } = yield* Effect.all({
    server: McpServer.McpServer,
    handlers: Handled.make,
    formats: Format.Formats,
    types: Types.Types,
    writer: Png
  })
  yield* Effect.forEach(
    Diagrams.requests.values(),
    Effect.fnUntraced(function*(rpc) {
      const decode = Schema.decodeUnknownResult(rpc.payloadSchema, { errors: "all", ...STRICT })
      const encode = Schema.encodeUnknownResult(Schema.toCodecJson(rpc.successSchema))
      const call: unknown = Reflect.get(handlers, rpc._tag)
      const answered = (reply: unknown): Effect.Effect<McpSchema.CallToolResult> =>
        Context.get(rpc.annotations, Image)
          ? Result.match(Schema.decodeUnknownResult(Shown)(reply), { onFailure: (error) => Effect.succeed(badAnswer(error)), onSuccess: pictured(writer) })
          : Effect.succeed(data(encode(reply)))
      yield* server.addTool({
        tool: yield* toolOf(rpc),
        annotations: Context.empty(),
        handle: Effect.fnUntraced(function*(params) {
          const decoded = decode(params)
          if (Result.isFailure(decoded)) return badArguments(decoded.failure)
          if (typeof call !== "function") return yield* Effect.die(`No handler for ${rpc._tag}`)
          const effect: Effect.Effect<unknown, never, Format.Formats | Types.Types> = call(decoded.success)
          const answer = yield* effect.pipe(Effect.provideService(Format.Formats, formats), Effect.provideService(Types.Types, types))
          return yield* answered(answer)
        })
      })
    }),
    { discard: true }
  )
})).pipe(Layer.provide(Served))

/**
 * What the server tells an agent when it connects: what the tools do, and the order to use them in.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const INSTRUCTIONS =
  "effect-diagram checks, draws and describes diagrams. Write a diagram as Mermaid of any type the library has (types lists them), or as JSON, JSON5, YAML or TOML of a type's model (schema gives its JSON Schema). Before showing a diagram to anyone, check it, and make each problem's fix: fix makes the ones that are one obvious change. Then look at it as an image, or draw it as SVG; sheet shows it at a phone's width and a desktop's at once; marks lists where each part is as data, and describe reads it back in words. After an edit, diff the text before and after to see that it moved only what you meant. To move a part, such as a flowchart's node, a line's end or a pie's slice, ask choices for the states it can take and pick one, in place of rewriting the text. Every problem names what is wrong, why it matters, how to fix it, and the line and column it's on."

/** The protocol versions the server speaks, newest first. */
const PROTOCOLS = [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26] as const

/**
 * The server over stdin and stdout, with its tools: what the bin launches, given a platform's `Stdio` and a `Png`
 * writer. The tools are registrations, built before the server reads its first request, so an agent that lists
 * them at once gets every one. stdout carries the protocol, so nothing else may write to it.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const layerStdio = /* @__PURE__ */ McpServer.layerStdio({
  name: "effect-diagram",
  version: "0.1.0-beta.0",
  instructions: INSTRUCTIONS,
  protocols: PROTOCOLS,
  registrations: layerTools
})
