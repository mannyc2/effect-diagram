/**
 * A tool as a hierarchical statechart (tldraw's StateNode, Zag's machines): states nested in states, one path of them
 * active, each input offered to the deepest active state first. A state answers with a transition: `Stay` (handled
 * when it gives a new context, else passed up to its parent), `Enter` (another state, by id, and down its `initial`
 * children: the one nearest the state answering, in its own subtree first, then in each ancestor's), or `Exit` (back
 * to its parent's initial child). Pure: the same chart, context and inputs walk the same
 * path, so a page can test a tool with no stage, and a board keeps its own phases as one (`pointer`).
 *
 * `tool(root, context)` makes the `Tool` a stage or a board runs beside its own input (`Stage.Options.tools`,
 * `Board.Options.tools`), the context's type closed over. Salvaged from `v2/p4-board`, its API kept (contract C4's
 * `Stage.Tool`).
 *
 * @since 1.0.0
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { past } from "./internal/board/space.ts"
import { isInput } from "./internal/stage/stageTypes.ts"
import type { Input, Running, Tool } from "./Stage.ts"

export type {
  /** A tool's chart once started, its context hidden: the active path, and the chart after one more input. */
  Running,
  /** A page's tool, the chart and its first context, the context's type closed over (`tool`). */
  Tool
} from "./Stage.ts"

/** What a tool hears: a stage's or a board's input (`Stage.Input`). */
export type BoardInput = Input

/** A state's answer to an input. */
export type ToolTransition<Ctx> =
  | { readonly _tag: "Stay"; readonly context?: Ctx | undefined }
  | { readonly _tag: "Enter"; readonly stateId: string; readonly context?: Ctx | undefined }
  | { readonly _tag: "Exit" }

/** A state of a tool, and the states inside it: `initial` names the child entered with it (the first, when unnamed). */
export interface ToolState<Ctx> {
  readonly id: string
  readonly initial?: string | undefined
  readonly children?: ReadonlyArray<ToolState<Ctx>> | undefined
  readonly on: (input: BoardInput, context: Ctx) => ToolTransition<Ctx>
}

/** A running tool: the path of active states, root first, and the context they share. */
export interface Active<Ctx> {
  readonly path: ReadonlyArray<string>
  readonly context: Ctx
}

/** A transition at any context, so its guards narrow each state's answer. */
interface TransitionOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: ToolTransition<this["A"]>
}

const { $is: isTransition } = /*#__PURE__*/ Data.taggedEnum<TransitionOf>()
const isEnter = /*#__PURE__*/ isTransition("Enter")
const isExit = /*#__PURE__*/ isTransition("Exit")

/** A state's answer that keeps it, with a new context when one is given (`Stay` with none passes the input up). */
export const stay = <Ctx = never>(context?: Ctx): ToolTransition<Ctx> =>
  context === undefined ? { _tag: "Stay" } : { _tag: "Stay", context }

/** A state's answer that moves to the state `stateId`, with a new context when one is given. */
export const enter = <Ctx = never>(stateId: string, context?: Ctx): ToolTransition<Ctx> =>
  context === undefined ? { _tag: "Enter", stateId } : { _tag: "Enter", stateId, context }

/** A state's answer that leaves it for its parent's initial child. */
export const exit: ToolTransition<never> = { _tag: "Exit" }

/** The path from `root` down to the state `id`, root first: none when the chart has no such state. */
const pathTo = <Ctx>(root: ToolState<Ctx>, id: string): Option.Option<ReadonlyArray<ToolState<Ctx>>> => {
  if (root.id === id) return Option.some([root])
  for (const child of root.children ?? []) {
    const found = pathTo(child, id)
    if (Option.isSome(found)) return Option.some([root, ...found.value])
  }
  return Option.none()
}

/**
 * The path to the state `id` nearest the active state at `depth`: in that state's own subtree, else in its parent's,
 * and so out to the root's, so each tool's own `idle` is the one its states enter (tldraw's transitions go to a
 * sibling). None when the chart has no such state.
 */
const nearest = <Ctx>(
  states: ReadonlyArray<ToolState<Ctx>>,
  depth: number,
  id: string
): Option.Option<ReadonlyArray<ToolState<Ctx>>> => {
  for (let d = depth; d >= 0; d--) {
    const from = states[d]
    const found = from === undefined ? Option.none() : pathTo(from, id)
    if (Option.isSome(found)) return Option.some([...states.slice(0, d), ...found.value])
  }
  return Option.none()
}

/** A path, extended down its last state's `initial` children to a leaf. */
const settle = <Ctx>(path: ReadonlyArray<ToolState<Ctx>>): ReadonlyArray<ToolState<Ctx>> => {
  const out = [...path]
  for (let last = out.at(-1); last?.children !== undefined && last.children.length > 0; last = out.at(-1)) {
    const children = last.children
    const named = last.initial
    const next = named === undefined
      ? children[0]
      : Option.getOrElse(Array.findFirst(children, (c) => c.id === named), () => children[0])
    if (next === undefined) break
    out.push(next)
  }
  return out
}

/** The states a path of ids names, root first: as far as the chart has them. */
const statesOf = <Ctx>(root: ToolState<Ctx>, path: ReadonlyArray<string>): ReadonlyArray<ToolState<Ctx>> => {
  const out: Array<ToolState<Ctx>> = []
  let level: ReadonlyArray<ToolState<Ctx>> = [root]
  for (const id of path) {
    const found = Array.findFirst(level, (s) => s.id === id)
    if (Option.isNone(found)) break
    out.push(found.value)
    level = found.value.children ?? []
  }
  return out
}

