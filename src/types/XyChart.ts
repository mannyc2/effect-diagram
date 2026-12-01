/**
 * The xy chart: bars and lines over a category or numeric axis across and a numeric axis up (or the other way
 * round), with the scale, gridlines and ticks chosen to land on round numbers. A preset of `Chart.type`: its rows are
 * its series, drawn as bars side by side or as a line over the plot the cartesian frame lays out, and a look sets its
 * title and its legend, and hides a series.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/xychart/render.ts, ticks.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import type * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Axes from "../internal/kit/Axis.ts"
import * as Chart from "../internal/kit/Chart.ts"
import * as Checks from "../internal/kit/Checks.ts"
import * as Marks from "../internal/kit/Marks.ts"
import type * as Problem from "../model/Problem.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Title = Schema.optionalKey(Schema.String.annotate({ description: "What the axis measures, written beside it" }))
  const Range = Schema.Struct({
    title: Title,
    min: Schema.Finite.annotate({ description: "The number at the start of the axis" }),
    max: Schema.Finite.annotate({ description: "The number at the end of the axis" })
  })
  const Band = Schema.Struct({
    title: Title,
    categories: Schema.Array(Schema.String.annotate(Part.named("category", { key: "value" }))).annotate({ description: "The named places along the axis, in order" })
  })
  const Axis = Schema.Struct({ title: Title })
  const Series = Schema.Struct({
    kind: Schema.Literals(["bar", "line"]).annotate({ description: "Whether the series is drawn as bars or as a line" }),
    title: Schema.optionalKey(Schema.String.annotate({ description: "The series' name, in the legend. A series with none isn't in it" })),
    values: Schema.Array(Schema.Finite.annotate(Part.named("value"))).annotate({ description: "One value for each place along the axis across, from the first" }),
    labels: Schema.optionalKey(Schema.Array(Schema.String.annotate(Part.named("label"))).annotate({ description: "What is written beside each point of a line, one for each value; empty for none" }))
  }).annotate({ ...Part.named("series", { steps: true }), title: "Series", description: "A set of values drawn as bars or as a line" })
  return Schema.Struct({
    ...Common.ChartAcc,
    orientation: Schema.optionalKey(Schema.Literals(["vertical", "horizontal"]).annotate({ description: "Whether the places run across or down. Across when left out" })),
    xAxis: Schema.optionalKey(Schema.Union([Band, Range, Axis]).annotate({ ...Part.named("axis"), description: "The axis the places are along: categories, a range of numbers, or only a title. Numbered from 1 by the first series when left out" })),
    yAxis: Schema.optionalKey(Schema.Union([Range, Axis]).annotate({ ...Part.named("axis"), description: "The axis of values: a range, or only a title. A range that holds every value, ending on round numbers, when left out" })),
    series: Schema.Array(Series),
    showValues: Schema.optionalKey(Schema.Boolean.annotate({ description: "Write each bar's value beside it" })),
    legend: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether the legend is drawn. It is when left out" })),
    width: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's width in pixels. 700 when left out" })),
    height: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's height in pixels. 500 when left out" }))
  }).annotate({ title: "XY chart", description: "Bars and lines over a category or numeric axis across and a numeric axis up" })
})()
export type Model = typeof Model.Type

/**
 * An axis with only a title: its scale comes from the data.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Axis = Exclude<NonNullable<Model["yAxis"]>, Range>
/**
 * The axis across, as a row of named places.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Band = Extract<NonNullable<Model["xAxis"]>, { readonly categories: ReadonlyArray<string> }>
/**
 * An axis as a range of numbers, from where it starts to where it ends.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Range = Extract<NonNullable<Model["yAxis"]>, { readonly min: number }>

/**
 * A set of values, one for each place, drawn as bars or as a line, with its name in the legend where it has one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Series = Model["series"][number]

/**
 * Which way the chart stands: vertical, with the places across and the values up, or horizontal, with the places down
 * and the values across.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Orientation = NonNullable<Model["orientation"]>

/**
 * Whether an axis is a row of named places, by its having categories.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isBand = (axis: Axis | Band | Range | undefined): axis is Band => axis !== undefined && "categories" in axis
/**
 * Whether an axis is a range of numbers, by its having a `min`.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isRange = (axis: Axis | Band | Range | undefined): axis is Range => axis !== undefined && "min" in axis

/**
 * A chart from what it says.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Model): Model => spec

// ---------------------------------------------------------------------------------------------- check

/** Whether an axis is a range whose start and end aren't both numbers. */
const unscaled = (axis: Axis | Band | Range | undefined): boolean => isRange(axis) && !(Number.isFinite(axis.min) && Number.isFinite(axis.max))

