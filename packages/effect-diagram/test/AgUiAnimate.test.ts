/**
 * AG-UI's `animate`: a run over a scripted model whose turn calls `animate` streams the call, its answer and then its
 * animation as keyframes (`AgUi.ANIMATION`), and ends with `RUN_FINISHED`; a refused call shows no animation, and a
 * model that breaks after it ends the run with `RUN_ERROR`, the stream not failing.
 *
 * Every expected value is worked out from the inputs. A story's base shows at once and rests 600 ms (`Story`'s hold);
 * each later entry moves in over 200 ms (`Motion.show`'s default transition), then rests 600 ms. The keyframes are at
 * the end of each of those clips and the middle of each that moves (no hold), and no more than twelve. Each call is
 * compiled once, for its answer and its animation both: one ref stored a call. A run reads its own context, never
 * the one its handler was made in.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as AgUiSchema from "effect/ai/AgUiSchema"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

type Part = AiResponse.StreamPartEncoded

const JsonText = Schema.fromJsonString(Schema.Unknown)
const writeJson = Schema.encodeUnknownEffect(JsonText)
const readJson = Schema.decodeUnknownEffect(JsonText)

const finish = (reason: "stop" | "tool-calls"): Part => ({
  type: "finish",
  reason,
  usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
})

/** Where something runs: the handler's making or the run, each setting it its own way. */
class Where extends Context.Reference<string>("test/Where", { defaultValue: () => "nowhere" }) {}

/** A model that answers each call with its next round of parts, saying in `heard` where each call ran. */
const scripted = (rounds: ReadonlyArray<ReadonlyArray<Part>>, heard: Array<string>) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    Effect.suspend(() => {
      let round = 0
      return LanguageModel.make({
        generateText: () => Effect.succeed([]),
        streamText: () =>
          Stream.unwrap(Effect.map(Effect.service(Where), (where) => {
            heard.push(where)
            return Stream.fromIterable(rounds[round++] ?? [])
          }))
      })
    })
  )

/** The refs store, counting what is put in it: one ref a compile of an `animate` call. */
const counted = (puts: { count: number }) =>
  Layer.effect(
    Agent.Refs,
    Effect.map(Effect.service(Agent.Refs), (refs) =>
      Agent.Refs.of({
        ...refs,
        put: (input) => {
          puts.count++
          return refs.put(input)
        }
      }))
  ).pipe(Layer.provide(Agent.refs()))

/**
 * The events of one run of `AgUi.handler()` over the scripted model, the handler made under `Where` "the handler" and
 * run under "the run"; the refs put, and where each call to the model ran.
 */
const runWith = (rounds: ReadonlyArray<ReadonlyArray<Part>>) =>
  Effect.gen(function*() {
    const puts: { count: number } = { count: 0 }
    const heard: Array<string> = []
    const agUi = yield* AgUi.handler().pipe(
      Effect.provideService(Where, "the handler"),
      Effect.provide(
        Layer.mergeAll(
          scripted(rounds, heard),
          counted(puts),
          Diagram.register([Flowchart]),
          Testing.fixedText(),
          Text.layerFontsBuiltin
        )
      )
    )
    const events = yield* Stream.runCollect(agUi.run({
      threadId: "thread-1",
      runId: "run-1",
      messages: [{ id: "m-1", role: "user", content: "Show the plan becoming a shipment." }],
      tools: [],
      context: []
    })).pipe(Effect.provideService(Where, "the run"))
    return { events, puts: puts.count, heard }
  })

/** The events of one run of `AgUi.handler()` over the scripted model. */
const runOver = (rounds: ReadonlyArray<ReadonlyArray<Part>>) => Effect.map(runWith(rounds), (r) => r.events)

/** What a tool result carries, read from its JSON. */
const answerOf = (event: AgUiSchema.Event | undefined) =>
  readJson(event?.type === "TOOL_CALL_RESULT" && typeof event.content === "string" ? event.content : "")

