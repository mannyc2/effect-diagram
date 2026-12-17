/**
 * `AgUi` streaming provisional drawings: line-form `PROVISIONAL` events when an escaped `\n` is split across two
 * consecutive `TOOL_CALL_ARGS` deltas (`\` at the end of chunk 1, `n` at the start of chunk 2).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as LanguageModel from "effect/ai/LanguageModel"
import type * as AiResponse from "effect/ai/Response"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"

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

describe("AgUi streaming provisional drawings", () => {
  it.effect("detects line-form \\n split across consecutive TOOL_CALL_ARGS chunks", () =>
    Effect.gen(function*() {
      const lineForm = "flowchart\na \"Alpha\"\nb \"Beta\"\na -> b"
      // Split right between `\` and `n` after `a "Alpha"` so neither chunk contains `\n` on its own.
      const deltas = [
        "{\"diagram\":\"flowchart\\na \\\"Alpha\\\"\\",
        "nb \\\"Beta\\\"\\",
        "na -> b\"}"
      ]
      const rounds: ReadonlyArray<ReadonlyArray<Part>> = [
        [
          { type: "tool-params-start", id: "call-1", name: "draw" },
          ...Array.map(
            deltas,
            (delta): Part => ({ type: "tool-params-delta", id: "call-1", delta })
          ),
          { type: "tool-params-end", id: "call-1" },
          { type: "tool-call", id: "call-1", name: "draw", params: { diagram: lineForm } },
          finish("tool-calls")
        ],
        [
          { type: "text-start", id: "t-1" },
          { type: "text-delta", id: "t-1", delta: "Done." },
          { type: "text-end", id: "t-1" },
          finish("stop")
        ]
      ]
      const agUi = yield* AgUi.handler().pipe(
        Effect.provide(
          Layer.mergeAll(
            scripted(rounds),
            Agent.refs(),
            Diagram.register([Flowchart]),
            Testing.fixedText(),
            Text.layerFontsBuiltin
          )
        )
      )
      const events = yield* Stream.runCollect(agUi.run({
        threadId: "thread-1",
        runId: "run-1",
        messages: [{ id: "m-1", role: "user", content: "Draw a flowchart." }],
        tools: [],
        context: []
      }))
      const provisionals = Array.filter(events, (e) => e.type === "CUSTOM" && e.name === AgUi.PROVISIONAL)
      // Chunk 1 has `flowchart\n` (1st provisional), chunk 2 completes `a "Alpha"\n` via split `\n` (2nd provisional),
      // chunk 3 completes `b "Beta"\n` and closes the object (3rd provisional).
      expect(provisionals.length).toBe(3)
      const svgs = Array.map(provisionals, (e) =>
        e.type === "CUSTOM" && typeof e.value === "object" && e.value !== null && "svg" in e.value
          ? globalThis.String(e.value.svg)
          : "")
      expect(svgs[1]).toContain("Alpha")
      expect(svgs[1]).not.toContain("Beta")
      expect(svgs[2]).toContain("Beta")
    }))
})
