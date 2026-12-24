/**
 * `AgUi` streaming provisional drawings: a diagram drawn as far as a call's arguments write it, in the line form (an
 * escaped `\n` split across two deltas), in Mermaid and as a model in JSON.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Toy } from "./toy.ts"

type Part = AiResponse.StreamPartEncoded

const finish = (reason: "stop" | "tool-calls"): Part => ({
  type: "finish",
  reason,
  usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
})

const scripted = (rounds: ReadonlyArray<ReadonlyArray<Part>>) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    Effect.sync(() => {
      let round = 0
      return LanguageModel.make({
        generateText: () => Effect.succeed([]),
        streamText: () => Stream.fromIterable(rounds[round++] ?? [])
      })
    }).pipe(Effect.flatten)
  )

/** The drawings a run shows while its model writes a `draw` call's arguments, a piece at a time. */
const drawnWhile = (pieces: ReadonlyArray<string>, params: unknown) =>
  Effect.gen(function*() {
    const agUi = yield* AgUi.handler()
    const events = yield* Stream.runCollect(agUi.run({
      threadId: "thread-1",
      runId: "run-1",
      messages: [{ id: "m-1", role: "user", content: "Draw it." }],
      tools: [],
      context: []
    }))
    return Array.flatMap(events, (e) =>
      e.type === "CUSTOM" && e.name === AgUi.PROVISIONAL && Predicate.hasProperty(e.value, "svg")
        ? [globalThis.String(e.value.svg)]
        : [])
  }).pipe(Effect.provide(Layer.mergeAll(
    scripted([
      [
        { type: "tool-params-start", id: "call-1", name: "draw" },
        ...Array.map(pieces, (delta): Part => ({ type: "tool-params-delta", id: "call-1", delta })),
        { type: "tool-params-end", id: "call-1" },
        { type: "tool-call", id: "call-1", name: "draw", params },
        finish("tool-calls")
      ],
      [
        { type: "text-start", id: "t-1" },
        { type: "text-delta", id: "t-1", delta: "Done." },
        { type: "text-end", id: "t-1" },
        finish("stop")
      ]
    ]),
    Agent.refs(),
    Diagram.register([flowchart, Toy]),
    Testing.fixedText(),
    Text.layerFontsBuiltin
  )))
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
})
