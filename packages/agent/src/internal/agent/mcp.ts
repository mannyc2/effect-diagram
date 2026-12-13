/**
 * The MCP server: the verbs' tools, with a picture as an image beside its text, the protocols served, and the ways to
 * serve them: registrations for any transport (`mcp`), stdio and HTTP. Over HTTP each MCP session keeps its own refs.
 */
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as LayerMap from "effect/LayerMap"
import * as Logger from "effect/Logger"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import type * as Stdio from "effect/Stdio"
import * as String from "effect/String"
import { DiffResult, DrawPngMeta, DrawResult, Refs } from "./agentTypes.ts"
import type { Requirements, Verb } from "./agentTypes.ts"
import { capabilities } from "./capabilities.ts"
import { FilmSheetPngMeta, FilmSheetResult } from "./filmTypes.ts"
import { refs } from "./refs.ts"
import { toolkit, toolkitLayer } from "./toolkit.ts"
import { instructions, instructionsFor } from "./verbs.ts"

/** MCP options. Default verbs: guide, check, draw, edit; diff, moves and the motion tools when asked for. */
export interface McpOptions {
  readonly name?: string | undefined
  readonly version?: string | undefined
  readonly verbs?: ReadonlyArray<Verb> | undefined
}

const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

/** An encoded answer as JSON text; `{}` where it does not encode. */
const jsonText = (encoded: Result.Result<unknown, unknown>): string =>
  Result.getOrElse(Result.flatMap(encoded, writeJson), () => "{}")

/** Formats a result that may carry a PNG as `[image, text]` without base64-encoding the PNG inside the JSON side. */
const pictured = <A>(
  encodeMeta: (value: A) => Result.Result<unknown, unknown>,
  bytesOf: (value: A) => Uint8Array | undefined
) =>
(result: A) => {
  const bytes = bytesOf(result)
  const rest = { type: "text" as const, text: jsonText(encodeMeta(result)) }
  return bytes === undefined ? [rest] : [{ type: "image" as const, data: bytes, mimeType: "image/png" }, rest]
}

const encodeDraw = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.toCodecJson(DrawResult))
const encodePngMeta = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.toCodecJson(DrawPngMeta))
const encodeDiff = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.toCodecJson(DiffResult))
const encodeSheet = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.toCodecJson(FilmSheetResult))
const encodeSheetMeta = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.toCodecJson(FilmSheetPngMeta))

const drawContent = /*#__PURE__*/ pictured<DrawResult>(
  (r) =>
    r._tag === "Png"
      ? encodePngMeta({ _tag: r._tag, problems: r.problems, words: r.words, ref: r.ref })
      : encodeDraw(r),
  (r) => (r._tag === "Png" ? r.png : undefined)
)

const diffContent = /*#__PURE__*/ pictured<DiffResult>(
  (r) => encodeDiff(r.png === undefined ? r : { problems: r.problems, words: r.words, patch: r.patch }),
  (r) => r.png
)

const sheetContent = /*#__PURE__*/ pictured<FilmSheetResult>(
  (r) =>
    r._tag === "Png"
      ? encodeSheetMeta({ _tag: r._tag, problems: r.problems, line: r.line, stills: r.stills })
      : encodeSheet(r),
  (r) => (r._tag === "Png" ? r.png : undefined)
)

const PROTOCOLS = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2025_03_26,
  McpProtocol.v2024_11_05
] as const

/** The verbs MCP serves unless told otherwise. */
const VERBS: ReadonlyArray<Verb> = ["guide", "check", "draw", "edit"]