/** A `PROVISIONAL` event's drawing, as the test reads it. */
const readDrawings = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ svg: Schema.String })))

const diagram = { type: "flowchart", model: { nodes: [{ id: "a", label: "Plan" }], edges: [] } }

const started: AgUiSchema.Event = {
  type: "RUN_STARTED",
  threadId: "thread-1",
  runId: "run-1",
  protocolVersion: AgUiSchema.protocolVersion
}

describe("AgUi's animate", () => {
  it.effect("a story: the call, its answer, its animation as keyframes, the model's words, RUN_FINISHED", () =>
    Effect.gen(function*() {
      const story = [
        { _tag: "Step", id: "b", patch: [{ op: "add", path: "/nodes/-", value: { id: "b", label: "Ship" } }] }
      ]
      // The arguments as the model writes them, in two pieces.
      const written = [`{"diagram":${yield* writeJson(diagram)},`, `"story":${yield* writeJson(story)}}`]
      const { events, heard, puts } = yield* runWith([
        [
          { type: "tool-params-start", id: "call-1", name: "animate" },
          ...Array.map(written, (delta): Part => ({ type: "tool-params-delta", id: "call-1", delta })),
          { type: "tool-params-end", id: "call-1" },
          { type: "tool-call", id: "call-1", name: "animate", params: { diagram, story } },
          finish("tool-calls")
        ],
        [
          { type: "text-start", id: "text-1" },
          { type: "text-delta", id: "text-1", delta: "It moves." },
          { type: "text-end", id: "text-1" },
          finish("stop")
        ]
      ])
      expect(events).toEqual([
        started,
        { type: "STEP_STARTED", stepName: "step-1" },
        { type: "TOOL_CALL_START", toolCallId: "call-1", toolCallName: "animate" },
        { type: "TOOL_CALL_ARGS", toolCallId: "call-1", delta: written[0] },
        { type: "TOOL_CALL_ARGS", toolCallId: "call-1", delta: written[1] },
        { type: "TOOL_CALL_END", toolCallId: "call-1" },
        { type: "TOOL_CALL_RESULT", messageId: expect.any(String), toolCallId: "call-1", content: expect.any(String) },
        { type: "CUSTOM", name: AgUi.ANIMATION, value: expect.anything() },
        { type: "STEP_FINISHED", stepName: "step-1" },
        { type: "STEP_STARTED", stepName: "step-2" },
        { type: "TEXT_MESSAGE_START", messageId: "text-1", role: "assistant" },
        { type: "TEXT_MESSAGE_CONTENT", messageId: "text-1", delta: "It moves." },
        { type: "TEXT_MESSAGE_END", messageId: "text-1" },
        { type: "STEP_FINISHED", stepName: "step-2" },
        {
          type: "RUN_FINISHED",
          threadId: "thread-1",
          runId: "run-1",
          usage: [{ inputTokens: 2, outputTokens: 2, totalTokens: 4 }]
        }
      ])
      // base at 0, resting to 600; b moving in to 800, resting to 1400.
      const labels = [{ name: "base", atMs: 0 }, { name: "b", atMs: 600 }]
      // The call asked for the audit (the default), so its answer carries no frames.
      expect(yield* answerOf(events[6])).toEqual({
        ok: true,
        durationMs: 1400,
        labels,
        findings: [],
        problems: [],
        summary: "1400 ms, 2 labels, 0 findings",
        ref: expect.any(String)
      })
      const custom = events[7]
      const animation = custom?.type === "CUSTOM" ? (custom.value as AgUi.Animation) : undefined
      // Each clip's end, and 700, the middle of b's move in from 600 to 800; the holds have no middle.
      expect(animation).toEqual({
        toolCallId: "call-1",
        durationMs: 1400,
        labels,
        frames: Array.map([0, 600, 700, 800, 1400], (atMs) => ({ atMs, svg: expect.stringMatching(/^<svg/) }))
      })
      // The first keyframe is the base, which has no Ship; the last is b at rest, which draws it.
      expect(animation?.frames[0]?.svg).toContain(">Plan</tspan>")
      expect(animation?.frames[0]?.svg).not.toContain("Ship")
      expect(animation?.frames[4]?.svg).toContain(">Ship</tspan>")
      // Mid-move, b is on its way: drawn, but not yet as it rests.
      expect(animation?.frames[2]?.svg).toContain(">Ship</tspan>")
      expect(animation?.frames[2]?.svg).not.toBe(animation?.frames[4]?.svg)
      // One compile for the answer and the animation; both rounds of the model ran in the run's own context.
      expect([puts, heard]).toEqual([1, ["the run", "the run"]])
    }))

  it.effect("a failing animate: refused, with no animation; the model breaking next ends the run with RUN_ERROR", () =>
    Effect.gen(function*() {
      const params = { diagram, story: [], motion: { clips: [] } }
      const events = yield* runOver([
        [{ type: "tool-call", id: "call-1", name: "animate", params }, finish("tool-calls")],
        [{ type: "error", error: "the model broke" }]
      ])
      expect(events).toEqual([
        started,
        { type: "STEP_STARTED", stepName: "step-1" },
        { type: "TOOL_CALL_START", toolCallId: "call-1", toolCallName: "animate" },
        { type: "TOOL_CALL_ARGS", toolCallId: "call-1", delta: yield* writeJson(params) },
        { type: "TOOL_CALL_END", toolCallId: "call-1" },
        { type: "TOOL_CALL_RESULT", messageId: expect.any(String), toolCallId: "call-1", content: expect.any(String) },
        { type: "STEP_FINISHED", stepName: "step-1" },
        { type: "STEP_STARTED", stepName: "step-2" },
        { type: "RUN_ERROR", message: "The model reported an error." }
      ])
      const why = "give a story or a motion spec, not both"
      expect(yield* answerOf(events[5])).toEqual({
        ok: false,
        durationMs: 0,
        labels: [],
        findings: [],
        problems: [{ code: "wrong-value", severity: "error", at: "", message: why }],
        summary: `nothing animated: 1 error, 0 warnings (first: wrong-value at /: ${why})`
      })
    }))
})

