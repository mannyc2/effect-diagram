/**
 * Timeline, the model Schema: periods in order, each with its events, grouped in sections.
 *
 * Collections are flat: `sections` (groups) and `periods` (items, in order). A period names its section; its events
 * are its own text, in order. A period with no `id` is keyed by its place (`#3`).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Section = /*#__PURE__*/ (() => M.section("Section", "A named run of periods"))()

export const Period = /*#__PURE__*/ (() =>
  M.struct({
    id: M.idOpt,
    /** When: a date, an age or a name (2004, Industry 1.0). */
    name: Schema.String,
    section: M.optRef("sections", true),
    /** What happened in the period, in order. */
    events: M.strs
  }, "Period"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    sections: M.opt(Part.collection(Section, { role: "group", label: "name", order: true })),
    periods: Part.collection(Period, { role: "item", label: "name", order: true })
  }, { identifier: "Timeline", title: "Timeline" }))()

export interface Timeline extends M.Of<typeof _Model> {}
export type Period = typeof Period.Type
export type Section = typeof Section.Type
export const Model: Schema.Codec<Timeline, unknown> = _Model
