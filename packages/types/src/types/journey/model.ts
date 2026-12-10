/**
 * Journey, the model Schema: tasks in order, each scored for how it felt and done by its actors, grouped in sections.
 *
 * Collections are flat: `sections` (groups) and `tasks` (items, in order). A task names its section; its actors are
 * names, so the same name in two tasks is one actor. A task with no `id` is keyed by its place (`#3`).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Section =
  /*#__PURE__*/ (() => M.section("Section", "A named run of tasks, such as a stage of the journey"))()

export const Task = /*#__PURE__*/ (() =>
  M.struct({
    id: M.idOpt,
    name: Schema.String,
    section: M.optRef("sections", true),
    /** How it felt, from 1 (worst) to 5 (best). */
    score: Schema.Finite,
    /** Who takes part, by name. */
    actors: M.strs
  }, "Task"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    sections: M.opt(Part.collection(Section, { role: "group", label: "name", order: true })),
    tasks: Part.collection(Task, { role: "item", label: "name", order: true })
  }, { identifier: "Journey", title: "User journey" }))()

export interface Journey extends M.Of<typeof _Model> {}
export type Task = typeof Task.Type
export type Section = typeof Section.Type
export const Model: Schema.Codec<Journey, unknown> = _Model
