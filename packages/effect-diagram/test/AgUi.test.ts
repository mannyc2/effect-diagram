/**
 * `AgUi` streaming provisional drawings: a diagram drawn as far as a call's arguments write it, in the line form (an
 * escaped `\n` split across two deltas), in Mermaid and as a model in JSON, and called unfinished only while it is.
 * And a chat's later runs: what an earlier one drew reaches the model as a picture.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as Prompt from "effect/ai/Prompt"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Toy } from "./toy.ts"

type Part = AiResponse.StreamPartEncoded

const finish = (reason: "stop" | "tool-calls"): Part => ({
  type: "finish",
  reason,
  usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
})

/** A round that says it is done. */
const DONE: ReadonlyArray<Part> = [
  { type: "text-start", id: "t-1" },
  { type: "text-delta", id: "t-1", delta: "Done." },
  { type: "text-end", id: "t-1" },
  finish("stop")
]

/** A model that answers each call with its next round of parts, and keeps in `heard` the prompt it was sent. */
const scripted = (rounds: ReadonlyArray<ReadonlyArray<Part>>, heard: Array<Prompt.Prompt> = []) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () => Effect.succeed([]),
      streamText: ({ prompt }) => Stream.suspend(() => Stream.fromIterable(rounds[heard.push(prompt) - 1] ?? []))
    })
  )

/** The services a run needs beside its model. */
const services = Layer.mergeAll(
  Agent.refs(),
  Diagram.register([flowchart, Toy]),
  Testing.fixedText(),
  Text.layerFontsBuiltin
)

/** What the tests read of a `PROVISIONAL` event's value. */
const readShown = Schema.decodeUnknownOption(Schema.Struct({
  svg: Schema.String,
  problems: Schema.Array(Schema.Struct({ code: Schema.String }))
}))

/** What a run shows while its model writes a `draw` call's arguments, a piece at a time. */
const shownWhile = (pieces: ReadonlyArray<string>, params: unknown) =>
  Effect.gen(function*() {
    const agUi = yield* AgUi.handler()
    const events = yield* Stream.runCollect(agUi.run({
      threadId: "thread-1",
      runId: "run-1",
      messages: [{ id: "m-1", role: "user", content: "Draw it." }],
      tools: [],
      context: []
    }))
    return Array.getSomes(
      Array.map(
        events,
        (e) => (e.type === "CUSTOM" && e.name === AgUi.PROVISIONAL ? readShown(e.value) : Option.none())
      )
    )
  }).pipe(Effect.provide(Layer.merge(
    scripted([
      [
        { type: "tool-params-start", id: "call-1", name: "draw" },
        ...Array.map(pieces, (delta): Part => ({ type: "tool-params-delta", id: "call-1", delta })),
        { type: "tool-params-end", id: "call-1" },
        { type: "tool-call", id: "call-1", name: "draw", params },
        finish("tool-calls")
      ],
      DONE
    ]),
    services
  )))
/** The drawings of `shownWhile`. */
const drawnWhile = (pieces: ReadonlyArray<string>, params: unknown) =>
  Effect.map(shownWhile(pieces, params), (shown) => Array.map(shown, ({ svg }) => svg))
/** Which of some words each drawing shows. */
const words = (svgs: ReadonlyArray<string>, of: ReadonlyArray<string>) =>
  Array.map(svgs, (svg) => Array.filter(of, (word) => String.includes(svg, word)))

