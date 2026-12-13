/**
 * Kanban, where cards sit: a column's cards in their order, keyed cards first by their `order` key (compared as plain
 * strings, as `Order.OrderKey`s are), then the rest in the list's order. Plain and Schema-free, so the drawing reads it.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import type { Card } from "./model.ts"

/** A card's place in its column: keyed before unkeyed, keys as strings, then the list's order. */
const byPlace: Order.Order<readonly [Card, number]> = /*#__PURE__*/ Order.combineAll([
  /*#__PURE__*/ Order.mapInput(Order.Boolean, ([c]: readonly [Card, number]) => c.order === undefined),
  /*#__PURE__*/ Order.mapInput(Order.String, ([c]: readonly [Card, number]) => c.order ?? ""),
  /*#__PURE__*/ Order.mapInput(Order.Number, ([, i]: readonly [Card, number]) => i)
])

/** The indices into `cards` of the cards in `column`, in the order the column shows them. */
export const placesIn = (cards: ReadonlyArray<Card>, column: string): ReadonlyArray<number> =>
  Array.map(
    Array.sort(Array.filter(Array.map(cards, (c, i) => [c, i] as const), ([c]) => c.column === column), byPlace),
    ([, i]) => i
  )
