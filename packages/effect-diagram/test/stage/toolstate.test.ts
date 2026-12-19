/**
 * A tool as a hierarchical statechart (`ToolState`, spec 04 §3.3; tldraw's StateNode, Zag's machines): the deepest
 * active state answers first, a `Stay` with no context passes the input up, an `Enter` goes to the state named and
 * down its initial children, an `Exit` to the parent's initial child. Every path below is walked by hand from the chart
 * written beside it; each walk is also run on a planted mutant of `step`, which it must reject.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as Stage from "effect-diagram/Stage"
import * as ToolState from "effect-diagram/ToolState"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"

/** The inputs' guards, a pointer's events one variant a tag. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<ByTag<Stage.Input>>()
const isDown = /*#__PURE__*/ isInput("Down")
const isMove = /*#__PURE__*/ isInput("Move")
const isUp = /*#__PURE__*/ isInput("Up")
const isKey = /*#__PURE__*/ isInput("Key")

type Step = <Ctx>(
  root: ToolState.ToolState<Ctx>,
  active: ToolState.Active<Ctx>,
  input: Stage.Input
) => ToolState.Active<Ctx>

const down = (pointer: number): Stage.Input => ({ _tag: "Down", sample: Drag.sample({ x: 0, y: 0 }, 0, 0), pointer })
const move = (pointer: number): Stage.Input => ({ _tag: "Move", sample: Drag.sample({ x: 9, y: 0 }, 1, 16), pointer })
const up = (pointer: number): Stage.Input => ({ _tag: "Up", sample: Drag.sample({ x: 9, y: 0 }, 2, 32), pointer })
const key = (k: Extract<Stage.Input, { readonly _tag: "Key" }>["key"]): Stage.Input => ({ _tag: "Key", key: k })

/** What the chart below keeps: the pointer pressed, and how many presses it has seen. */
interface Ctx {
  readonly pointer: number | undefined
  readonly presses: number
}

/**
 * Two tools in one chart, each with its own `idle` (as tldraw's select and hand tools have):
 *
 * ```
 * tools (initial select)    Tab → hand; Escape → select
 *   select (initial idle)
 *     idle                  Down → pointing, the pointer kept, presses + 1
 *     pointing              its pointer's Move → dragging; its pointer's Up → exit
 *     dragging              Up → exit
 *   hand
 *     idle                  Down → panning
 *     panning               Up → idle; Escape → exit
 * ```
 */
const chart: ToolState.ToolState<Ctx> = {
  id: "tools",
  initial: "select",
  on: (input) =>
    isKey(input) && input.key === "Tab"
      ? ToolState.enter("hand")
      : isKey(input) && input.key === "Escape"
      ? ToolState.enter("select")
      : ToolState.stay(),
  children: [
    {
      id: "select",
      initial: "idle",
      on: () => ToolState.stay(),
      children: [
        {
          id: "idle",
          on: (input, ctx) =>
            isDown(input)
              ? ToolState.enter("pointing", { pointer: input.pointer, presses: ctx.presses + 1 })
              : ToolState.stay()
        },
        {
          id: "pointing",
          on: (input, ctx) =>
            isMove(input) && input.pointer === ctx.pointer
              ? ToolState.enter("dragging")
              : isUp(input) && input.pointer === ctx.pointer
              ? ToolState.exit
              : ToolState.stay()
        },
        { id: "dragging", on: (input) => (isUp(input) ? ToolState.exit : ToolState.stay()) }
      ]
    },
    {
      id: "hand",
      on: () => ToolState.stay(),
      children: [
        { id: "idle", on: (input) => (isDown(input) ? ToolState.enter("panning") : ToolState.stay()) },
        {
          id: "panning",
          on: (input) =>
            isUp(input)
              ? ToolState.enter("idle")
              : isKey(input) && input.key === "Escape"
              ? ToolState.exit
              : ToolState.stay()
        }
      ]
    }
  ]
}

const rest: Ctx = { pointer: undefined, presses: 0 }

/** Each path the chart takes over the inputs, joined by dots, and the context it ends with. */
const walk = (step: Step, inputs: ReadonlyArray<Stage.Input>) => {
  let active = ToolState.start(chart, rest)
  const paths = [Array.join(active.path, ".")]
  for (const input of inputs) {
    active = step(chart, active, input)
    paths.push(Array.join(active.path, "."))
  }
  return { paths, context: active.context }
}

/** Mutants of `step`, each a way a chart could be walked wrong. */
const mutants: Record<string, Step> = {
  /** A state that keeps without a context swallows the input: nothing passes up. */
  noBubbling: (root, active, input) => {
    const next = ToolState.step(root, active, input)
    return next === active ? next : ToolState.step({ ...root, on: () => ToolState.stay() }, active, input)
  },
  /** A new context given with a move is dropped. */
  forgetsContext: (root, active, input) => ({ ...ToolState.step(root, active, input), context: active.context }),
  /** Every move lands on the root's initial path. */
  fromTheRoot: (root, active, input) => {
    const next = ToolState.step(root, active, input)
    return next === active ? next : ToolState.start(root, next.context)
  }
}