/** A tool at rest: the root and its initial children, down to a leaf. */
export const start = <Ctx>(root: ToolState<Ctx>, context: Ctx): Active<Ctx> => ({
  path: Array.map(settle([root]), (s) => s.id),
  context
})

/**
 * A tool after an input: the deepest active state answers first, and a `Stay` with no context passes the input to
 * its parent. An `Enter` to a state the chart lacks, like an input no state takes, leaves the tool as it was.
 */
export const step = <Ctx>(root: ToolState<Ctx>, active: Active<Ctx>, input: BoardInput): Active<Ctx> => {
  const states = statesOf(root, active.path)
  for (let depth = states.length - 1; depth >= 0; depth--) {
    const state = states[depth]
    if (state === undefined) continue
    const answer = state.on(input, active.context)
    if (isEnter(answer)) {
      const target = nearest(states, depth, answer.stateId)
      if (Option.isNone(target)) return active
      return { path: Array.map(settle(target.value), (s) => s.id), context: answer.context ?? active.context }
    }
    if (isExit(answer)) {
      return {
        path: Array.map(settle(depth === 0 ? [root] : states.slice(0, depth)), (s) => s.id),
        context: active.context
      }
    }
    if (answer.context !== undefined) return { path: active.path, context: answer.context }
  }
  return active
}

/** A tool after the inputs, in order. */
export const run = <Ctx>(root: ToolState<Ctx>, active: Active<Ctx>, inputs: Iterable<BoardInput>): Active<Ctx> =>
  Array.reduce(Array.fromIterable(inputs), active, (now, input) => step(root, now, input))

/** Whether the state `id` is on the tool's active path. */
export const isIn = <Ctx>(active: Active<Ctx>, id: string): boolean => Array.contains(active.path, id)

const running = <Ctx>(root: ToolState<Ctx>, active: Active<Ctx>): Running => ({
  id: root.id,
  path: active.path,
  step: (input) => running(root, step(root, active, input))
})

/** A tool for a stage or a board (`Stage.Options.tools`, `Board.Options.tools`): the chart, from `context`. */
export const tool = <Ctx>(root: ToolState<Ctx>, context: Ctx): Tool => ({
  id: root.id,
  start: () => running(root, start(root, context))
})

/** What the board's pointer chart keeps: the pointer pressed, and where it pressed, in the view's px. */
export interface PointerContext {
  readonly pointer: number | undefined
  readonly from?: Scene.Point | undefined
}

/** The chart let go: no pointer pressed. */
const RELEASED: PointerContext = { pointer: undefined }

const isDown = /*#__PURE__*/ isInput("Down")
const isMove = /*#__PURE__*/ isInput("Move")
const isKey = /*#__PURE__*/ isInput("Key")
const isPinch = /*#__PURE__*/ isInput("Pinch")
const isUp = /*#__PURE__*/ isInput("Up")
const isCancel = /*#__PURE__*/ isInput("Cancel")
/** A release or a cancel: the press's end. */
const isPressEnd = /*#__PURE__*/ Predicate.or(isUp, isCancel)

/** A press: `pointing`, its pointer and its point kept. */
const pressed = (input: Extract<BoardInput, { readonly pointer: number }>): ToolTransition<PointerContext> =>
  enter("pointing", { pointer: input.pointer, from: input.sample.at })

/** Whether a key lets go of what the pointer holds: Escape cancels it; Enter and Space drop it, as the board does. */
const letsGo = (input: BoardInput, ctx: PointerContext): boolean =>
  isKey(input) &&
  (input.key === "Escape" || (ctx.pointer !== undefined && (input.key === "Enter" || input.key === "Space")))

/**
 * The board's own pointer phases as a chart: `idle`, then `pointing` on a press (the press that ends a pinch too),
 * `dragging` once the press's pointer has left its point by the board's 3 px slop, `pinching` on a pinch, and back to
 * `idle` on the press's release or cancel, Escape, or (a pointer pressed) Enter or Space, which drop its drag. On a
 * press that holds a part, the board drags exactly when the chart is in `dragging` (`InteractionLaws.oneDragOneUndoLaw`
 * and `escapeNoHistoryLaw` check it); the chart reads no scene, so a press on nothing is no press of the board's, and
 * a drag the keys pick up is the keyboard's.
 */
export const pointer: ToolState<PointerContext> = {
  id: "pointer",
  initial: "idle",
  children: [
    {
      id: "idle",
      on: (input) => isDown(input) ? pressed(input) : isPinch(input) ? enter("pinching") : stay()
    },
    {
      id: "pointing",
      on: (input, ctx) =>
        isMove(input) && input.pointer === ctx.pointer && ctx.from !== undefined &&
          past(input.sample.at, ctx.from)
          ? enter("dragging")
          : stay()
    },
    { id: "dragging", on: () => stay() },
    {
      id: "pinching",
      on: (input) => isPinch(input) ? stay() : isDown(input) ? pressed(input) : enter("idle", RELEASED)
    }
  ],
  on: (input, ctx) =>
    (isPressEnd(input) && input.pointer === ctx.pointer) || letsGo(input, ctx)
      ? enter("idle", RELEASED)
      : stay()
}

/** The board's pointer chart at rest. */
export const pointerIdle: Active<PointerContext> = /*#__PURE__*/ start(pointer, RELEASED)
