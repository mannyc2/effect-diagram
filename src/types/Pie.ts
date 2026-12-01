/**
 * The pie chart: named slices with values, drawn as wedges whose angles are their shares. A ring is a pie with
 * a hole; the legend sits beside, above or below, or in the middle of the ring. A preset of `Chart.type`: its rows are
 * its slices, laid end to end round a circle, each with its share written on it or by its rim, and a look sets its hole,
 * its labels, its legend, its title and its notes, and grows, hides or paints a slice.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/pie/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type * as Mark from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import type * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Chart from "../internal/kit/Chart.ts"
import * as Checks from "../internal/kit/Checks.ts"
import * as Coord from "../internal/kit/Coord.ts"
import type * as Frame from "../internal/kit/Frame.ts"
import * as Place from "../internal/kit/Place.ts"
import * as Scale from "../internal/kit/Scale.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Problem from "../model/Problem.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import { Sized } from "../internal/types/Layout.ts"
import * as Ranges from "../internal/types/Ranges.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Slice = Schema.Struct({
    label: Schema.String.annotate({ description: "The slice's name, which the legend writes. No two slices share one" }),
    value: Schema.Finite.annotate({ description: "The slice's size. Its angle is its share of every slice's total. 0 or more" })
  }).annotate({ ...Part.named("slice", { key: "label", steps: true }), title: "Slice", description: "One part of the whole" })
  return Schema.Struct({
    ...Common.ChartAcc,
    slices: Schema.Array(Slice).annotate({ description: "The parts, in the order they're drawn clockwise from the top" }),
    showData: Schema.optionalKey(Schema.Boolean.annotate({ description: "Write each slice's value beside its name in the legend" })),
    ring: Schema.optionalKey(Schema.Finite.check(Schema.isBetween(Ranges.RING)).annotate({ description: "The hole in the middle, as a share of the radius from 0 up to 0.9. A pie has none" })),
    labelAt: Schema.optionalKey(Schema.Finite.check(Schema.isBetween(Ranges.LABEL_AT)).annotate({ description: "How far from the middle a slice's share is written, as a share of the radius from 0 to 1" })),
    legend: Schema.optionalKey(Schema.Literals(["left", "right", "top", "bottom", "center"]).annotate({ description: "Where the legend sits. At the right when left out" }))
  }).annotate({ title: "Pie", description: "A pie chart: named parts of a whole, each drawn as a slice whose angle is its share" })
})()
export type Model = typeof Model.Type

/**
 * One part of the whole: its name, which the legend writes, and its value.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Slice = Model["slices"][number]

/**
 * The pie's layout options: the words' size, and the hole in the middle and where the shares are written, which a
 * look sets in place of the model's.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Layout = /* @__PURE__ */ (() =>
  Schema.Struct({
    ...Sized.fields,
    ring: Schema.optionalKey(Schema.Finite.check(Schema.isBetween(Ranges.RING)).annotate({ description: "The hole in the middle, as a share of the radius from 0 up to 0.9, in place of the model's" })),
    labelAt: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween(Ranges.LABEL_AT)).annotate({ description: "How far from the middle a slice's share is written, as a share of the radius from 0 to 1, in place of the model's" })
    )
  }).annotate({ title: "Layout", description: "The pie's layout options: the words' size, the hole in the middle and where the shares are written" }))()

/**
 * The type of the pie's layout options.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layout = typeof Layout.Type

/**
 * Where the legend sits: left, right, top, bottom or center.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Legend = NonNullable<Model["legend"]>

/**
 * Every place the legend can sit, which a check holds the model's to.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const LEGENDS: ReadonlyArray<Legend> = ["left", "right", "top", "bottom", "center"]

const isPair = (slice: Slice | readonly [string, number]): slice is readonly [string, number] => Array.isArray(slice)

/**
 * A pie from what it says. Slices may be given as pairs.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<Omit<Model, "slices"> & { slices: ReadonlyArray<Slice | readonly [string, number]> }>): Model => ({
  ...spec,
  slices: spec.slices.map((slice): Slice => (isPair(slice) ? { label: slice[0], value: slice[1] } : slice))
})

/**
 * The sum of every slice's value, of which each slice's angle is its share.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const total = (model: Model): number => model.slices.reduce((sum, slice) => sum + slice.value, 0)

const RADIUS = 120
const OUTSIDE = 28
const GAPS = { beside: 32, under: 20 }

/** The frame's side for each place the model's legend can sit. */
const SIDES: Readonly<Record<string, Frame.Side>> = { left: "left", right: "right", top: "above", bottom: "below", center: "center" }

