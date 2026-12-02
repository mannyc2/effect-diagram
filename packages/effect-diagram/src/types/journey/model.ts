/**
 * Journey, the model Schema: tasks in order, each scored for how it felt and done by its actors, grouped in sections.
 *
 * Collections are flat: `sections` (groups) and `tasks` (items, in order). A task names its section; its actors are
 * names, so the same name in two tasks is one actor. A task with no `id` is keyed by its place (`#3`).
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
    description: "A named run of tasks, such as a stage of the journey"
  }))()

export const Task = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: opt(Part.Id),
    name: Schema.String,
    section: opt(Part.ref("sections", { parent: true })),
    /** How it felt, from 1 (worst) to 5 (best). */
    score: Schema.Finite,
    /** Who takes part, by name. */
    actors: opt(Schema.Array(Schema.String))
  }).annotate({ identifier: "Task" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    sections: opt(Part.collection(Section, { role: "group", label: "name" })),
    tasks: Part.collection(Task, { role: "item", label: "name", order: true })
  }).annotate({ identifier: "Journey", title: "User journey" }))()

export type Journey = typeof Model.Type
export type Task = typeof Task.Type
export type Section = typeof Section.Type
