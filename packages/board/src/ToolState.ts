/**
 * A tool as a hierarchical statechart (tldraw's StateNode, Zag's machines): states nested in states, one path of them
 * active, each input offered to the deepest active state first. A state answers with a transition: `Stay` (handled
 * when it gives a new context, else passed up to its parent), `Enter` (another state, by id, and down its `initial`
 * children), or `Exit` (back to its parent's initial child). Pure: the same chart, context and inputs walk the same
 * path, so a page can test a tool with no board, and a board keeps its own phases as one (`pointer`).
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Input } from "./internal/board/boardTypes.ts"

/** What a tool hears: a board's input (`Board.Input`). */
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
    switch (answer._tag) {
      case "Stay":
        if (answer.context === undefined) continue
        return { path: active.path, context: answer.context }
      case "Enter": {
        const target = pathTo(root, answer.stateId)
        if (Option.isNone(target)) return active
        return { path: Array.map(settle(target.value), (s) => s.id), context: answer.context ?? active.context }
      }
      case "Exit":
        return {
          path: Array.map(settle(depth === 0 ? [root] : states.slice(0, depth)), (s) => s.id),
          context: active.context
        }
    }
  }
  return active
}

/** A tool after the inputs, in order. */
export const run = <Ctx>(root: ToolState<Ctx>, active: Active<Ctx>, inputs: Iterable<BoardInput>): Active<Ctx> =>
  Array.reduce(Array.fromIterable(inputs), active, (now, input) => step(root, now, input))

/** Whether the state `id` is on the tool's active path. */
export const isIn = <Ctx>(active: Active<Ctx>, id: string): boolean => active.path.includes(id)

/** A tool running: its active path, and the tool after one more input. Its context stays inside. */
export interface Running {
  readonly id: string
  readonly path: ReadonlyArray<string>
  readonly step: (input: BoardInput) => Running
}

/** A chart and its first context, the context's type closed over: what a board or a stage runs beside its own. */
export interface Tool {
  readonly id: string
  readonly start: () => Running
}

const running = <Ctx>(root: ToolState<Ctx>, active: Active<Ctx>): Running => ({
  id: root.id,
  path: active.path,
  step: (input) => running(root, step(root, active, input))
})

/** A tool for a board or a stage (`Board.Options.tools`, `Stage.make`): the chart, from `context`. */
export const tool = <Ctx>(root: ToolState<Ctx>, context: Ctx): Tool => ({
  id: root.id,
  start: () => running(root, start(root, context))
})

/** What the board's pointer chart keeps: the pointer pressed. */
export interface PointerContext {
  readonly pointer: number | undefined
}

const pointerOf = (input: BoardInput): number | undefined =>
  input._tag === "Down" || input._tag === "Move" || input._tag === "Up" || input._tag === "Cancel"
    ? input.pointer
    : undefined

/**
 * The board's own pointer phases as a chart: `idle`, then `pointing` on a press, `dragging` on the press's moves,
 * `pinching` on a pinch, and back to `idle` on the release, a cancel or Escape. A board's interaction is in step
 * with it (`InteractionLaws.oneDragOneUndo`).
 */
export const pointer: ToolState<PointerContext> = {
  id: "pointer",
  initial: "idle",
  children: [
    {
      id: "idle",
      on: (input) =>
        input._tag === "Down"
          ? enter("pointing", { pointer: input.pointer })
          : input._tag === "Pinch"
          ? enter("pinching")
          : stay()
    },
    {
      id: "pointing",
      on: (input, ctx) => input._tag === "Move" && pointerOf(input) === ctx.pointer ? enter("dragging") : stay()
    },
    { id: "dragging", on: () => stay() },
    { id: "pinching", on: (input) => (input._tag === "Pinch" ? stay() : enter("idle", { pointer: undefined })) }
  ],
  on: (input, ctx) =>
    (input._tag === "Up" || input._tag === "Cancel") && pointerOf(input) === ctx.pointer
      ? enter("idle", { pointer: undefined })
      : input._tag === "Key" && input.key === "Escape"
      ? enter("idle", { pointer: undefined })
      : stay()
}

/** The board's pointer chart at rest. */
export const pointerIdle: Active<PointerContext> = /*#__PURE__*/ start(pointer, { pointer: undefined })