/** The pie's places: the diagram's guides, with the circle drawn where no slice has a share, and each slice's wedge, its tone, the title a pointer shows and its share's words where they're written. */
type Places = Readonly<{ diagram: Chart.Guides & Readonly<{ empty: Coord.Polar | undefined }>; slice: Readonly<{ polar: Coord.Polar; from: number; to: number; tone: Mark.Tone; title: string; label: Chart.Label | undefined }> }>

const check = (model: Model): ReadonlyArray<Problem.Problem> => [
  ...Checks.rows(
    model.slices,
    (slice, index) => Checks.between(slice.value, Checks.NOT_NEGATIVE, () => ({ code: "pie-value", path: ["slices", index, "value"], what: `"${slice.label}" has the value ${slice.value}, which a slice can't have`, why: "A slice's angle is its share of the total, which a negative or missing value has no meaning for", fix: "Give it a value of 0 or more" })),
    Checks.duplicates((slice) => slice.label, (slice, index, first) => ({ code: "pie-duplicate", path: ["slices", index, "label"], what: `Two slices are named "${slice.label}"`, why: "The legend and a reader's pointer can't tell them apart", fix: `Rename slice ${index}, or add its value to slice ${first}` }))
  ),
  ...Checks.between(model.ring, Ranges.RING, (ring) => ({ code: "pie-ring", path: "ring", what: `The ring's hole is ${ring} of the radius`, why: `A hole of more than ${Ranges.RING.maximum} leaves no ring to see`, fix: `Give the hole from ${Ranges.RING.minimum} up to ${Ranges.RING.maximum}`, change: Problem.set("ring", 0.5) })),
  ...Checks.between(model.labelAt, Ranges.LABEL_AT, (at) => ({ code: "pie-label-at", path: "labelAt", what: `The shares are written at ${at} of the radius`, why: "A share written outside the pie lands on the legend", fix: `Give a distance from ${Ranges.LABEL_AT.minimum} up to ${Ranges.LABEL_AT.maximum}`, change: Problem.set("labelAt", 0.75) })),
  ...Checks.oneOf(model.legend, LEGENDS, (legend) => ({ code: "pie-legend", path: "legend", what: `The legend's place is "${legend}"`, why: "The chart has no such place", fix: `Use one of ${LEGENDS.join(", ")}` })),
  ...Checks.when(model.slices.length > 0 && total(model) === 0, () => ({ code: "pie-empty", severity: "warning", path: "slices", what: "Every slice's value is 0", why: "Nothing has a share, so no slice is drawn", fix: "Give at least one slice a value above 0" })),
  ...Checks.when(model.slices.length === 0, () => ({ code: "pie-no-slices", severity: "warning", path: "slices", what: "The chart has no slices", why: "There is nothing to draw", fix: "Add a slice with a name and a value" }))
]

/**
 * The slices a rule doesn't hide laid end to end round a circle, each out to the radius a rule grows it to, with its
 * share's words inside it or round its rim, and the circle and those words framed with the legend at its side.
 */
