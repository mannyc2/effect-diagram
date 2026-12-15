/**
 * A page's tools on a board (`Board.Options.tools`, contract C4; spec 04 §3.3: `ToolState.tool(root, context)` is what
 * a stage or a board takes), run as the stage runs its own (`stage/stage.test.ts`, "Stage: tools"): each tool is started
 * once, with the board, and stepped with every input in the order the inputs come, before the board's own handling of
 * it, which goes on as it would without the tool. A tool that throws fails that input alone: the board leaves it
 * unhandled and goes on with the inputs after it. A board's `input` answers once the input is offered, so no caller
 * waits to see the defect: it is logged, at Error, with its cause (as the drag logs a page's render that throws).
 *
 * Worked by hand on the kanban guide's board, 640 px wide (Todo holds Write the docs, the card docs at (32, 76),
 * 192 by 56; Done is 200 px wide from x 232): the card pressed at its middle, (128, 104), carried in 8 moves to Done's
 * middle across at the card's height, (332, 104), and let go lands it in Done, one change, at version 1, the card
 * selected as it was pressed; Escape then clears the selection. A tool given the board hears Down, the 8 moves, Up and
 * Escape, once each, in that order, and is started once. Home with nothing selected selects the first part the keys
 * walk; a tool that throws on Home leaves Home unhandled, nothing selected, and one error logged carrying what the tool
 * threw, and the card carried into Done after it still lands, at version 1.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import type * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import * as ToolState from "effect-diagram/ToolState"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"

const kanban = Kanban.guide.example as KanbanModel

/** The defects a cause carries. */
const defectsOf = (cause: Cause.Cause<unknown>): ReadonlyArray<unknown> =>
  Array.flatMap(cause.reasons, (r) => (Cause.isDieReason(r) ? [r.defect] : []))

/** An entry logged: its level and the defects its cause carries. */
interface Logged {
  readonly level: string
  readonly defects: ReadonlyArray<unknown>
}

/** A run on the kanban board's text, and every entry logged in it: the board's own fibers log under this logger too. */
const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  Effect.gen(function*() {
    const logged: Array<Logged> = []
    const keep = Logger.layer([
      Logger.make((o) => void logged.push({ level: o.logLevel, defects: defectsOf(o.cause) }))
    ])
    const out = yield* f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(Testing.TestTextMetrics.layer(), keep)))
    return [out, logged] as const
  })

const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/**
 * The kanban board, 640 px wide, given `tools`, and a hand on it: each input sent through `rewrite` (a test's mutant;
 * as given, unchanged), then the board settled. `carry` presses the card docs at its middle, moves in 8 steps to Done's
 * middle across at the card's height and lets go; `key` presses a key; `standing` is what the board shows: its version,
 * the card's column and the selection.
 */
const handOn = (tools: ReadonlyArray<Stage.Tool>, rewrite = (i: Board.Input): ReadonlyArray<Board.Input> => [i]) =>
  Effect.gen(function*() {
    const { board, settle } = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, tools })
    let seq = 0
    const send = (input: Board.Input) =>
      Effect.andThen(Effect.forEach(rewrite(input), board.input, { concurrency: 1, discard: true }), settle)
    const pointer = (tag: "Down" | "Move" | "Up", at: Scene.Point) =>
      Effect.gen(function*() {
        const s = yield* SubscriptionRef.get(board.state)
        const sample = Drag.sample(Board.toScreen(s, at), ++seq, yield* Clock.currentTimeMillis)
        yield* send({ _tag: tag, sample, pointer: 1 })
      })
    const { scene } = yield* SubscriptionRef.get(board.state)
    const from = middle(Scene.bounds(Scene.ofPart(scene, "cards/docs")))
    const to = { x: middle(Scene.bounds(Scene.ofPart(scene, "columns/done"))).x, y: from.y }
    const carry = Effect.gen(function*() {
      yield* pointer("Down", from)
      for (let i = 1; i <= 8; i++) {
        yield* pointer("Move", { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 })
      }
      yield* pointer("Up", to)
    })
    const standing = Effect.map(SubscriptionRef.get(board.state), (s) => ({
      version: s.version,
      column: Option.getOrUndefined(Array.findFirst(s.model.cards, (c) => c.id === "docs"))?.column,
      selection: s.selection
    }))
    return {
      carried: [from, to] as const,
      carry,
      key: (key: "Escape" | "Home") => send({ _tag: "Key", key }),
      standing
    }
  })

/** A check run on a mutant: it must fail. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

describe("Board: a page's tools", () => {
  /** A chart that writes down what it hears, so a test sees each input reach it, in order. */
  const listening = (heard: Array<string>): ToolState.ToolState<number> => ({
    id: "listener",
    on: (input, n) => {
      heard.push(input._tag === "Key" ? input.key : input._tag)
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
      const [, logged] = yield* run(besides((tools) => handOn(tools)))
      expect(logged).toEqual([])
      // Mutant: the tools left unwired.
      yield* run(rejects(besides(() => handOn([]))))
    }))

  /** What a page's tool throws when it breaks: the very value the log must carry. */
  const broken = new Error("the tool broke")

  /** A tool that breaks on Home and lets every other input by. */
  const brittle = ToolState.tool<number>({
    id: "brittle",
    on: (input, n) => {
      if (input._tag === "Key" && input.key === "Home") throw broken
      return ToolState.stay(n)
    }
  }, 0)

  /**
   * Home, on which the tool breaks, then the card carried into Done: Home is left unhandled (nothing selected, where
   * Home would select the first part the keys walk), and the drop after it lands.
   */
  const outlives = (hand: Effect.Success<ReturnType<typeof handOn>>) =>
    Effect.gen(function*() {
      yield* hand.key("Home")
      expect(yield* hand.standing).toEqual({ version: 0, column: "todo", selection: [] })
      yield* hand.carry
      expect(yield* hand.standing).toEqual({ version: 1, column: "done", selection: ["cards/docs"] })
    })

  it.effect("a tool that throws fails that input alone: the board leaves it unhandled, logs it, and goes on", () =>
    Effect.gen(function*() {
      const [, logged] = yield* run(Effect.flatMap(handOn([brittle]), outlives))
      expect(logged).toEqual([{ level: "Error", defects: [broken] }])
      // Home, with no tool to break on it, selects a part: what the check above says a throw leaves undone.
      const [walked] = yield* run(Effect.flatMap(handOn([]), (hand) => Effect.andThen(hand.key("Home"), hand.standing)))
      expect(walked.selection).not.toEqual([])
      // Mutant: a board deaf to presses after the throw.
      yield* run(rejects(Effect.flatMap(handOn([brittle], (i) => (i._tag === "Down" ? [] : [i])), outlives)))
    }))
})