const check = (model: Model): ReadonlyArray<Problem.Problem> => [
  ...Checks.rows(
    model.series,
    (series, index) => Checks.when(series.values.length === 0, () => ({ code: "xychart-empty-series", path: ["series", index, "values"], what: `The ${series.kind} series${series.title === undefined ? "" : ` "${series.title}"`} has no values`, why: "There is nothing to draw for it", fix: "Give it at least one value" })),
    (series, index) => series.values.flatMap((value, at) => Checks.between(value, Checks.FINITE, () => ({ code: "xychart-value", path: ["series", index, "values", at], what: `A value is ${value}`, why: "A value that isn't a number has no place on the chart", fix: "Give it a number" }))),
    (series, index) => Checks.when(series.labels !== undefined && series.labels.length !== series.values.length, () => ({ code: "xychart-labels", path: ["series", index, "labels"], what: `The series has ${Kit.plural(series.values.length, "value")} and ${Kit.plural(series.labels?.length ?? 0, "label")}`, why: "A label belongs to the value at its place, so the two lists have to be as long as each other", fix: "Give one label for each value, empty for none" }))
  ),
  ...Checks.when(unscaled(model.xAxis), () => ({ code: "xychart-x-range", path: "xAxis", what: "The axis across has a range that isn't made of numbers", why: "It can't be scaled", fix: "Give a start and an end" })),
  ...Checks.when(isBand(model.xAxis) && model.xAxis.categories.length === 0, () => ({ code: "xychart-no-categories", path: "xAxis.categories", what: "The axis across has no categories", why: "There is no place along it for a value", fix: "List the categories, or give a range" })),
  ...Checks.when(unscaled(model.yAxis), () => ({ code: "xychart-y-range", path: "yAxis", what: "The axis up has a range that isn't made of numbers", why: "It can't be scaled", fix: "Give a start and an end" })),
  ...Checks.when(model.series.length === 0, () => ({ code: "xychart-no-series", severity: "warning", path: "series", what: "The chart has no bar or line", why: "There is nothing to draw", fix: "Add a bar or a line with its values" }))
]

// ---------------------------------------------------------------------------------------------- layout and look

/** The xy chart's places: the diagram's, its plot, framed with its axes, title and legend; and each series' plot and what it draws. */
type Places = Readonly<{ diagram: Axes.Plot; series: Readonly<{ plot: Axes.Plot; series: Marks.Series }> }>

/** A size the model gives, held from 100 to 4000 pixels and rounded, or the one it takes where it gives none. */
const natural = (given: number | undefined, otherwise: number): number => (given !== undefined && given > 0 ? Math.round(Math.min(Math.max(given, 100), 4000)) : otherwise)

/**
 * The series a rule doesn't hide over the plot, the places across from the categories, the range or the first series,
 * the values up from the range or the series', and the legend of those with a title, unless the model or the look
 * hides it.
 */
const layout = (model: Model, laying: Type.Laying): Type.Placement => {
  const band = isBand(model.xAxis) ? model.xAxis.categories : undefined
  const names = Parts.named(model.series.map((item) => (item.title === undefined || item.title === "" ? item.kind : item.title)))
  const shown = Chart.rows(laying, "series").map((row) => [row.index, Number(row.of[1])] as const).map(([at, index]) => ({ ...(model.series[index] ?? { kind: "line" as const, values: [] }), at, index, name: names[index] ?? "", places: band }))
  const legend = Chart.guide(laying.guides.legend, { at: "right", words: "{title}" })
  const plot = Axes.frame({
    width: natural(model.width, 700),
    height: natural(model.height, 500),
    draw: laying.draw,
    flip: model.orientation === "horizontal",
    title: Chart.titled(laying, model.title),
    legend: model.legend === false || !legend.shown ? [] : shown.flatMap((one) => (one.title === undefined || one.title === "" ? [] : [{ key: one.name, of: ["series", one.index], field: "title", text: Chart.say(legend.words, { title: one.title }), tone: Paint.series(one.index), swatch: one.kind === "bar" ? "box" : "line" }])),
    across: { categories: band, range: isRange(model.xAxis) ? model.xAxis : undefined, title: model.xAxis?.title },
    up: { range: isRange(model.yAxis) ? model.yAxis : undefined, title: model.yAxis?.title },
    series: shown,
    written: model.showValues === true
  })
  const bars = shown.filter((one) => one.kind === "bar")
  return Chart.placement(laying, plot, plot, shown.map((one) => [one.at, { plot, series: { ...one, bar: bars.indexOf(one) } }]))
}

