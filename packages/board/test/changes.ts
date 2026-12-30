/**
 * What the tests of a board's changes share. A change of the small kanban is named by what it touches: a rename names the
 * column Todo, a move puts the card docs in a column, a retitle names the card docs, so the model says which changes stand.
 * And a page whose `accept` waits, so that a test can say what happens meanwhile.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()
export const isEdited = /*#__PURE__*/ eventIs("Edited")
export const isRestyled = /*#__PURE__*/ eventIs("Restyled")
export const isRefused = /*#__PURE__*/ eventIs("Refused")

/** Whether the board's pointer drags a part. */
export const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

/** The paths the named changes touch. */
export const RENAME = "/columns/todo/name"
export const MOVE = "/cards/docs/column"
export const RETITLE = "/cards/docs/name"

/** The column Todo renamed. */
export const rename = (name: string): Patch.Patch => [{ op: "replace", path: RENAME, value: name }]
/** The card docs moved into a column. */
export const move = (column: string): Patch.Patch => [{ op: "replace", path: MOVE, value: column }]
/** The card docs named. */
export const retitle = (name: string): Patch.Patch => [{ op: "replace", path: RETITLE, value: name }]
/** The look's accent, which a drawing reads. */
export const accent = (color: string): Patch.Patch => [{ op: "replace", path: "/light/accent", value: color }]
/** The look's name, which no drawing reads. */
export const relook = (name: string): Patch.Patch => [{ op: "replace", path: "/name", value: name }]

/** What the named changes left: the column Todo's name, and the card docs's column and name. */
export const named = (m: Kanban) => {
  const docs = Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === "docs"))
  const todo = Option.getOrUndefined(Array.findFirst(m.columns, (c) => c.id === "todo"))
  return { todo: todo?.name, column: docs?.column, title: docs?.name }
}
export const START = { todo: "Todo", column: "todo", title: "Write the docs" }

/** A patch's paths. */
export const paths = (patch: Patch.Patch) => Array.map(patch, (op) => op.path)

/** The edits told, in the order told: each its version and its author. */
export const edits = (events: ReadonlyArray<Board.Event>) =>
  Array.flatMap(events, (e) => (isEdited(e) ? [`${e.version} ${e.by}`] : []))

/** The kanban's board, playing no transitions unless `options` says so, and a hand on it. */
export const kanban = <R = never>(options: Board.Options<Kanban, R> = {}, model: Kanban = Kanban.guide.example) =>
  handOn(Kanban, model, options)

/** Run in a scope of its own, on the counted text measure. */
export const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(measured))

/** A change held in the page's `accept`: `entered` once it is asked, `release` lets it go; `asked` how often it was. */
export interface Gate {
  readonly entered: Deferred.Deferred<void>
  readonly release: Deferred.Deferred<void>
  asked: number
}
export const gate: Effect.Effect<Gate> = Effect.gen(function*() {
  return { entered: yield* Deferred.make<void>(), release: yield* Deferred.make<void>(), asked: 0 }
})

/** The page's `accept`: a change whose first path names a gate waits in it until let go; every other one passes. */
export const holding =
  (gates: Readonly<Record<string, Gate>>) => (change: Board.Change<Kanban>): Effect.Effect<Board.AcceptResult> =>
    Effect.gen(function*() {
      const held = gates[change.patch[0]?.path ?? ""]
      if (held === undefined) return Board.accepted
      held.asked += 1
      yield* Deferred.succeed(held.entered, undefined)
      yield* Deferred.await(held.release)
      return Board.accepted
    })

/** Whether `wait` ends, in any way, within so many turns of the scheduler: a bound with no clock. */
export const within = <A, E, R>(wait: Effect.Effect<A, E, R>, turns = 10_000): Effect.Effect<boolean, never, R> =>
  Effect.raceFirst(
    Effect.as(Effect.exit(wait), true),
    Effect.as(Effect.repeat(Effect.yieldNow, { times: turns }), false)
  )
