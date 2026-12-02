/**
 * Timeline, the model Schema: periods in order, each with its events, grouped in sections.
 *
 * Collections are flat: `sections` (groups) and `periods` (items, in order). A period names its section; its events
 * are its own text, in order. A period with no `id` is keyed by its place (`#3`).
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const opt = Schema.optionalKey

export const Section = /*#__PURE__*/ (() =>
  Schema.Struct({ id: Part.Id, name: Schema.String }).annotate({
    identifier: "Section",
    description: "A named run of periods"
  }))()

export const Period = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: opt(Part.Id),
    /** When: a date, an age or a name (2004, Industry 1.0). */
    name: Schema.String,
    section: opt(Part.ref("sections", { parent: true })),
    /** What happened in the period, in order. */
    events: opt(Schema.Array(Schema.String))
  }).annotate({ identifier: "Period" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    sections: opt(Part.collection(Section, { role: "group", label: "name" })),
    periods: Part.collection(Period, { role: "item", label: "name", order: true })
  }).annotate({ identifier: "Timeline", title: "Timeline" }))()

export type Timeline = typeof Model.Type
export type Period = typeof Period.Type
export type Section = typeof Section.Type
