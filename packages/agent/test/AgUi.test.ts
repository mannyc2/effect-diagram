/**
 * `AgUi`: a run of a model with the verbs as its tools, as the events a page is sent. The model here is a script: each
 * time it is asked it says its next round, and keeps what it was asked. While it writes a call's diagram, the diagram
 * so far is drawn (`PROVISIONAL`); after an `animate` call its keyframes follow (`ANIMATION`).
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as AgUi from "@effect-diagram/agent/AgUi"
import { describe, expect, it } from "@effect/vitest"
import * as AgUiSchema from "effect/ai/AgUiSchema"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as Prompt from "effect/ai/Prompt"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { host, LINES, marksOf } from "./boxes.ts"

type Part = AiResponse.StreamPartEncoded
type Round = ReadonlyArray<Part>

const finish = (reason: "stop" | "tool-calls"): Part => ({
  type: "finish",
  reason,
  usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
})
const DONE: Round = [finish("stop")]
/** A call as the model writes it, its arguments a piece at a time. */
const call = (id: string, name: string, params: unknown, pieces: ReadonlyArray<string>): Round => [
  { type: "tool-params-start", id, name },
  ...Array.map(pieces, (delta): Part => ({ type: "tool-params-delta", id, delta })),
  { type: "tool-params-end", id },
  { type: "tool-call", id, name, params }
]

/** What a model was asked: the prompt, and the tools it may call. */
interface Asked {
  readonly prompt: Prompt.Prompt
  readonly tools: ReadonlyArray<string>
}
/** A model that says a round each time it is asked, the last again once they are over. */
const scripted = (rounds: ReadonlyArray<Round>, asked: Array<Asked>) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () => Effect.succeed([]),
      streamText: ({ prompt, tools }) =>
        Stream.suspend(() => {
          asked.push({ prompt, tools: Array.map(tools, (t) => t.name) })
          return Stream.fromIterable(rounds[Math.min(asked.length, rounds.length) - 1] ?? [])
        })
    })
  )

const INPUT: AgUiSchema.RunAgentInput = {
  threadId: "thread-1",
  runId: "run-1",
  messages: [{ id: "m-1", role: "user", content: "Draw it." }],
  tools: [],
  context: []
}
/** A run's events, and what the model was asked. */
const runOf = (rounds: ReadonlyArray<Round>, options?: AgUi.Options, input: Partial<AgUiSchema.RunAgentInput> = {}) =>
  Effect.gen(function*() {
    const asked: Array<Asked> = []
    const { run } = yield* AgUi.handler(options).pipe(
      Effect.provide(Layer.merge(scripted(rounds, asked), host()))
    )
    return { events: yield* Stream.runCollect(run({ ...INPUT, ...input })), asked }
  })
const SVG = expect.stringMatching(/^<svg /)
const STARTED = {
  type: "RUN_STARTED",
  threadId: "thread-1",
  runId: "run-1",
  protocolVersion: AgUiSchema.protocolVersion
}
/** What each `PROVISIONAL` event says, its drawing as the parts it shows, its problems as their codes. */
const Shown = Schema.Struct({
  toolCallId: Schema.String,
  verb: Schema.String,
  type: Schema.String,
  svg: Schema.String,
  problems: Schema.Array(Schema.Struct({ code: Schema.String }))
})
const readShown = Schema.decodeUnknownEffect(Schema.Array(Shown))
const customs = (events: ReadonlyArray<AgUiSchema.Event>, name: string) =>
  Array.flatMap(events, (e) => (e.type === "CUSTOM" && e.name === name ? [e.value] : []))
const drawings = (events: ReadonlyArray<AgUiSchema.Event>) =>
  Effect.map(
    readShown(customs(events, AgUi.PROVISIONAL)),
    (all) =>
      Array.map(all, ({ problems, svg, ...said }) => ({
        ...said,
        parts: Array.filter(marksOf(svg), (id) => !String.includes(id, "#")),
        codes: Array.map(problems, (p) => p.code)
      }))
  )