describe("AgUi's provisional drawing", () => {
  it.effect("a diagram written in the line form is drawn as each of its lines ends, as a { type, model } is", () =>
    Effect.gen(function*() {
      const lines = "flowchart\na \"Plan\"\nb \"Ship\"\na -> b\n"
      const params = { diagram: lines, as: "svg" }
      // The arguments as the model writes them, a few characters at a time.
      const args = globalThis.Array.from(yield* writeJson(params))
      const deltas = Array.map(Array.chunksOf(args, 7), (cs) => Array.join(cs, ""))
      const events = yield* runOver([
        [
          { type: "tool-params-start", id: "call-1", name: "draw" },
          ...Array.map(deltas, (delta): Part => ({ type: "tool-params-delta", id: "call-1", delta })),
          { type: "tool-params-end", id: "call-1" },
          { type: "tool-call", id: "call-1", name: "draw", params },
          finish("tool-calls")
        ],
        [finish("stop")]
      ])
      const drawn = Array.filterMap(
        events,
        (e) => e.type === "CUSTOM" && e.name === AgUi.PROVISIONAL ? Result.succeed(e.value) : Result.failVoid
      )
      // The header alone, then each part as its line ends: one drawing a state, none repeated.
      expect(drawn.length).toBeGreaterThanOrEqual(3)
      expect(drawn[0]).toMatchObject({ toolCallId: "call-1", verb: "draw", type: "flowchart" })
      const svgs = Array.map(yield* readDrawings(drawn), (d) => d.svg)
      expect(svgs).toEqual(Array.map(svgs, () => expect.stringMatching(/^<svg/)))
      expect(svgs.at(-1)).toContain("Ship")
      expect(svgs[0]).not.toContain("Plan")
      expect(Array.dedupe(svgs).length).toBe(svgs.length)
    }))
})
