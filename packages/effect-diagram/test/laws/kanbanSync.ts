/**
 * The event log law's scenario on kanban (`EcosystemLaws.eventLogHlcConvergenceLaw`), worked by hand. Three columns;
 * a, b and e in Todo (keys V, k, t, so in that order), c in Doing, d in Done; the page lets Doing hold two cards at
 * most. Before either syncs, board a moves a into Doing after c (its key between V and the end: l) and then e to the
 * top of Todo (between the start and b's k: N), a fractional reorder that writes e's key alone; board b moves b into
 * Doing after c (l) and renames c. Each board's page accepts each of its own edits. Under the TestClock every time is
 * 0 ms, so a's edits are at counts 1 and 2 on replica a, b's at 1 and 2 on b, and time order is a1, b1, a2, b2: b's
 * move comes after a's, would put three cards in Doing, and is refused on replay. Both boards end at `expected`: a
 * and c (renamed) in Doing, e and b in Todo, d in Done. Board a holds d, which no edit touches, while it pulls b's
 * rename.
 */
import * as Ordered from "@effect-diagram/doc/Order"
import * as Board from "effect-diagram/Board"
import type * as EcosystemLaws from "effect-diagram/testing/Ecosystem"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const key = (s: string): Ordered.OrderKey => Ordered.OrderKey.make(s)

export const initial: Kanban.Model_ = {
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
export const expected: Kanban.Model_ = {
  ...initial,
  cards: [
    { id: "a", name: "Draft the spec", column: "doing", order: key("l") },
    { id: "b", name: "Review the spec", column: "todo", order: key("k") },
    { id: "e", name: "Plan the release", column: "todo", order: key("N") },
    { id: "c", name: "Write the code, again", column: "doing", order: key("V") },
    { id: "d", name: "Ship v1", column: "done", order: key("V") }
  ]
}

const indexOf = (model: Kanban.Model_, id: string): number =>
  Option.getOrElse(Array.findFirstIndex(model.cards, (c) => c.id === id), () => -1)

const moved = (id: string, to: Kanban.MoveTo) => (model: Kanban.Model_): Kanban.Model_ =>
  Kanban.move(model, indexOf(model, id), to)

const renamed = (id: string, name: string) => (model: Kanban.Model_): Kanban.Model_ => ({
  ...model,
  cards: Array.map(model.cards, (c) => (c.id === id ? { ...c, name } : c))
})

/** The page's rule: Doing holds two cards at most. */
export const accept = (change: Board.Change<Kanban.Model_>): Board.AcceptResult =>
  change.target === "model"
    ? Board.acceptWhen(
      Array.filter(change.next.cards, (c) => c.column === "doing").length <= 2,
      "Doing holds two cards at most"
    )
    : Board.accepted

export const scenario: EcosystemLaws.Convergence<Kanban.Model_> = {
  model: initial,
  edits: [
    [moved("a", { column: "doing", index: 1 }), moved("e", { column: "todo", index: 0 })],
    [moved("b", { column: "doing", index: 1 }), renamed("c", "Write the code, again")]
  ],
  accept,
  held: "cards/d"
}
