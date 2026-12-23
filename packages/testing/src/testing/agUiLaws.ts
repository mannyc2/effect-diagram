/**
 * The AG-UI law of `EcosystemLaws` (spec 07 §2.1), apart from the rest because it alone reaches the AG-UI modules
 * Effect 4 marks experimental (`effect/ai/AgUiSchema`, through `@effect-diagram/agent/AgUi`):
 * `agUiStreamProtocolLaw`, an `AgUi` run over a model of its own that writes a `draw` call opens with `RUN_STARTED`,
 * sends the call's start, arguments, end and result in that order with the diagram drawn as it is written
 * (`PROVISIONAL`), and ends with `RUN_FINISHED`, every event AG-UI's; a model that errs ends its run with `RUN_ERROR`
 * and the stream does not fail.
 *
 * @stability experimental
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as AgUi from "@effect-diagram/agent/AgUi"
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Text from "@effect-diagram/text/Text"
import * as AgUiSchema from "effect/ai/AgUiSchema"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { guarded, outcome } from "../internal/testing/run.ts"
import type { LawError } from "./models.ts"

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
): Effect.Effect<void, LawError, Text.TextMetrics | Text.Fonts> =>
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
      return yield* outcome("agUiStreamProtocolLaw", broke, { types, provisional: drawn.length })
    })
  )