const rejects = (inputs: ReadonlyArray<Stage.Input>, expected: ReturnType<typeof walk>, which: string) => {
  const mutant = mutants[which]
  if (mutant === undefined) throw new Error(`no mutant ${which}`)
  expect(walk(mutant, inputs)).not.toEqual(expected)
}

describe("ToolState", () => {
  it("starts at the root and down its initial children", () => {
    expect(ToolState.start(chart, rest).path).toEqual(["tools", "select", "idle"])
    expect(ToolState.isIn(ToolState.start(chart, rest), "select")).toBe(true)
    expect(ToolState.isIn(ToolState.start(chart, rest), "hand")).toBe(false)
  })

  it("enters a sibling with a new context, and leaves for the parent's initial child on an exit", () => {
    const inputs = [down(1), move(2), move(1), up(1)]
    const expected = {
      // Pointer 2's move is no state's: it passes up to the root and changes nothing.
      paths: [
        "tools.select.idle",
        "tools.select.pointing",
        "tools.select.pointing",
        "tools.select.dragging",
        "tools.select.idle"
      ],
      context: { pointer: 1, presses: 1 }
    }
    expect(walk(ToolState.step, inputs)).toEqual(expected)
    rejects(inputs, expected, "forgetsContext")
  })

  it("passes an input no deeper state takes up to the root", () => {
    // Tab: idle and select keep without a context, so the root takes it and enters hand, down to its first child.
    const inputs = [key("Tab"), key("Escape")]
    const expected = { paths: ["tools.select.idle", "tools.hand.idle", "tools.select.idle"], context: rest }
    expect(walk(ToolState.step, inputs)).toEqual(expected)
    rejects(inputs, expected, "noBubbling")
  })

  it("exits to the parent's initial child, not the root's", () => {
    // In hand.panning, Escape is panning's: it exits to hand's first child, never back to select.
    const inputs = [key("Tab"), down(1), key("Escape")]
    const expected = {
      paths: ["tools.select.idle", "tools.hand.idle", "tools.hand.panning", "tools.hand.idle"],
      context: rest
    }
    expect(walk(ToolState.step, inputs)).toEqual(expected)
    rejects(inputs, expected, "fromTheRoot")
  })

  it("enters the state of that id nearest the one answering, as tldraw's transitions go to a sibling", () => {
    // In hand.panning, Up enters `idle`: hand's own idle (panning's sibling), never select's, which a search from the
    // root meets first. p4-board searched from the root, so the hand tool fell back into the select tool.
    const inputs = [key("Tab"), down(1), up(1)]
    const expected = {
      paths: ["tools.select.idle", "tools.hand.idle", "tools.hand.panning", "tools.hand.idle"],
      context: rest
    }
    expect(walk(ToolState.step, inputs)).toEqual(expected)
    rejects(inputs, expected, "fromTheRoot")
  })

  it("leaves the tool as it was on an Enter to a state the chart lacks", () => {
    const lost: ToolState.ToolState<Ctx> = { ...chart, on: () => ToolState.enter("nowhere", { ...rest, presses: 9 }) }
    const before = ToolState.start(lost, rest)
    expect(ToolState.step(lost, before, key("Tab"))).toBe(before)
  })

  it("runs the board's pointer chart: idle, pointing, dragging, pinching, and back to idle", () => {
    const chartOf = ToolState.pointer
    const walked = Array.map(
      [
        [down(1), move(2), move(1), up(2), up(1)],
        [down(1), move(1), key("Escape")],
        [{ _tag: "Pinch", at: { x: 0, y: 0 }, scale: 2 } satisfies Stage.Input, move(1)]
      ],
      (inputs) => {
        let active = ToolState.pointerIdle
        const paths = [active.path.at(-1)]
        for (const input of inputs) {
          active = ToolState.step(chartOf, active, input)
          paths.push(active.path.at(-1))
        }
        return paths
      }
    )
    expect(walked).toEqual([
      // Pointer 2's move and release are no part of pointer 1's press.
      ["idle", "pointing", "pointing", "dragging", "dragging", "idle"],
      ["idle", "pointing", "dragging", "idle"],
      // A pinch ends at the first input that is no pinch.
      ["idle", "pinching", "idle"]
    ])
  })

  it("makes a tool that starts at rest on every start and steps without its context showing", () => {
    const t = ToolState.tool(chart, rest)
    const first = t.start()
    const pressed = first.step(down(1))
    expect([t.id, first.path, pressed.path, t.start().path]).toEqual([
      "tools",
      ["tools", "select", "idle"],
      ["tools", "select", "pointing"],
      ["tools", "select", "idle"]
    ])
  })
})
