/**
 * `EcosystemLaws`: what the opt-in integrations promise, each checked with no network, no model provider and no
 * platform:
 *
 * - `assetsHttpSecurityLaw`: `Assets.layerHttp` refuses a host `allow` refuses, a redirect from an allowed host to a
 *   loopback or link-local address, a name that resolves to a private address, SVG labelled as a PNG, a body that
 *   streams past `maxBytes` (whatever `Content-Length` says), and a PNG whose header claims a decoder bomb; and twenty
 *   lookups of one picture at once and five after fetch it once.
 * - `agUiStreamProtocolLaw`: an `AgUi` run over a model of its own that writes a `draw` call opens with
 *   `RUN_STARTED`, sends the call's start, arguments, end and result in that order with the diagram drawn as it is
 *   written (`PROVISIONAL`), and ends with `RUN_FINISHED`, every event AG-UI's; a model that errs ends its run with
 *   `RUN_ERROR` and the stream does not fail.
 * - `hotReloadServiceLaw`: a running board given no look follows the host's live theme (`Look.ThemeService`): a new
 *   look set on it is the board's look and drawing, on the same board, with no restart; and a layer kept in a
 *   `LayerRef` is built once while kept, released when invalidated, built afresh after, and leaves no fiber running.
 * - `eventLogHlcConvergenceLaw` (`./eventLogLaws.ts`): two boards over one in-memory event log that edit a document at
 *   once agree with each other and with the log replayed in time order, `accept` asked of each edit; a drag on a part
 *   no edit touches is still in hand once they synced; and the log's compaction keeps the events in time order.
 *
 * @stability experimental
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as AgUi from "@effect-diagram/agent/AgUi"
import * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Assets from "@effect-diagram/render/Assets"
import * as Frames from "@effect-diagram/render/Frames"
import type * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Video from "@effect-diagram/render/Video"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as AgUiSchema from "effect/ai/AgUiSchema"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Encoding from "effect/encoding/Base64"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as LayerRef from "effect/LayerRef"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { LawResult } from "./law.ts"

export { type Convergence, eventLogHlcConvergenceLaw, type EventLogParts } from "./eventLogLaws.ts"

/** A law's verdict: holds, or the first thing that broke it. */
const verdict = (law: string, broke: string | undefined, counterexample?: unknown): LawResult =>
  broke === undefined
    ? { law, ok: true }
    : { law, ok: false, message: broke, ...(counterexample !== undefined && { counterexample }) }

/** A law that could not run: its failure is the law's. */
const guarded = <E, R>(law: string, run: Effect.Effect<LawResult, E, R>): Effect.Effect<LawResult, never, R> =>
  Effect.catchCause(run, (cause) => Effect.succeed(verdict(law, `it failed: ${Cause.pretty(cause)}`)))

// A web of its own --------------------------------------------------------------------------------------------------

/** A 1×1 PNG. */
const DOT = /*#__PURE__*/ Result.getOrThrow(
  /*#__PURE__*/ Encoding.decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
  )
)

/** A PNG header that claims 30,000 × 30,000 pixels: what a decoder bomb looks like before it is decoded. */
const BOMB = /*#__PURE__*/ (() => {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, 30_000)
  view.setUint32(20, 30_000)
  return bytes
})()

const SVG = /*#__PURE__*/ new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"><script/></svg>")

/** A body that streams `chunks` chunks of 1 KB and says nothing of its length. */
const streamed = (chunks: number): ReadableStream<Uint8Array> => {
  let sent = 0
  return new ReadableStream({
    pull: (controller) => {
      if (sent++ < chunks) controller.enqueue(new Uint8Array(1024))
      else controller.close()
    }
  })
}

/** What each address answers, and how many times each was asked. */
interface Web {
  readonly hits: Record<string, number>
  readonly layer: Layer.Layer<HttpClient.HttpClient>
}

