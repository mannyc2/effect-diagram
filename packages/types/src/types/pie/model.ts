/**
 * Pie, part 1 of 4: the model Schema. Named slices with values, drawn as wedges whose angles are their shares; a
 * ring is a pie with a hole. Slices are parts keyed by their label, so renames, look rules, layout rules and the
 * morph from a bar chart address them alike.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Schema from "effect/Schema"

export const Slice = /*#__PURE__*/ (() =>
  M.struct({
    label: M.nonEmpty("The slice's name; no two slices share one"),
    value: M.numRange(0, undefined, "The slice's size, 0 or more; its angle is its share of the total")
  }, "Slice"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    slices: Part.collection(Slice, { role: "item", id: "label", label: "label", order: true, value: "value" }).annotate(
      M.said("The parts, clockwise from the top")
    ),
    showData: M.optBool("Write each slice's value with its share"),
    ring: M.px(0, 0.9, "The hole, as a share of the radius from 0 to 0.9"),
    labelAt: M.px(0, 1, "Where a slice's share is written, as a share of the radius from 0 to 1"),
    legend: M.optLit(
      ["left", "right", "top", "bottom", "center"],
      "Where the legend sits; the form decides when left out"
    )
  }, { identifier: "Pie", title: "Pie", description: "Named parts of a whole, each a slice by its share" }))()

export interface Pie extends M.Of<typeof _Model> {}
export type Slice = typeof Slice.Type
export const Model: Schema.Codec<Pie, unknown> = _Model
