/**
 * Kanban: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Kanban } from "effect-diagram/types/kanban"
 * const columns = [{ id: "todo", name: "Todo" }]
 * const drawn = yield* Diagram.draw(Kanban, { columns, cards: [{ name: "Write it", column: "todo" }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Ordered from "@effect-diagram/doc/Order"
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { describe, drawable } from "./draw.ts"
import { type Kanban as Board, Model } from "./model.ts"
import { placesIn } from "./places.ts"

export * from "./model.ts"
export type { Kanban as Model_ } from "./model.ts"
export { placesIn } from "./places.ts"

export const Kanban = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "Work by stage: columns such as Todo and Done, each with its cards, their tickets, owners and priorities.",
      avoid: "Work over dates (gantt), steps that branch (flowchart), what happened when (timeline).",
      example: {
        columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
        cards: [
          { id: "docs", name: "Write the docs", column: "todo", assigned: "knsv", priority: "High" },
          { name: "Parse the grammar", column: "done", ticket: "MC-2038" }
        ]
      }
    }
  }))()

/** Where `move` puts a card: its column, and its place among that column's other cards as the column shows them. */
export interface MoveTo {
  readonly column: string
  readonly index: number
}

const moveWith = (model: Board, card: number, to: MoveTo): Board => {
  const others = Array.filter(placesIn(model.cards, to.column), (i) => i !== card)
  // A column whose keys do not say what it shows, a card unkeyed or two keyed alike (two moves at once to one place),
  // is keyed first, in the order it shows, so there is a key between any two neighbours.
  const keyed = new Map<number, Ordered.OrderKey>()
  const keys = Array.map(others, (i) => model.cards[i]?.order)
  if (Array.some(keys, (k, n) => k === undefined || (n > 0 && (keys[n - 1] ?? "") >= k))) {
    Array.reduce(others, Option.none<Ordered.OrderKey>(), (before, i) => {
      const key = Ordered.keyBetween(before, Option.none())
      keyed.set(i, key)
      return Option.some(key)
    })
  }
  const keyOf = (i: number | undefined) =>
    i === undefined ? Option.none() : Option.fromNullishOr(keyed.get(i) ?? model.cards[i]?.order)
  const at = Number.clamp(to.index, { minimum: 0, maximum: others.length })
  const order = Ordered.keyBetween(keyOf(others[at - 1]), keyOf(others[at]))
  return {
    ...model,
    cards: Array.map(model.cards, (c, i) => {
      if (i === card) return { ...c, column: to.column, order }
      const key = keyed.get(i)
      return key === undefined ? c : { ...c, order: key }
    })
  }
}

/**
 * Moves the card at `card` (its index in `cards`) to `to.column` at `to.index` among that column's other cards as it
 * shows them, by giving it an `order` key between its new neighbours': the list keeps its order, so a move is one
 * field and two moves at once never move each other's card. A column with an unkeyed card, or two cards keyed alike (as
 * two moves at once to one place leave them), is keyed first, in the order it shows. A card outside the list changes
 * nothing.
 */
export const move: {
  (card: number, to: MoveTo): (model: Board) => Board
  (model: Board, card: number, to: MoveTo): Board
} = /*#__PURE__*/ dual(
  3,
  (model: Board, card: number, to: MoveTo): Board => model.cards[card] === undefined ? model : moveWith(model, card, to)
)