const web = (): Web => {
  const hits: Record<string, number> = {}
  const answer = (url: URL): Response => {
    const png = { "content-type": "image/png" }
    switch (url.href) {
      case "https://cdn.test/dot.png":
        return new Response(new Uint8Array(DOT), { status: 200, headers: png })
      case "https://cdn.test/to-loopback.png":
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin.png" } })
      case "https://cdn.test/to-metadata.png":
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })
      case "https://cdn.test/to-elsewhere.png":
        return new Response(null, { status: 307, headers: { location: "https://elsewhere.test/dot.png" } })
      case "https://cdn.test/labelled.png":
        return new Response(SVG, { status: 200, headers: png })
      case "https://cdn.test/huge.png":
        return new Response(streamed(64), { status: 200, headers: png })
      case "https://cdn.test/lying.png":
        return new Response(streamed(64), { status: 200, headers: { ...png, "content-length": "10" } })
      case "https://cdn.test/bomb.png":
        return new Response(BOMB, { status: 200, headers: png })
      default:
        return new Response(new Uint8Array(DOT), { status: 200, headers: png })
    }
  }
  return {
    hits,
    layer: Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request, url) =>
        Effect.sync(() => {
          hits[url.href] = (hits[url.href] ?? 0) + 1
          return HttpClientResponse.fromWeb(request, answer(url))
        })
      )
    )
  }
}

/** The names the law's resolver knows: `cdn.test` is public, `intranet.test` is not. */
const resolveHost = (hostname: string) =>
  Effect.succeed(
    hostname === "intranet.test"
      ? ["10.0.0.5"]
      : hostname === "rebind.test"
      ? ["93.184.216.34", "127.0.0.1"]
      : ["93.184.216.34"]
  )

/**
 * `Assets.layerHttp` over a web of its own: each address that must be refused is, with an `AssetError`, and never
 * reaches a writer; the redirect targets that must not be asked never are; and twenty lookups of one picture at once,
 * then five more, fetch it once.
 */
export const assetsHttpSecurityLaw: Effect.Effect<LawResult> = /*#__PURE__*/ guarded(
  "assetsHttpSecurityLaw",
  /*#__PURE__*/ Effect.gen(function*() {
    const { hits, layer } = web()
    const refused: ReadonlyArray<readonly [string, string]> = [
      ["https://blocked.test/dot.png", "a host allow refuses"],
      ["https://cdn.test/to-loopback.png", "a redirect to 127.0.0.1"],
      ["https://cdn.test/to-metadata.png", "a redirect to 169.254.169.254"],
      ["https://cdn.test/to-elsewhere.png", "a redirect to a host allow refuses"],
      ["http://[::ffff:127.0.0.1]/dot.png", "an IPv6 address that carries 127.0.0.1"],
      ["http://localhost:8080/dot.png", "localhost"],
      ["https://intranet.test/dot.png", "a name that resolves to 10.0.0.5"],
      ["https://rebind.test/dot.png", "a name that resolves to a public address and 127.0.0.1"],
      ["https://cdn.test/labelled.png", "SVG labelled image/png"],
      ["https://cdn.test/huge.png", "64 KB streamed past a 16 KB cap"],
      ["https://cdn.test/lying.png", "64 KB streamed with Content-Length: 10"],
      ["https://cdn.test/bomb.png", "a 30,000 × 30,000 PNG header"]
    ]
    const options: Assets.HttpAssetsOptions = {
      allow: (url) => url.hostname !== "blocked.test" && url.hostname !== "elsewhere.test",
      maxBytes: 16 * 1024,
      resolveHost
    }
    const run = Effect.gen(function*() {
      const assets = yield* Assets.Assets
      const through = yield* Effect.forEach(
        refused,
        ([href, what]) => Effect.map(Effect.result(assets.resolve(href)), (r) => [what, r] as const),
        { concurrency: 1 }
      )
      const passed = Array.filter(through, ([, r]) => Result.isSuccess(r) || r.failure._tag !== "AssetError")
      yield* Effect.forEach(Array.range(1, 20), () => assets.resolve("https://cdn.test/dot.png"), { concurrency: 20 })
      for (let i = 0; i < 5; i++) yield* assets.resolve("https://cdn.test/dot.png")
      return Array.map(passed, ([what]) => what)
    })
    // @effect-diagnostics-next-line strictEffectProvide:off -- the web is the law's own
    const passed = yield* Effect.provide(run, Assets.layerHttp(options).pipe(Layer.provide(layer)))
    const never = new Set([
      "127.0.0.1",
      "169.254.169.254",
      "elsewhere.test",
      "blocked.test",
      "intranet.test",
      "localhost"
    ])
    const asked = Array.filter(
      Record.keys(hits),
      (href) => Result.match(Url.fromString(href), { onFailure: () => false, onSuccess: (u) => never.has(u.hostname) })
    )
    const fetched = hits["https://cdn.test/dot.png"] ?? 0
    const broke = passed.length > 0
      ? `layerHttp let through ${Array.join(passed, ", ")}`
      : asked.length > 0
      ? `layerHttp asked ${Array.join(asked, ", ")}`
      : fetched !== 1
      ? `twenty-five lookups of one picture fetched it ${fetched} times`
      : undefined
    return verdict("assetsHttpSecurityLaw", broke, { passed, asked, fetched })
  })
)

