/**
 * The MCP server: the verbs' tools, with a picture as an image beside its text, the protocols served, and the ways to
 * serve them: registrations for any transport (`mcp`), stdio and HTTP. Over HTTP each MCP session keeps its own refs.
 */
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as LayerMap from "effect/LayerMap"
import * as Logger from "effect/Logger"
import * as MutableHashMap from "effect/MutableHashMap"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import type * as RcMap from "effect/RcMap"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import type * as Stdio from "effect/Stdio"
import * as String from "effect/String"
import { DiffResult, DrawPngMeta, DrawResult, Refs, writeJson } from "./agentTypes.ts"
import type { Requirements } from "./agentTypes.ts"
import { capabilities } from "./capabilities.ts"
import { FilmSheetPngMeta, FilmSheetResult } from "./filmTypes.ts"
import { refs } from "./refs.ts"
import { toolkit, toolkitLayer } from "./toolkit.ts"
import type { Verb } from "./toolkit.ts"
import { instructions, instructionsFor } from "./verbs.ts"

/** MCP options. Default verbs: guide, check, draw, edit; diff, moves and the motion tools when asked for. */
export interface McpOptions {
  readonly name?: string | undefined
  readonly version?: string | undefined
  readonly verbs?: ReadonlyArray<Verb> | undefined
}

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

/** Whether a drawing is a PNG, sent as an image beside its text. */
const isDrawnPng = /*#__PURE__*/ Data.taggedEnum<DrawResult>().$is("Png")
/** Whether a contact sheet is a PNG, sent as an image beside its text. */
const isSheetPng = /*#__PURE__*/ Data.taggedEnum<FilmSheetResult>().$is("Png")
/** Whether a session store's map is shut: it keeps no sessions to drop. */
const isClosed = /*#__PURE__*/ Data.taggedEnum<RcMap.State<unknown, unknown, unknown>>().$is("Closed")

const drawContent = /*#__PURE__*/ pictured<DrawResult>(
  (r) =>
    isDrawnPng(r)
      ? encodePngMeta({ _tag: r._tag, problems: r.problems, words: r.words, ref: r.ref })
      : encodeDraw(r),
  (r) => (isDrawnPng(r) ? r.png : undefined)
)

const diffContent = /*#__PURE__*/ pictured<DiffResult>(
  (r) => encodeDiff(r.png === undefined ? r : { problems: r.problems, words: r.words, patch: r.patch }),
  (r) => r.png
)

const sheetContent = /*#__PURE__*/ pictured<FilmSheetResult>(
  (r) =>
    isSheetPng(r)
      ? encodeSheetMeta({ _tag: r._tag, problems: r.problems, line: r.line, stills: r.stills })
      : encodeSheet(r),
  (r) => (isSheetPng(r) ? r.png : undefined)
)

const PROTOCOLS = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2025_03_26,
  McpProtocol.v2024_11_05
] as const

/** The verbs MCP serves unless told otherwise. */
const VERBS: ReadonlyArray<Verb> = ["guide", "check", "draw", "edit"]

/** The package's version, what the server says it is (`serverInfo`); a test holds it to package.json's. */
export const VERSION = "3.0.0"

const mcpBase = (options: McpOptions | undefined) => {
  const chosen = Toolkit.make(...Array.map(options?.verbs ?? VERBS, (v) => toolkit.tools[v]))
  return {
    name: options?.name ?? "effect-diagram",
    version: options?.version ?? VERSION,
    instructions,
    protocols: PROTOCOLS,
    registrations: Layer.provide(
      McpServer.toolkit(chosen, { content: { draw: drawContent, diff: diffContent, film_sheet: sheetContent } }),
      toolkitLayer
    )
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
/** The sessions whose refs are kept at once, unless told otherwise: as many as `McpServer` keeps sessions by default. */
const MOST_SESSIONS = 10_000

/**
 * Each session its own `Refs`, made on its first request and dropped once idle for `SESSION_IDLE`. Past `most` of
 * them the longest idle go first, as `McpServer` drops its sessions: a store a request is using is never dropped, so
 * only requests in flight can pass `most`, until the next request. A session dropped starts again with no refs.
 */
export const sessionStores = (most: number) =>
  Effect.map(LayerMap.make((_session: string) => refs(), { idleTimeToLive: SESSION_IDLE }), (stores) => {
    /** The session idle the longest, if there are more than `most` and any is idle: every store idles the same time. */
    const surplus = (): Option.Option<string> => {
      const { state } = stores.rcMap
      if (isClosed(state) || MutableHashMap.size(state.map) <= most) return Option.none()
      const idle = Array.filter(Array.fromIterable(state.map), ([, store]) => store.refCount === 0)
      return Array.match(idle, {
        onEmpty: () => Option.none(),
        onNonEmpty: (all) =>
          Option.some(Array.min(all, Order.mapInput(Order.Number, ([, store]) => store.expiresAt))[0])
      })
    }
    const trim: Effect.Effect<void> = Effect.suspend(() =>
      Option.match(surplus(), {
        onNone: () => Effect.void,
        onSome: (session) => Effect.andThen(stores.invalidate(session), trim)
      })
    )
    // The session's own store is taken first, so it is in use while the others are trimmed.
    return (session: string) => Effect.tap(stores.contextEffect(session), trim)
  })

/**
 * Each MCP session its own `Refs` (`sessionStores`), so a client never reads another's refs; a request outside a
 * session (no `Mcp-Session-Id`) uses the host's.
 */
const sessionRefs = (most: number) =>
  McpServer.middleware<{ provides: Refs }>()(Effect.gen(function*() {
    const shared = yield* Refs
    const storeOf = yield* sessionStores(most)
    return (effect, { sessionId }) =>
      sessionId === undefined
        ? Effect.provideService(effect, Refs, shared)
        : Effect.scopedWith((scope) =>
          Effect.flatMap(
            Scope.provide(storeOf(sessionId), scope),
            (context) => Effect.provideContext(effect, context)
          )
        )
  }))

/**
 * The MCP server on an HttpRouter (a docs site's `/mcp`, so a visitor's agent can add it by URL). Each MCP session
 * keeps its own refs, at most `maxSessions` sessions' at once (10,000 unless given), and its instructions say what the
 * host can do (`capabilities`).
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
  const most = options?.maxSessions === "unbounded" ? Infinity : options?.maxSessions ?? MOST_SESSIONS
  return Layer.unwrap(Effect.map(capabilities, (can) =>
    Layer.orDie(McpServer.layerHttp({
      ...base,
      instructions: instructionsFor(can),
      registrations: Layer.provide(base.registrations, sessionRefs(most).layer),
      path: options?.path === undefined ? "/mcp" : `/${String.replace(options.path, /^\/+/, "")}`,
      ...(options?.allowedOrigins === undefined ? {} : { allowedOrigins: options.allowedOrigins }),
      ...(options?.maxSessions === undefined ? {} : { maxSessions: options.maxSessions })
    }))))
}
