/**
 * Two boards of one kanban, edited apart, for the event log's tests; worked by hand. Three columns; a, b and e in Todo
 * (keys V, k, t, so in that order), c in Doing, d in Done; the page lets Doing hold two cards at most. Before either
 * syncs, board a moves a into Doing after c (its key between V and the end: l) and then e to the top of Todo (between the
 * start and b's k: N); board b moves b into Doing after c (l) and renames c. Each page accepts each of its own edits.
 * Under the TestClock every time is 0 ms, so a's edits are at counts 1 and 2 on replica a, b's at 1 and 2 on b, and time
 * order is a1, b1, a2, b2: b's move comes after a's, would put three cards in Doing, and is refused on replay. Both boards
 * end at `expected`: a and c (renamed) in Doing, e and b in Todo, d in Done.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Ordered from "@effect-diagram/doc/Order"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { type Kanban, move } from "./kanban.ts"

const key = (s: string): Ordered.OrderKey => Ordered.OrderKey.make(s)

export const initial: Kanban = {
  columns: [{ id: "todo", name: "Todo" }, { id: "doing", name: "Doing" }, { id: "done", name: "Done" }],
  cards: [
    { id: "a", name: "Draft the spec", column: "todo", order: key("V") },
    { id: "b", name: "Review the spec", column: "todo", order: key("k") },
    { id: "e", name: "Plan the release", column: "todo", order: key("t") },
    { id: "c", name: "Write the code", column: "doing", order: key("V") },
    { id: "d", name: "Ship v1", column: "done", order: key("V") }
  ]
}

/** Where both boards end, worked by hand from the edits in time order. */
export const expected: Kanban = {
  ...initial,
  cards: [
    { id: "a", name: "Draft the spec", column: "doing", order: key("l") },
    { id: "b", name: "Review the spec", column: "todo", order: key("k") },
    { id: "e", name: "Plan the release", column: "todo", order: key("N") },
    { id: "c", name: "Write the code, again", column: "doing", order: key("V") },
    { id: "d", name: "Ship v1", column: "done", order: key("V") }
  ]
}

const moved = (id: string, to: { readonly column: string; readonly index: number }) => (model: Kanban): Kanban =>
  move(model, Option.getOrElse(Array.findFirstIndex(model.cards, (c) => c.id === id), () => -1), to)

/** Board a's edits, in order: a into Doing after c, then e to the top of Todo. */
export const editsOfA = [moved("a", { column: "doing", index: 1 }), moved("e", { column: "todo", index: 0 })] as const

/** Board b's edits, in order: b into Doing after c, then c renamed. */
export const editsOfB = [
  moved("b", { column: "doing", index: 1 }),
  (model: Kanban): Kanban => ({
    ...model,
    cards: Array.map(model.cards, (c) => (c.id === "c" ? { ...c, name: "Write the code, again" } : c))
  })
] as const

/** The page's rule: Doing holds two cards at most. */
export const accept = (change: Board.Change<Kanban>): Board.AcceptResult =>
  change.target === "model"
    ? Board.acceptWhen(
      Array.filter(change.next.cards, (c) => c.column === "doing").length <= 2,
      "Doing holds two cards at most"
    )
    : Board.accepted