// Hot reload ----------------------------------------------------------------------------------------------------------

/** What the law's layer builds: the how-manyth build it is. */
class Built
  extends /*#__PURE__*/ Context.Service<Built, { readonly n: number }>()("effect-diagram/EcosystemLaws/Built")
{}

/**
 * A board on `model`, given no look, under a live theme (`Look.ThemeService`) that starts `standard`: set to
 * `contrast`, the same board takes it as its look and draws in it, within five seconds, with no restart. Then a layer
 * kept in a `LayerRef` (idle ones kept): two uses build it once; `invalidate` releases that build; the next use builds
 * it again; and once the scope closes every build is released and no fiber is left running. Its five seconds are the
 * clock's: run it under a live clock (`it.live`), not a `TestClock`, which never lets them pass.
 */
export const hotReloadServiceLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  guarded(
    "hotReloadServiceLaw",
    Effect.gen(function*() {
      const themed = yield* Effect.scoped(Effect.gen(function*() {
        const current = yield* SubscriptionRef.make(Look.standard)
        const board = yield* Effect.provideService(Board.make(diagram, model), Look.ThemeService, { current })
        const before = yield* SubscriptionRef.get(board.state)
        yield* SubscriptionRef.set(current, Look.contrast)
        const after = yield* SubscriptionRef.changes(board.state).pipe(
          Stream.filter((s) => s.look === Look.contrast),
          Stream.runHead,
          Effect.timeoutOption(Duration.seconds(5)),
          Effect.map(Option.flatten)
        )
        return Option.match(after, {
          onNone: () => "the board's look is not the theme's five seconds after it changed",
          onSome: (themed) =>
            before.look !== Look.standard
              ? "the board did not start in the theme's look"
              : Look.affects(Look.standard, Look.contrast) !== "none" &&
                  Svg.write(themed.scene) === Svg.write(before.scene)
              ? "the board took the theme's look but did not draw in it"
              : undefined
        })
      }))
      const counts = { built: 0, released: 0 }
      const layer = Layer.effect(
        Built,
        Effect.acquireRelease(
          Effect.sync(() => Built.of({ n: ++counts.built })),
          () =>
            Effect.sync(() => {
              counts.released++
            })
        )
      )
      // @effect-diagnostics-next-line experimentalApiUsage:off -- the one way to see fibers a region left running
      const diagnostics = yield* FiberDiagnostics.make()
      const kept = yield* Effect.scoped(Effect.gen(function*() {
        const ref = yield* LayerRef.make(layer, { idleTimeToLive: Duration.hours(1) })
        const use = Effect.scoped(Effect.map(ref.contextEffect, (context) => Context.get(context, Built).n))
        const a = yield* use
        const b = yield* use
        yield* ref.invalidate
        const releasedOnInvalidate = counts.released
        const c = yield* use
        return { uses: [a, b, c], releasedOnInvalidate }
        // @effect-diagnostics-next-line experimentalApiUsage:off -- FiberDiagnostics is installed as a supervisor
      })).pipe(Effect.withSupervisor(diagnostics))
      // @effect-diagnostics-next-line experimentalApiUsage:off -- finishing fibers get their turns before the count
      yield* FiberDiagnostics.settle(diagnostics)
      // @effect-diagnostics-next-line experimentalApiUsage:off -- the fibers the region left running
      const live = yield* FiberDiagnostics.snapshot(diagnostics)
      const builds = Array.join(Array.map(kept.uses, (n) => `${n}`), ", ")
      const broke = themed ??
        (builds !== "1, 1, 2"
          ? `the LayerRef's uses saw builds ${builds}, not 1, 1, 2`
          : kept.releasedOnInvalidate !== 1
          ? `invalidate released ${kept.releasedOnInvalidate} builds, not 1`
          : counts.released !== 2
          ? `${counts.built - counts.released} builds left unreleased`
          : live.length > 0
          ? `${live.length} fibers left running`
          : undefined)
      return verdict("hotReloadServiceLaw", broke, { ...kept, ...counts })
    })
  )