describe("a run", () => {
  it.effect("is each round's events in order, a call's drawing right after the piece that wrote it", () =>
    Effect.gen(function*() {
      const params = { diagram: LINES, as: "words" }
      const pieces = ["{\"diagram\":\"boxes\\na \\\"Hi\\\"\\n", "b\\na -> b\\n\"", ",\"as\":\"words\"}"]
      const { events } = yield* runOf([
        [...call("call-1", "draw", params, pieces), finish("tool-calls")],
        [
          { type: "text-start", id: "text-1" },
          { type: "text-delta", id: "text-1", delta: "Done." },
          { type: "text-end", id: "text-1" },
          finish("stop")
        ]
      ])
      const args = (delta: string | undefined) => ({ type: "TOOL_CALL_ARGS", toolCallId: "call-1", delta })
      const value = (problems: unknown) => ({ toolCallId: "call-1", verb: "draw", type: "boxes", svg: SVG, problems })
      expect(events).toEqual([
        STARTED,
        { type: "STEP_STARTED", stepName: "step-1" },
        { type: "TOOL_CALL_START", toolCallId: "call-1", toolCallName: "draw" },
        args(pieces[0]),
        { type: "CUSTOM", name: AgUi.PROVISIONAL, value: value(expect.any(globalThis.Array)) },
        args(pieces[1]),
        { type: "CUSTOM", name: AgUi.PROVISIONAL, value: value([]) },
        args(pieces[2]),
        { type: "TOOL_CALL_END", toolCallId: "call-1" },
        {
          type: "TOOL_CALL_RESULT",
          messageId: expect.any(globalThis.String),
          toolCallId: "call-1",
          content: expect.stringMatching(/^\{"_tag":"Words"/)
        },
        { type: "STEP_FINISHED", stepName: "step-1" },
        { type: "STEP_STARTED", stepName: "step-2" },
        { type: "TEXT_MESSAGE_START", messageId: "text-1", role: "assistant" },
        { type: "TEXT_MESSAGE_CONTENT", messageId: "text-1", delta: "Done." },
        { type: "TEXT_MESSAGE_END", messageId: "text-1" },
        { type: "STEP_FINISHED", stepName: "step-2" },
        {
          type: "RUN_FINISHED",
          threadId: "thread-1",
          runId: "run-1",
          usage: [{ inputTokens: 2, outputTokens: 2, totalTokens: 4 }]
        }
      ])
    }))

  it.effect("ends with an error where the page sends a tool with a verb's name", () =>
    Effect.gen(function*() {
      const { asked, events } = yield* runOf([DONE], {}, { tools: [{ name: "draw", description: "The page's own." }] })
      expect(events).toEqual([STARTED, { type: "RUN_ERROR", message: "a tool the page sent has a verb's name" }])
      expect(asked).toEqual([])
    }))

  it.effect("ends with an error where the model breaks", () =>
    Effect.gen(function*() {
      const { events } = yield* runOf([[{ type: "error", error: "broken" }]])
      expect(Option.getOrThrow(Array.last(events))).toMatchObject({ type: "RUN_ERROR" })
    }))

  const tools: ReadonlyArray<readonly [string, AgUi.Options | undefined, ReadonlyArray<string>]> = [
    ["guide, check, draw, edit and animate unless told", undefined, ["animate", "check", "draw", "edit", "guide"]],
    ["the verbs it is told", { verbs: ["moves", "diff"] }, ["diff", "moves"]]
  ]
  for (const [name, options, verbs] of tools) {
    it.effect(`gives the model ${name}`, () =>
      Effect.gen(function*() {
        const { asked } = yield* runOf([DONE], options)
        expect(Array.map(asked, (a) => Array.sort(a.tools, Order.String))).toEqual([verbs])
      }))
  }

  const systems: ReadonlyArray<readonly [string, string | undefined, string]> = [
    ["how to go about it", undefined, Agent.instructions],
    ["how to go about it, then the program's own words", "Be brief.", `${Agent.instructions}\n\nBe brief.`]
  ]
  for (const [name, system, said] of systems) {
    it.effect(`tells the model ${name}`, () =>
      Effect.gen(function*() {
        const { asked } = yield* runOf([DONE], { system })
        const told = Array.flatMap(asked, (a) => Array.filter(a.prompt.content, (m) => m.role === "system"))
        expect(Array.map(told, (m) => m.content)).toEqual([said])
      }))
  }

  for (const [name, maxSteps, rounds] of [["8 unless told", undefined, 8], ["as many as it is told", 2, 2]] as const) {
    it.effect(`takes at most so many rounds, ${name}`, () =>
      Effect.gen(function*() {
        const guide: Round = [{ type: "tool-call", id: "c", name: "guide", params: {} }, finish("tool-calls")]
        const { asked } = yield* runOf([guide], { maxSteps })
        expect(asked).toHaveLength(rounds)
      }))
  }
})

describe("a diagram being written", () => {
  /** What is drawn while a call is written in these pieces. */
  const written = (pieces: ReadonlyArray<string>, name = "draw", options?: AgUi.Options) =>
    Effect.flatMap(
      runOf([[...call("call-1", name, { diagram: LINES, as: "words" }, pieces), finish("tool-calls")], DONE], options),
      ({ events }) => drawings(events)
    )
  const drawn = (parts: ReadonlyArray<string>, codes: ReadonlyArray<string>, verb = "draw") => ({
    toolCallId: "call-1",
    verb,
    type: "boxes",
    parts,
    codes
  })

  it.effect("is drawn as each line of its text ends, wherever a piece cuts it", () =>
    Effect.gen(function*() {
      const shown = yield* written(["{\"diagram\":\"boxes\\na\\", "nb \\\"B", "o", "\\\"\\na -> b\\n", "\"}"])
      // The first line alone has no nodes, which a model needs. The third piece ends no line. The last ends the text
      // itself, which is no longer called unfinished.
      const whole = ["links/a->b", "nodes/a", "nodes/b"]
      expect(shown).toEqual([
        drawn([], ["omitted", "missing-field"]),
        drawn(["nodes/a"], ["omitted", "boxes/alone"]),
        drawn(whole, ["omitted"]),
        drawn(whole, [])
      ])
    }))

  it.effect("is drawn as each part of its model closes, and says that some are left out until it has", () =>
    Effect.gen(function*() {
      const shown = yield* written([
        "{\"diagram\":{\"type\":\"boxes\",\"model\":{\"nodes\":[{\"id\":\"a\"},{\"id\":\"b\"}",
        ",{\"id\":",
        "\"c\"}],\"links\":[{\"from\":\"a\",\"to\":\"b\"},{\"from\":\"b\",\"to\":\"c\"}]}}",
        ",\"as\":\"words\"}"
      ])
      expect(shown).toEqual([
        drawn(["nodes/a", "nodes/b"], ["omitted", "boxes/alone", "boxes/alone"]),
        drawn(["links/a->b", "links/b->c", "nodes/a", "nodes/b", "nodes/c"], [])
      ])
    }))

  it.effect("is not drawn again by what follows it in the call", () =>
    Effect.gen(function*() {
      const text = "{\"diagram\":\"boxes: a > b\""
      expect(yield* written([text, ",\"widths\":[320", ",400]", "}"])).toEqual([
        drawn(["links/a->b", "nodes/a", "nodes/b"], [])
      ])
    }))

  for (const verb of ["check", "edit"]) {
    it.effect(`is drawn for ${verb} too`, () =>
      Effect.gen(function*() {
        const shown = yield* written(["{\"diagram\":\"boxes: a > b\"}"], verb)
        expect(shown).toEqual([drawn(["links/a->b", "nodes/a", "nodes/b"], [], verb)])
      }))
  }

  const none: ReadonlyArray<readonly [string, string, string, AgUi.Options | undefined]> = [
    ["for a verb that draws none", "guide", "{\"diagram\":\"boxes: a > b\"}", undefined],
    ["where the host asks for none", "draw", "{\"diagram\":\"boxes: a > b\"}", { streamProvisional: false }],
    ["of a type not served", "draw", "{\"diagram\":\"rings: a > b\"}", undefined],
    ["of a ref", "draw", "{\"diagram\":{\"ref\":\"r\"}}", undefined],
    ["before the diagram's type is there", "draw", "{\"diagram\":{\"model\":{\"nodes\":[]}", undefined]
  ]
  for (const [name, verb, text, options] of none) {
    it.effect(`is not drawn ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* written([text], verb, options)).toEqual([])
      }))
  }

  it.effect("is drawn from its own call's arguments where two are written at once", () =>
    Effect.gen(function*() {
      const a = call("call-a", "draw", {}, [])
      const b = call("call-b", "check", {}, [])
      const piece = (id: string, delta: string): Part => ({ type: "tool-params-delta", id, delta })
      const { events } = yield* runOf([[
        ...Array.take(a, 1),
        ...Array.take(b, 1),
        piece("call-a", "{\"diagram\":\"boxes: "),
        piece("call-b", "{\"diagram\":\"boxes: x"),
        piece("call-a", "a\"}"),
        piece("call-b", " > y\"}"),
        ...Array.drop(a, 1),
        ...Array.drop(b, 1),
        finish("tool-calls")
      ], DONE])
      expect(Array.map(yield* drawings(events), (s) => [s.toolCallId, s.verb, s.parts])).toEqual([
        ["call-a", "draw", ["nodes/a"]],
        ["call-b", "check", ["links/x->y", "nodes/x", "nodes/y"]]
      ])
    }))
})

/** How long each `ANIMATION` event says its call's runs. */
const readLengths = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ toolCallId: Schema.String, durationMs: Schema.Finite }))
)

describe("an animation", () => {
  const animate = (id: string, params: unknown): Round => [{ type: "tool-call", id, name: "animate", params }]
  const story = [{ _tag: "Step", id: "c", patch: [{ op: "add", path: "/nodes/-", value: { id: "c" } }] }]

  it.effect("follows its call's answer, which says no more of it than was asked", () =>
    Effect.gen(function*() {
      const { events } = yield* runOf([[...animate("call-1", { diagram: LINES, story }), finish("tool-calls")], DONE])
      const at = Option.getOrThrow(Array.findFirstIndex(events, (e) => e.type === "TOOL_CALL_RESULT"))
      const labels = [{ name: "base", atMs: 0 }, { name: "c", atMs: 600 }]
      expect(events[at]).toMatchObject({ content: expect.not.stringContaining("\"frames\"") })
      expect(events[at + 1]).toEqual({
        type: "CUSTOM",
        name: AgUi.ANIMATION,
        value: {
          toolCallId: "call-1",
          durationMs: 1400,
          labels,
          frames: Array.map([0, 600, 700, 800, 1400], (atMs) => ({ atMs, svg: SVG }))
        }
      })
      expect(customs(events, AgUi.ANIMATION)).toHaveLength(1)
    }))

  it.effect("is each call's own, and none for a call refused", () =>
    Effect.gen(function*() {
      const { events } = yield* runOf([[
        ...animate("call-1", { diagram: LINES, story: [] }),
        ...animate("call-2", { diagram: LINES, story: [], motion: { steps: [] } }),
        ...animate("call-3", { diagram: LINES, story }),
        finish("tool-calls")
      ], DONE])
      const said = yield* readLengths(customs(events, AgUi.ANIMATION))
      const lengths = Record.fromEntries(Array.map(said, (s) => [s.toolCallId, s.durationMs]))
      expect(said).toHaveLength(2)
      expect(lengths).toEqual({ "call-1": 600, "call-3": 1400 })
    }))
})

describe("a conversation's earlier pictures", () => {
  /** What a model is sent of a part: a text, a call's tool, a tool's result, or a file's data. */
  const sentOf = (part: Prompt.Part): unknown =>
    part.type === "text"
      ? part.text
      : part.type === "tool-call"
      ? part.name
      : part.type === "tool-result"
      ? part.result
      : part.type === "file"
      ? [part.mediaType, part.data]
      : part.type
  const heard = (messages: ReadonlyArray<AgUiSchema.Message>) =>
    Effect.map(
      runOf([DONE], { verbs: ["draw", "diff", "check"] }, {
        messages,
        tools: [{ name: "photo", description: "The page's." }]
      }),
      ({ asked }) =>
        Array.flatMap(asked, ({ prompt }) =>
          Array.flatMap(prompt.content, (message): ReadonlyArray<unknown> => {
            if (message.role === "system") return []
            const parts: ReadonlyArray<Prompt.Part> = message.content
            return Array.map(parts, (part) => [message.role, sentOf(part)])
          }))
    )
  const calls = (id: string, ...names: ReadonlyArray<string>): AgUiSchema.Message => ({
    id,
    role: "assistant",
    toolCalls: Array.map(
      names,
      (name, i) => ({ id: `${id}-${i}`, type: "function", function: { name, arguments: "{}" } })
    )
  })
  const result = (toolCallId: string, content: string): AgUiSchema.Message => ({
    id: `r-${toolCallId}`,
    role: "tool",
    toolCallId,
    content
  })
  const ask = (id: string, content: string): AgUiSchema.Message => ({ id, role: "user", content })
  const picture = (verb: string, data: string) => [
    ["user", `The picture ${verb} answered with:`],
    ["user", ["image/png", data]]
  ]

  it.effect("are pictures to the model, after the last answer of their round, each answer keeping its words", () =>
    Effect.gen(function*() {
      expect(
        yield* heard([
          ask("u-1", "Draw it."),
          calls("a", "draw", "diff"),
          result("a-0", "{\"_tag\":\"Png\",\"png\":\"AQID\",\"ref\":\"r\"}"),
          result("a-1", "{\"png\":\"BAUG\",\"words\":\"no change\"}"),
          calls("b", "draw"),
          result("b-0", "{\"_tag\":\"Png\",\"png\":\"BwgJ\"}"),
          ask("u-2", "Wider.")
        ])
      ).toEqual([
        ["user", "Draw it."],
        ["assistant", "draw"],
        ["assistant", "diff"],
        ["tool", { _tag: "Png", ref: "r" }],
        ["tool", { words: "no change" }],
        ...picture("draw", "AQID"),
        ...picture("diff", "BAUG"),
        ["assistant", "draw"],
        ["tool", { _tag: "Png" }],
        ...picture("draw", "BwgJ"),
        ["user", "Wider."]
      ])
    }))

  it.effect("come last where nothing was said since", () =>
    Effect.gen(function*() {
      const sent = yield* heard([ask("u-1", "Draw it."), calls("a", "draw"), result("a-0", "{\"png\":\"AQID\"}")])
      expect(Array.takeRight(sent, 3)).toEqual([["tool", {}], ...picture("draw", "AQID")])
    }))

  const kept: ReadonlyArray<readonly [string, tool: string, content: string, result: unknown]> = [
    ["of a tool of the page's own", "photo", "{\"png\":\"AQID\"}", { png: "AQID" }],
    ["of a verb that answers with none", "check", "{\"png\":\"AQID\"}", { png: "AQID" }],
    ["with no picture in it", "draw", "{\"svg\":\"<svg/>\"}", { svg: "<svg/>" }],
    ["that is no JSON", "draw", "gone", "gone"]
  ]
  for (const [name, tool, content, said] of kept) {
    it.effect(`are none in an answer ${name}, which stays as it is`, () =>
      Effect.gen(function*() {
        expect(yield* heard([ask("u-1", "Go."), calls("a", tool), result("a-0", content), ask("u-2", "On.")])).toEqual([
          ["user", "Go."],
          ["assistant", tool],
          ["tool", said],
          ["user", "On."]
        ])
      }))
  }
})
