/**
 * Kanban, the model Schema: columns in order, and cards in order, each in its column, with its ticket, who it is
 * assigned to and its priority.
 *
 * Collections are flat: `columns` (groups) and `cards` (items, in order). A card with no `id` is keyed by its place.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Column = /*#__PURE__*/ (() => M.section("Column", "A stage of the work, such as Todo or Done"))()

export const Card = /*#__PURE__*/ (() =>
  M.struct({
    id: M.idOpt,
    name: Schema.String,
    column: Part.ref("columns", { parent: true }),
    /** A ticket's name, such as MC-2037: a link where the board has a `ticketBaseUrl`. */
    ticket: M.str,
    assigned: M.str,
    /** How urgent: Very High, High, Medium, Low or Very Low. */
    priority: M.optLit(["Very High", "High", "Medium", "Low", "Very Low"])
  }, "Card"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** Where a ticket goes, with `#TICKET#` where its name belongs. */
    ticketBaseUrl: M.str,
    columns: Part.collection(Column, { role: "group", label: "name", order: true }),
    cards: Part.collection(Card, { role: "item", label: "name", order: true })
  }, { identifier: "Kanban", title: "Kanban board" }))()

export interface Kanban extends M.Of<typeof _Model> {}
export type Card = typeof Card.Type
export type Column = typeof Column.Type
export const Model: Schema.Codec<Kanban, unknown> = _Model
