/**
 * Pie, part 1 of 4: the model Schema. Named slices with values, drawn as wedges whose angles are their shares; a
 * ring is a pie with a hole. Slices are parts keyed by their label, so renames, look rules, layout rules and the
 * morph from a bar chart address them alike.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import { range } from "../../internal/chartModel.ts"
import * as Part from "../../Part.ts"

export const Slice = /*#__PURE__*/ (() =>
  Schema.Struct({
    label: Schema.String.annotate({ description: "The slice's name; no two slices share one" }),
    value: Schema.Finite.check(range(0)).annotate({
      description: "The slice's size, 0 or more; its angle is its share of the total"
    })
  }).annotate({ identifier: "Slice" }))()

const share = (max: number, description: string) =>
  Schema.optionalKey(Schema.Finite.check(range(0, max)).annotate({ description }))

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    slices: Part.collection(Slice, { role: "item", id: "label", label: "label", value: "value" }).annotate({
      description: "The parts, clockwise from the top"
    }),
    showData: Schema.optionalKey(Schema.Boolean.annotate({ description: "Write each slice's value with its share" })),
    ring: share(0.9, "The hole, as a share of the radius from 0 to 0.9"),
    labelAt: share(1, "Where a slice's share is written, as a share of the radius from 0 to 1"),
    legend: Schema.optionalKey(
      Schema.Literals(["left", "right", "top", "bottom", "center"]).annotate({
        description: "Where the legend sits; the form decides when left out"
      })
    )
  }).annotate({ identifier: "Pie", title: "Pie", description: "Named parts of a whole, each a slice by its share" }))()

export type Pie = typeof Model.Type
export type Slice = typeof Slice.Type