// AG-UI -------------------------------------------------------------------------------------------------------------

const JsonText = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown)
const writeArgs = /*#__PURE__*/ Schema.encodeUnknownEffect(JsonText)
const readArgs = /*#__PURE__*/ Schema.decodeEffect(JsonText)

/**
 * A model of the law's own: the first round writes a `draw` of `diagram`'s guide example, its arguments twelve
 * characters at a time, and the next says it is done; or, `errs`, a round that ends in an error.
 */
const scripted = (diagram: Diagram.Any, errs: boolean) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    Effect.gen(function*() {
      let round = 0
      const args = yield* writeArgs({
        diagram: { type: diagram.name, model: diagram.guide.example }
      })
      // The arguments as the model's JSON carries them: what decoding the text it wrote gives.
      const params = yield* readArgs(args)
      const deltas = Array.map(Array.chunksOf(String.split(args, ""), 12), Array.join(""))
      const finish = (reason: "stop" | "tool-calls"): AiResponse.StreamPartEncoded => ({
        type: "finish",
        reason,
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
      })
      const first: ReadonlyArray<AiResponse.StreamPartEncoded> = [
        { type: "tool-params-start", id: "call-1", name: "draw" },
        ...Array.map(
          deltas,
          (delta): AiResponse.StreamPartEncoded => ({ type: "tool-params-delta", id: "call-1", delta })
        ),
        { type: "tool-params-end", id: "call-1" },
        { type: "tool-call", id: "call-1", name: "draw", params },
        finish("tool-calls")
      ]
      const last: ReadonlyArray<AiResponse.StreamPartEncoded> = [
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "Drawn." },
        { type: "text-end", id: "text-1" },
        finish("stop")
      ]
      const broken: ReadonlyArray<AiResponse.StreamPartEncoded> = [{ type: "error", error: "the model broke" }]
      return yield* LanguageModel.make({
        generateText: () => Effect.succeed([]),
        streamText: () => Stream.suspend(() => Stream.fromIterable(errs ? broken : round++ === 0 ? first : last))
      })
    })
  )

const isEvent = /*#__PURE__*/ Schema.is(AgUiSchema.Event)

/** The events of one run of `AgUi.handler` over the scripted model. */
const runOnce = (diagram: Diagram.Any, errs: boolean) =>
  Effect.gen(function*() {
    const agUi = yield* AgUi.handler()
    return yield* Stream.runCollect(agUi.run({
      threadId: "thread-1",
      runId: errs ? "run-err" : "run-1",
      messages: [{ id: "m-1", role: "user", content: "Draw the example." }],
      tools: [],
      context: []
    }))
  }).pipe(
    // @effect-diagnostics-next-line strictEffectProvide:off -- the model, refs and types are the law's own
    Effect.provide(Layer.mergeAll(scripted(diagram, errs), Agent.refs(), Diagram.register([diagram])))
  )

/**
 * An `AgUi` run over a model of the law's own that writes a `draw` of `diagram`'s guide example: `RUN_STARTED` first
 * and `RUN_FINISHED` last; the call's start, arguments, end and result in that order; at least one `PROVISIONAL`
 * drawing of it, as SVG, while its arguments stream; every event AG-UI's. And a model that errs: `RUN_STARTED`, then
 * `RUN_ERROR` last, the stream not failing.
 */
