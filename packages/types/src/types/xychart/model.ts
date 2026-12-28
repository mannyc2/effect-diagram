/**
 * XY chart, part 1 of 4: the model Schema. Rows are the categories, keyed by their label, each holding one value per
 * series; series are drawn as bars or lines. Rows are parts, so a bar and a pie slice of the same row share a key
 * (the morph pairs them), a repeated category is caught by the catalog, and layout and look rules address rows and
 * series by key. A CSV table maps onto it directly: the first column names the rows, every other is a series.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** An axis: its title and, for the value axis or a numeric axis across, its range. */
export const Axis = /*#__PURE__*/ (() =>
  M.struct({
    title: M.optStr("What the axis measures, written beside it"),
    min: M.opt(Schema.Finite.annotate(M.said("The number at the start of the axis"))),
    max: M.opt(Schema.Finite.annotate(M.said("The number at the end of the axis")))
  }, "Axis"))()

export const Series = /*#__PURE__*/ (() =>
  M.struct({
    id: M.optId("A name for rules to pick the series by; its place when left out"),
    kind: Schema.Literals(["bar", "line"]).annotate(M.said("Bars side by side, or a line through the points")),
    title: M.optStr("The series' name in the legend; a series without one is not in it")
  }, "Series"))()

export const Row = /*#__PURE__*/ (() =>
  M.struct({
    label: M.nonEmpty("The category: its name on the axis; no two rows share one"),
    values: Schema.Array(Schema.NullOr(Schema.Finite)).annotate(
      M.said("One value per series, in the series' order; null for a gap")
    ),
    notes: M.optStrings("Words written by a line's point, one per series, empty for none")
  }, "Row"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    orientation: M.optLit(
      ["vertical", "horizontal"],
      "Categories across with values up (vertical, the default), or down with values across"
    ),
    x: M.opt(Axis).annotateKey(
      M.said("The axis of categories; with min and max, a numeric axis the rows spread evenly over")
    ),
    y: M.opt(Axis).annotateKey(
      M.said("The value axis; a range that holds every value, on round numbers, when min and max are left out")
    ),
    series: Part.collection(Series, { role: "item", label: "title" }),
    rows: Part.collection(Row, { role: "item", id: "label", label: "label" }),
    showValues: M.optBool("Write each bar's value at its end"),
    legend: M.optBool("Whether the legend is drawn; it is when a series has a title"),
    width: M.px(
      1,
      undefined,
      "The chart's width in px; never wider than its room or the look's widest chart, and narrowing it is said"
    ),
    height: M.px(1, undefined, "The chart's height in px")
  }, {
    identifier: "XyChart",
    title: "XY chart",
    description: "Bars and lines over categories, with a value axis on round numbers"
  }))()

export interface XyChart extends M.Of<typeof _Model> {}
export type Axis = typeof Axis.Type
export type Row = typeof Row.Type
export type Series = typeof Series.Type
export const Model: Schema.Codec<XyChart, unknown> = _Model
