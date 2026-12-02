/**
 * Kanban, the model Schema: columns in order, and cards in order, each in its column, with its ticket, who it is
 * assigned to and its priority.
 *
 * Collections are flat: `columns` (groups) and `cards` (items, in order). A card with no `id` is keyed by its place.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const opt = Schema.optionalKey

export const Column = /*#__PURE__*/ (() =>
  Schema.Struct({ id: Part.Id, name: Schema.String }).annotate({
    identifier: "Column",
    description: "A stage of the work, such as Todo or Done"
  }))()

export const Card = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: opt(Part.Id),
    name: Schema.String,
    column: Part.ref("columns", { parent: true }),
    /** A ticket's name, such as MC-2037: a link where the board has a `ticketBaseUrl`. */
    ticket: opt(Schema.String),
    assigned: opt(Schema.String),
    /** How urgent: Very High, High, Medium, Low or Very Low. */
    priority: opt(Schema.String)
  }).annotate({ identifier: "Card" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** Where a ticket goes, with `#TICKET#` where its name belongs. */
    ticketBaseUrl: opt(Schema.String),
    columns: Part.collection(Column, { role: "group", label: "name", order: true }),
    cards: Part.collection(Card, { role: "item", label: "name", order: true })
  }).annotate({ identifier: "Kanban", title: "Kanban board" }))()

export type Kanban = typeof Model.Type
export type Card = typeof Card.Type
export type Column = typeof Column.Type