const mcpBase = (options: McpOptions | undefined) => {
  const one = {
    guide: McpServer.toolkit(Toolkit.make(toolkit.tools.guide)),
    check: McpServer.toolkit(Toolkit.make(toolkit.tools.check)),
    draw: McpServer.toolkit(Toolkit.make(toolkit.tools.draw), { content: { draw: drawContent } }),
    edit: McpServer.toolkit(Toolkit.make(toolkit.tools.edit)),
    diff: McpServer.toolkit(Toolkit.make(toolkit.tools.diff), { content: { diff: diffContent } }),
    moves: McpServer.toolkit(Toolkit.make(toolkit.tools.moves)),
    cast: McpServer.toolkit(Toolkit.make(toolkit.tools.cast)),
    film_plan: McpServer.toolkit(Toolkit.make(toolkit.tools.film_plan)),
    film_sheet: McpServer.toolkit(Toolkit.make(toolkit.tools.film_sheet), { content: { film_sheet: sheetContent } }),
    animate: McpServer.toolkit(Toolkit.make(toolkit.tools.animate))
  }
  const chosen = Array.map(options?.verbs ?? VERBS, (v) => one[v])
  return {
    name: options?.name ?? "effect-diagram",
    version: options?.version ?? "1.0.0",
    instructions,
    protocols: PROTOCOLS,
    registrations: Layer.provide(Layer.mergeAll(Layer.empty, ...chosen), toolkitLayer)
  }
}

/**
 * The MCP server registrations and protocol configuration, ready for `effect/ai/McpTest.makeClient` or custom transports.
 * @stability unstable
 */
export const mcp = (options?: McpOptions) => mcpBase(options)

/**
 * The MCP server over stdio (`effect-diagram mcp`). Its instructions say what the host can do (`capabilities`), and
 * its logs go to stderr, since stdout carries the protocol.
 * @stability unstable
 */
export const mcpStdio = (options?: McpOptions): Layer.Layer<never, never, Stdio.Stdio | Requirements> =>
  Layer.unwrap(
    Effect.map(
      capabilities,
      (can) => Layer.orDie(McpServer.layerStdio({ ...mcpBase(options), instructions: instructionsFor(can) }))
    )
  ).pipe(Layer.provide(Layer.succeed(Logger.LogToStderr, true)))

/** How long a session's refs outlive its last request. */
const SESSION_IDLE = "30 minutes"

/**
 * Each MCP session its own `Refs`, made on its first request and dropped once idle for `SESSION_IDLE`, so a client
 * never reads another's refs; a request outside a session (no `Mcp-Session-Id`) uses the host's.
 */
const sessionRefs = () =>
  McpServer.middleware<{ provides: Refs }>()(Effect.gen(function*() {
    const shared = yield* Refs
    const stores = yield* LayerMap.make((_session: string) => refs(), { idleTimeToLive: SESSION_IDLE })
    return (effect, { sessionId }) =>
      sessionId === undefined
        ? Effect.provideService(effect, Refs, shared)
        : Effect.scopedWith((scope) =>
          Effect.flatMap(
            Scope.provide(stores.contextEffect(sessionId), scope),
            (context) => Effect.provideContext(effect, context)
          )
        )
  }))

/**
 * The MCP server on an HttpRouter (a docs site's `/mcp`, so a visitor's agent can add it by URL). Each MCP session
 * keeps its own refs, and its instructions say what the host can do (`capabilities`).
 * @stability unstable
 */
export const mcpHttp = (
  options?: McpOptions & {
    readonly path?: string | undefined
    readonly allowedOrigins?: ReadonlyArray<string> | undefined
    readonly maxSessions?: number | "unbounded" | undefined
  }
): Layer.Layer<never, never, HttpRouter.HttpRouter | Requirements> => {
  const base = mcpBase(options)
  return Layer.unwrap(Effect.map(capabilities, (can) =>
    Layer.orDie(McpServer.layerHttp({
      ...base,
      instructions: instructionsFor(can),
      registrations: Layer.provide(base.registrations, sessionRefs().layer),
      path: options?.path === undefined ? "/mcp" : `/${String.replace(options.path, /^\/+/, "")}`,
      ...(options?.allowedOrigins === undefined ? {} : { allowedOrigins: options.allowedOrigins }),
      ...(options?.maxSessions === undefined ? {} : { maxSessions: options.maxSessions })
    }))))
}