describe("AgUi streaming provisional drawings", () => {
  it.effect("detects line-form \\n split across consecutive TOOL_CALL_ARGS chunks", () =>
    Effect.gen(function*() {
      // Split right between `\` and `n` after `a "Alpha"` so neither chunk contains `\n` on its own.
      const svgs = yield* drawnWhile([
        "{\"diagram\":\"flowchart\\na \\\"Alpha\\\"\\",
        "nb \\\"Beta\\\"\\",
        "na -> b\"}"
      ], { diagram: "flowchart\na \"Alpha\"\nb \"Beta\"\na -> b" })
      // Piece 1 has `flowchart\n` whole, piece 2 completes a's line via the split `\n`, piece 3 b's and closes it.
      expect(words(svgs, ["Alpha", "Beta"])).toEqual([[], ["Alpha"], ["Alpha", "Beta"]])
    }))

  it.effect("draws Mermaid as far as its last whole line while it is written", () =>
    Effect.gen(function*() {
      const svgs = yield* drawnWhile([
        "{\"diagram\":\"flowchart TD\\n  A[Alpha] --> B",
        "[Beta]\\n  B --> C[Gam",
        "ma]\"}"
      ], { diagram: "flowchart TD\n  A[Alpha] --> B[Beta]\n  B --> C[Gamma]" })
      expect(words(svgs, ["Alpha", "Beta", "Gamma"])).toEqual([[], ["Alpha", "Beta"], ["Alpha", "Beta", "Gamma"]])
    }))

  it.effect("takes the diagram's own type, not that of a part written before it", () =>
    Effect.gen(function*() {
      const model = {
        nodes: [{ id: "draft", label: "Draft" }],
        notes: [{ type: "text", id: "n", text: "hi", on: "draft" }]
      }
      const svgs = yield* drawnWhile([
        "{\"diagram\":{\"model\":{\"nodes\":[{\"id\":\"draft\",\"label\":\"Draft\"}],",
        "\"notes\":[{\"type\":\"text\",\"id\":\"n\",\"text\":\"hi\",\"on\":\"draft\"}]},",
        "\"type\":\"toy\"}}"
      ], { diagram: { type: "toy", model } })
      expect(words(svgs, ["Draft"])).toEqual([["Draft"]])
    }))

  it.effect("says that a part is left out while the diagram is open, and never of one that has closed", () =>
    Effect.gen(function*() {
      const node = "{\"diagram\":{\"type\":\"toy\",\"model\":{\"nodes\":[{\"id\":\"draft\",\"label\":\"Draft\"}"
      const params = { diagram: { type: "toy", model: { nodes: [{ id: "draft", label: "Draft" }] } }, as: "svg" }
      /** What each drawing says of the reading: `omitted` for a part not there yet, `syntax` for no JSON. */
      const said = (...pieces: ReadonlyArray<string>) =>
        Effect.map(
          shownWhile(pieces, params),
          (shown) =>
            Array.map(shown, ({ problems }) =>
              Array.filter(
                Array.map(problems, (p) => p.code),
                (code) => code === "omitted" || code === "syntax"
              ))
        )
      // The node is whole while its list is open; that the diagram closed shows with the argument after it, or the end.
      expect(yield* said(node, "]}}", ",\"as\":\"svg\"", "}")).toEqual([["omitted"], []])
      expect(yield* said(node, "]}}", "}")).toEqual([["omitted"], []])
      // Closed in the piece that wrote its last part: one drawing, and an argument still open after it says nothing.
      expect(yield* said(`${node}]}}`, ",\"widths\":[320", "]}")).toEqual([[]])
      expect(yield* said(node, ", nope,")).toEqual([["omitted"], ["syntax"]])
    }))
})

describe("AgUi over a chat's earlier runs", () => {
  /** What a model is sent of a part: a text, a call's tool, a tool's result, or a file's data. */
  const sentOf = (part: Prompt.Part): unknown => {
    if (part.type === "text") return part.text
    if (part.type === "tool-call") return part.name
    if (part.type === "tool-result") return part.result
    return part.type === "file" ? [part.mediaType, part.data] : part.type
  }
  const call = (id: string, name: string) => ({ id, type: "function" as const, function: { name, arguments: "{}" } })

  it.effect("shows a model the picture an earlier run drew as a picture, after the results of its round", () =>
    Effect.gen(function*() {
      const heard: Array<Prompt.Prompt> = []
      const drawn = "{\"_tag\":\"Png\",\"png\":\"AQID\",\"ref\":\"r\"}"
      yield* Effect.gen(function*() {
        const agUi = yield* AgUi.handler()
        yield* Stream.runDrain(agUi.run({
          threadId: "thread-1",
          runId: "run-2",
          messages: [
            { id: "m-1", role: "user", content: "Draw it." },
            { id: "m-2", role: "assistant", toolCalls: [call("c-1", "draw"), call("c-2", "photo")] },
            { id: "m-3", role: "tool", toolCallId: "c-1", content: drawn },
            { id: "m-4", role: "tool", toolCallId: "c-2", content: "{\"png\":\"BAUG\"}" },
            { id: "m-5", role: "assistant", content: "Here it is." },
            { id: "m-6", role: "user", content: "Wider." }
          ],
          tools: [{ name: "photo", description: "A tool of the page's own." }],
          context: []
        }))
      }).pipe(Effect.provide(Layer.merge(scripted([DONE], heard), services)))
      const sent = Array.map(
        heard,
        ({ content }) =>
          Array.flatMap(content, (message): ReadonlyArray<readonly [string, unknown]> => {
            if (message.role === "system") return []
            const parts: ReadonlyArray<Prompt.Part> = message.content
            return Array.map(parts, (part) => [message.role, sentOf(part)] as const)
          })
      )
      // The page's own tool keeps its `png`: only a verb's is known to be a picture.
      expect(sent).toEqual([[
        ["user", "Draw it."],
        ["assistant", "draw"],
        ["assistant", "photo"],
        ["tool", { _tag: "Png", ref: "r" }],
        ["tool", { png: "BAUG" }],
        ["user", "The picture draw answered with:"],
        ["user", ["image/png", "AQID"]],
        ["assistant", "Here it is."],
        ["user", "Wider."]
      ]])
    }))
})