// ---------------------------------------------------------------------------------------------- describe

const describe = (model: Model): string => {
  const x = model.xAxis
  const kinds = model.series.map((item) => item.kind)
  const places: ReadonlyArray<string> = isBand(x)
    ? x.categories
    : Array.from({ length: Math.max(0, ...model.series.map((item) => item.values.length)) }, (_, i) => {
        const first = model.series[0]?.values.length ?? 0
        const lo = isRange(x) ? x.min : 1
        const hi = isRange(x) ? x.max : first
        return Prose.num(first <= 1 ? lo : lo + (i * (hi - lo)) / (first - 1), 6)
      })
  const marked = model.series.flatMap((item) => (item.labels ?? []).map((label, i) => (Label.blank(label) ? [] : [`${Label.decode(label)}: ${Prose.num(item.values[i] ?? 0, 6)}`])).flat())
  return Prose.doc({
    title: Prose.titleOf("Chart", model.title),
    about: model.accDescr,
    paragraphs: [`A chart of ${Kit.plural(kinds.filter((kind) => kind === "bar").length, "bar series", "bar series")} and ${Kit.plural(kinds.filter((kind) => kind === "line").length, "line series", "line series")}${x?.title === undefined ? "" : `, ${Label.decode(x.title)} across`}${model.yAxis?.title === undefined ? "" : `, ${Label.decode(model.yAxis.title)} up`}.`],
    lists: [
      model.series.length > 0 && Kit.table(
        [x?.title ?? "", ...model.series.map((item, index) => `${item.title ?? `${item.kind === "bar" ? "Bar" : "Line"} ${index + 1}`}`)].map(Label.decode),
        places.map((place, i) => [Label.decode(place), ...model.series.map((item) => (item.values[i] === undefined ? "" : Prose.num(item.values[i] ?? 0, 6)))])
      ),
      marked.length > 0 && `Points named: ${marked.join("; ")}.`
    ]
  })
}

/**
 * The xy chart as a type: its name, the functions over its model that title, check, draw and describe it, and its
 * stages, its series as its rows, laid out over the plot and drawn as bars or a line, in its layers.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model, Places> = Chart.type<Model, Places>({
  name: "xychart",
  fallback: "Chart",
  check,
  describe,
  instances: (model) => [
    Chart.diagram(model),
    ...(model.xAxis === undefined ? [] : [Chart.instance("axis", ["xAxis"], model.xAxis), ...(isBand(model.xAxis) ? model.xAxis.categories.map((value, at) => Chart.instance("category", ["xAxis", "categories", at], { value }, value)) : [])]),
    ...(model.yAxis === undefined ? [] : [Chart.instance("axis", ["yAxis"], model.yAxis)]),
    ...model.series.flatMap((item, index) => [Chart.instance("series", ["series", index], item), ...item.values.map((value, at) => Chart.instance("value", ["series", index, "values", at], { value })), ...(item.labels ?? []).map((value, at) => Chart.instance("label", ["series", index, "labels", at], { value }))])
  ],
  layout,
  pieces: { diagram: ({ place }) => Axes.marks(place), series: ({ place }) => (place.series.kind === "bar" ? Marks.bars : Marks.line)(place.plot, place.series) },
  layers: [["title"], ["grid"], ["bar"], ["line", "point"], ["axis", "tick", "axis-label"], ["axis-title"], ["data-label"], ["point-label"], ["legend-swatch", "legend"]]
})
