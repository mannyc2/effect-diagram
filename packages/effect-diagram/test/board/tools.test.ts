/**
 * A page's tools on a board (`Board.Options.tools`, contract C4; spec 04 §3.3: `ToolState.tool(root, context)` is what
 * a stage or a board takes), run as the stage runs its own (`stage/stage.test.ts`, "Stage: tools"): each tool is started
 * once, with the board, and stepped with every input in the order the inputs come, before the board's own handling of
 * it, which goes on as it would without the tool. A tool that throws fails that input alone: the board leaves it
 * unhandled and goes on with the inputs after it. A board's `input` answers once the input is offered, so no caller
 * waits to see the defect: it is logged, at Error, with its cause (as the drag logs a page's render that throws).
 *
 * Worked by hand on the kanban guide's board, 640 px wide (`hand.ts`): the card pressed at its middle, (128, 104),
 * carried in 8 moves to Done's middle across at the card's height, (332, 104), and let go lands it in Done, one change,
 * at version 1, the card selected as it was pressed; Escape then clears the selection. A tool given the board hears Down, the 8 moves, Up and
 * Escape, once each, in that order, and is started once. Home with nothing selected selects the first part the keys
 * walk; a tool that throws on Home leaves Home unhandled, nothing selected, and one error logged carrying what the tool
 * threw, and the card carried into Done after it still lands, at version 1.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Stage from "effect-diagram/Stage"
import * as ToolState from "effect-diagram/ToolState"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"
import { type Hand, handOn, rejects, run } from "./hand.ts"

/** The inputs' guards, a pointer's events one variant a tag. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<ByTag<Stage.Input>>()
const isKey = /*#__PURE__*/ isInput("Key")
const isDown = /*#__PURE__*/ isInput("Down")

describe("Board: a page's tools", () => {
  /** A chart that writes down what it hears, so a test sees each input reach it, in order. */
  const listening = (heard: Array<string>): ToolState.ToolState<number> => ({
    id: "listener",
    on: (input, n) => {
      heard.push(isKey(input) ? input.key : input._tag)
      return ToolState.stay(n + 1)
    }
  })

  /**
   * The card carried into Done and let go, then Escape: the tool hears each input once, in order, and is started
   * once; the board handles them as it would without it (the drop lands, Escape clears the selection).
   */
  const besides = (made: (tools: ReadonlyArray<Stage.Tool>) => ReturnType<typeof handOn>) =>
    Effect.gen(function*() {
      const heard: Array<string> = []
      let starts = 0
      const tool = ToolState.tool(listening(heard), 0)
      const counted: Stage.Tool = { id: tool.id, start: () => (starts++, tool.start()) }
      const hand = yield* made([counted])
      expect(hand.carried).toEqual([{ x: 128, y: 104 }, { x: 332, y: 104 }])
      yield* hand.carry
      expect(yield* hand.standing).toEqual({ version: 1, column: "done", selection: ["cards/docs"] })
      yield* hand.key("Escape")
      expect([starts, heard]).toEqual([1, ["Down", ...Array.replicate("Move", 8), "Up", "Escape"]])
      expect(yield* hand.standing).toEqual({ version: 1, column: "done", selection: [] })
    })

  it.effect("each tool is started once and stepped with every input, in order, beside the board's own handling", () =>
    Effect.gen(function*() {
      const [, logged] = yield* run(besides((tools) => handOn({ tools })))
      expect(logged).toEqual([])
      // Mutant: the tools left unwired.
      yield* run(rejects(besides(() => handOn({ tools: [] }))))
    }))

  /** What a page's tool throws when it breaks: the very value the log must carry. */
  const broken = new Error("the tool broke")

  /** A tool that breaks on Home and lets every other input by. */
  const brittle = ToolState.tool<number>({
    id: "brittle",
    on: (input, n) => {
      if (isKey(input) && input.key === "Home") throw broken
      return ToolState.stay(n)
    }
  }, 0)

  /**
   * Home, on which the tool breaks, then the card carried into Done: Home is left unhandled (nothing selected, where
   * Home would select the first part the keys walk), and the drop after it lands.
   */
  const outlives = (hand: Hand) =>
    Effect.gen(function*() {
      yield* hand.key("Home")
      expect(yield* hand.standing).toEqual({ version: 0, column: "todo", selection: [] })
      yield* hand.carry
      expect(yield* hand.standing).toEqual({ version: 1, column: "done", selection: ["cards/docs"] })
    })

  it.effect("a tool that throws fails that input alone: the board leaves it unhandled, logs it, and goes on", () =>
    Effect.gen(function*() {
      const [, logged] = yield* run(Effect.flatMap(handOn({ tools: [brittle] }), outlives))
      expect(logged).toEqual([{ level: "Error", defects: [broken] }])
      // Home, with no tool to break on it, selects a part: what the check above says a throw leaves undone.
      const [walked] = yield* run(
        Effect.flatMap(handOn({ tools: [] }), (hand) => Effect.andThen(hand.key("Home"), hand.standing))
      )
      expect(walked.selection).not.toEqual([])
      // Mutant: a board deaf to presses after the throw.
      yield* run(
        rejects(Effect.flatMap(handOn({ tools: [brittle] }, (i) => (isDown(i) ? [] : [i])), outlives))
      )
    }))
})