export const agUiStreamProtocolLaw = (
  diagram: Diagram.Any
): Effect.Effect<LawResult, never, Text.TextMetrics | Text.Fonts> =>
  guarded(
    "agUiStreamProtocolLaw",
    Effect.gen(function*() {
      const events = yield* runOnce(diagram, false)
      const types = Array.map(events, (e) => e.type)
      const at = (type: string) => Array.findFirstIndex(types, (t) => t === type)
      const order = Array.getSomes([
        at("TOOL_CALL_START"),
        at("TOOL_CALL_ARGS"),
        at("TOOL_CALL_END"),
        at("TOOL_CALL_RESULT")
      ])
      const inOrder = order.length === 4 && Array.every(Array.range(1, 3), (i) => (order[i - 1] ?? 0) < (order[i] ?? 0))
      const svgOf = (e: AgUiSchema.Event): string =>
        e.type === "CUSTOM" && Predicate.hasProperty(e.value, "svg") && Predicate.isString(e.value.svg)
          ? e.value.svg
          : ""
      const drawn = Array.filter(events, (e) => e.type === "CUSTOM" && e.name === AgUi.PROVISIONAL)
      const failed = yield* runOnce(diagram, true)
      const malformed = Array.filter([...events, ...failed], (e) => !isEvent(e))
      const broke = types[0] !== "RUN_STARTED"
        ? `the run opened with ${types[0]}`
        : types.at(-1) !== "RUN_FINISHED"
        ? `the run ended with ${types.at(-1)}`
        : !inOrder
        ? `the tool call's events came as ${Array.join(Array.filter(types, String.startsWith("TOOL_CALL")), ", ")}`
        : drawn.length === 0
        ? "no PROVISIONAL drawing came while the call was written"
        : !Array.every(drawn, (e) => String.startsWith("<svg")(svgOf(e)))
        ? "a PROVISIONAL drawing carries no SVG"
        : malformed.length > 0
        ? `${malformed.length} events are not AG-UI's`
        : failed[0]?.type !== "RUN_STARTED" || failed.at(-1)?.type !== "RUN_ERROR"
        ? `a model that erred gave ${Array.join(Array.map(failed, (e) => e.type), ", ")}`
        : undefined
      return verdict("agUiStreamProtocolLaw", broke, { types, provisional: drawn.length })
    })
  )

// Swapping the encoder ------------------------------------------------------------------------------------------------

/** An encoder that keeps a copy of each frame's bytes, giving the frame back at once (`eager`) or when the next comes. */
const recording = (eager: boolean, kept: Array<Uint8Array>) =>
  Video.Encoder.of({
    encode: (frames, options) =>
      Effect.gen(function*() {
        let before: Frames.Frame | undefined
        yield* Stream.runForEach(frames, (frame) =>
          Effect.gen(function*() {
            kept.push(frame.data.slice())
            if (eager) return yield* frame.release
            if (before !== undefined) yield* before.release
            before = frame
          }))
        if (before !== undefined) yield* before.release
        return {
          out: options.out,
          frames: kept.length,
          bytes: 0,
          durationMs: Video.durationOf(kept.length, options.fps)
        }
      })
  })

/**
 * The frames `Frames.stream` hands a `Video.Encoder` do not depend on the encoder: two encoders that give frames back
 * at different times (at once, or when the next comes, as ffmpeg's does) receive the same frames, byte for byte, and
 * report the same count and length. A swapped encoder writes the same video; a swapped rasterizer draws the same
 * frames under `RenderLaws` with `LayerTransparencyLaws.providerSubstitutionLaw`.
 */
export const encoderSwapLaw = (
  scenes: ReadonlyArray<Scene.Scene>
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "encoderSwapLaw",
    Effect.gen(function*() {
      const first = scenes[0] ?? Scene.empty(1, 1)
      const seekable: Frames.Seekable = {
        durationMs: ((scenes.length - 1) * 1000) / 30,
        sample: (time) => scenes[Math.min(scenes.length - 1, Math.round((time * 30) / 1000))] ?? first,
        atFrame: (frame) => scenes[Math.min(scenes.length - 1, frame)] ?? first
      }
      const options = { format: "webm", fps: 30, width: first.width, height: first.height, out: "swap" } as const
      const under = (eager: boolean) =>
        Effect.gen(function*() {
          const kept: Array<Uint8Array> = []
          const report = yield* Frames.stream(seekable, { fps: 30 }).pipe(
            Video.encode(options),
            Effect.provideService(Video.Encoder, recording(eager, kept))
          )
          return { kept, report }
        })
      const a = yield* under(true)
      const b = yield* under(false)
      const differs = Array.findFirstIndex(
        a.kept,
        (bytes, i) => {
          const other = b.kept[i]
          return other === undefined || bytes.length !== other.length || !bytes.every((x, j) => x === other[j])
        }
      )
      const broke = a.kept.length !== b.kept.length
        ? `the encoders received ${a.kept.length} and ${b.kept.length} frames`
        : Option.match(differs, {
          onSome: (frame) => `frame ${frame} differs between the encoders`,
          onNone: () =>
            a.report.frames !== b.report.frames || a.report.durationMs !== b.report.durationMs
              ? "the encoders' reports differ"
              : a.kept.length === 0
              ? "no frame came: the law saw nothing"
              : undefined
        })
      return verdict("encoderSwapLaw", broke, { frames: a.kept.length })
    })
  )
