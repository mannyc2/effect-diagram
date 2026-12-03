/**
 * XY chart, part 1 of 4: the model Schema. Rows are the categories, keyed by their label, each holding one value per
 * series; series are drawn as bars or lines. Rows are parts, so a bar and a pie slice of the same row share a key
 * (the morph pairs them), a repeated category is caught by the catalog, and layout and look rules address rows and
 * series by key. A CSV table maps onto it directly: the first column names the rows, every other is a series.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import { range } from "../../internal/chartModel.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })

/** An axis: its title and, for the value axis or a numeric axis across, its range. */
export const Axis = /*#__PURE__*/ (() =>
  Schema.Struct({
    title: Schema.optionalKey(Schema.String.annotate(said("What the axis measures, written beside it"))),
    min: Schema.optionalKey(Schema.Finite.annotate(said("The number at the start of the axis"))),
    max: Schema.optionalKey(Schema.Finite.annotate(said("The number at the end of the axis")))
  }).annotate({ identifier: "Axis" }))()

export const Series = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Schema.optionalKey(Part.Id.annotate(said("A name for rules to pick the series by; its place when left out"))),
    kind: Schema.Literals(["bar", "line"]).annotate(said("Bars side by side, or a line through the points")),
    title: Schema.optionalKey(
      Schema.String.annotate(said("The series' name in the legend; a series without one is not in it"))
    )
  }).annotate({ identifier: "Series" }))()

export const Row = /*#__PURE__*/ (() =>
  Schema.Struct({
    label: Schema.String.annotate(said("The category: its name on the axis; no two rows share one")),
    values: Schema.Array(Schema.NullOr(Schema.Finite)).annotate(
      said("One value per series, in the series' order; null for a gap")
    ),
    notes: Schema.optionalKey(
      Schema.Array(Schema.String).annotate(said("Words written by a line's point, one per series, empty for none"))
    )
  }).annotate({ identifier: "Row" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    orientation: Schema.optionalKey(
      Schema.Literals(["vertical", "horizontal"]).annotate(
        said("Categories across with values up (vertical, the default), or down with values across")
      )
    ),
    x: Schema.optionalKey(
      Axis.annotate(said("The axis of categories; with min and max, a numeric axis the rows spread evenly over"))
    ),
    y: Schema.optionalKey(
      Axis.annotate(
        said("The value axis; a range that holds every value, on round numbers, when min and max are left out")
      )
    ),
    series: Part.collection(Series, { role: "item" }),
    rows: Part.collection(Row, { role: "item", id: "label", label: "label" }),
    showValues: Schema.optionalKey(Schema.Boolean.annotate(said("Write each bar's value at its end"))),
    legend: Schema.optionalKey(
      Schema.Boolean.annotate(said("Whether the legend is drawn; it is when a series has a title"))
    ),
    width: Schema.optionalKey(
      Schema.Finite.check(range(1)).annotate(
        said("The chart's width in px; never wider than its room or the look's widest chart, and narrowing it is said")
      )
    ),
    height: Schema.optionalKey(Schema.Finite.check(range(1)).annotate(said("The chart's height in px")))
  }).annotate({
    identifier: "XyChart",
    title: "XY chart",
    description: "Bars and lines over categories, with a value axis on round numbers"
  }))()

export type XyChart = typeof Model.Type
export type Row = typeof Row.Type
export type Series = typeof Series.Type