const layout = (model: Model, laying: Type.Laying): Type.Placement => {
  const { small, measure } = Chart.sizes(laying.draw)
  const [ring, at] = [Chart.number(laying.options["ring"]) ?? model.ring ?? 0, Chart.number(laying.options["labelAt"]) ?? model.labelAt ?? 0.75]
  const label = Chart.guide(laying.guides.label, { place: "auto", words: "{share}" })
  const taken: Place.Taken = []
  const slices = Scale.stack(Chart.rows(laying, "slice"), (row) => Number(row.fields["value"])).map(({ row, share, ...part }) => {
    const said = { label: String(row.fields["label"]), value: Prose.num(Number(row.fields["value"])), share: Prose.percent(share) }
    const [polar, words] = [Coord.polar({ x: 0, y: 0 }, RADIUS * (row.set.grow ?? 1), ring > 0 ? ring * RADIUS : 0), Text.words(Chart.say(label.words, said), { size: small, measure })]
    const [from, to] = [part.from * 360, Math.min(part.to * 360, 359.99)]
    return { row, said, share, from, to, polar, words, tone: Paint.series(Number(row.of[1])), placed: label.shown && share > 0 ? Place.slice(polar, from, to, share, words, { ...label, at, height: small }, taken) : undefined }
  })
  const half = Math.max(RADIUS, ...slices.map((slice) => slice.polar.outer)) + (slices.some((slice) => slice.placed?.outside === true) ? OUTSIDE : 0)
  const { origin, ...framed } = Chart.frame(Chart.heading(laying, model.title), laying, {
    box: Chart.span([{ x: -half, y: -half, width: 2 * half, height: 2 * half }, ...slices.flatMap((slice) => slice.placed?.box ?? [])]),
    anchors: { center: { x: 0, y: 0 } },
    legend: Chart.guide(laying.guides.legend, { at: SIDES[model.legend ?? "right"] ?? "right", words: model.showData === true ? "{label} [{value}]" : "{label}" }),
    entries: slices.map((slice) => ({ key: slice.said.label, of: slice.row.of, field: "label", said: slice.said, tone: slice.tone })),
    gaps: GAPS
  })
  return Chart.placement(laying, framed, { ...framed.guides, empty: slices.some((slice) => slice.share > 0) ? undefined : Coord.polar(origin, RADIUS) }, slices.flatMap(({ row, said, share, from, to, polar, words, tone, placed }) => share === 0 ? [] : [[row.index, {
    polar: { ...polar, center: origin }, from, to, tone, title: `${Label.decode(said.label)}: ${said.value} (${said.share})`,
    label: placed === undefined ? undefined : { id: `share:${said.label}`, role: "slice-label", of: row.of, row: row.key, words, at: { x: origin.x + placed.point.x, y: origin.y + placed.point.y }, fill: placed.outside ? undefined : "on-accent" }
  }] as const]))
}

const describe = (model: Model): string =>
  Prose.doc({
    title: Prose.titleOf("Pie chart", model.title),
    about: model.accDescr,
    paragraphs: [`A ${model.ring !== undefined && model.ring > 0 ? "ring" : "pie"} chart of ${Kit.plural(model.slices.length, "slice")}, ${total(model) === 0 ? "none with a value" : `${Prose.num(total(model))} in all`}.`],
    lists: [model.slices.length > 0 && Kit.table(["Slice", "Value", "Share"], model.slices.map((slice) => [Label.decode(slice.label), Prose.num(slice.value), total(model) > 0 ? Prose.percent(slice.value / total(model)) : "0%"]))]
  })

/**
 * The pie chart as a type: its name, the functions over its model that title, check, draw and describe it, and its
 * stages, the slices as its rows, laid out round the circle and drawn as wedges, in its layers.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model, Places> = Chart.type<Model, Places>({
  name: "pie",
  fallback: "Pie chart",
  check,
  describe,
  forms: Chart.LEGEND,
  instances: (model) => [Chart.diagram(model), ...model.slices.map((slice, index) => Chart.instance("slice", ["slices", index], slice, slice.label))],
  layout,
  pieces: {
    diagram: ({ place: { empty, ...guides } }) => [...Chart.guides(guides), ...(empty === undefined ? [] : [{ id: "empty", role: "slice", of: ["slices"], shape: { type: "ellipse", cx: empty.center.x, cy: empty.center.y, rx: empty.outer, ry: empty.outer }, fill: "none", stroke: "line-faint", dash: "dashed" } as const])],
    slice: ({ instance, place }) => [
      { id: `slice:${instance.key}`, role: "slice", of: instance.of, row: instance.key, shape: Coord.wedge(place.polar, place.from, place.to), fill: place.tone, stroke: "bg", strokeWidth: 1, title: place.title },
      ...(place.label === undefined ? [] : [Chart.text(place.label)])
    ]
  },
  layers: [["title"], ["slice"], ["slice-label"], ["legend-swatch", "legend"], ["note"]]
})
