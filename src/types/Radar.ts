/**
 * The radar chart: several things measured on the same axes, each drawn as a shape around the middle whose
 * reach along an axis is its value there. The rings behind are the scale, round or straight-sided. A preset of
 * `Chart.type`: its rows are its curves, drawn over the circle of its axes, and a look sets its title, its legend
 * and its notes, and hides a curve.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/radar/render.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Mark from "../model/Mark.ts"
import type { Segment } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import type * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Chart from "../internal/kit/Chart.ts"
import * as Checks from "../internal/kit/Checks.ts"
import * as Coord from "../internal/kit/Coord.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Scale from "../internal/kit/Scale.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Axis = Schema.Struct({
    id: Schema.String.annotate({ description: "What a curve's value for this axis is found by. No two axes share one" }),
    label: Schema.optionalKey(Schema.String.annotate({ description: "What is written at the axis's end. Its id when left out" }))
  }).annotate({ ...Part.named("axis"), title: "Axis", description: "One thing measured, drawn as a spoke from the middle" })
  const Curve = Schema.Struct({
    id: Schema.String.annotate({ description: "What the curve is called, in the legend. No two curves share one" }),
    label: Schema.optionalKey(Schema.String.annotate({ description: "What the legend writes. Its id when left out" })),
    values: Schema.Array(Schema.Finite).annotate({ description: "One value for each axis, in the axes' order" })
  }).annotate({ ...Part.named("curve", { steps: true }), title: "Curve", description: "One thing measured on every axis, drawn as a shape around the middle" })
  return Schema.Struct({
    ...Common.ChartAcc,
    axes: Schema.Array(Axis),
    curves: Schema.Array(Curve),
    ticks: Schema.optionalKey(Schema.Int.annotate({ description: "How many rings the scale has, 0 to 32. 5 when left out" })),
    min: Schema.optionalKey(Schema.Finite.annotate({ description: "The value at the middle. 0 when left out" })),
    max: Schema.optionalKey(Schema.Finite.annotate({ description: "The value at the outer ring. The largest value of any curve when left out" })),
    graticule: Schema.optionalKey(Schema.Literals(["circle", "polygon"]).annotate({ description: "Whether the rings are round or straight-sided. Round when left out" })),
    legend: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether the legend is drawn. It is when left out" })),
    width: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's width in pixels. 320 when left out" })),
    height: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's height in pixels. 320 when left out" }))
  }).annotate({ title: "Radar chart", description: "Several things measured on the same axes, each drawn as a shape around the middle" })
})()
export type Model = typeof Model.Type

/**
 * One thing measured, drawn as a spoke from the middle, by its id and label.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Axis = Model["axes"][number]

/**
 * One thing measured on every axis, drawn as a shape around the middle, with a value for each axis.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Curve = Model["curves"][number]

/**
 * Whether the scale's rings are round or straight-sided.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Graticule = NonNullable<Model["graticule"]>

/**
 * The most rings a scale may have, which the check holds `ticks` to and the reader cuts it to.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const MAX_TICKS = 32

/**
 * What an axis or a curve is called: its label, or its id where it has none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const label = (item: Axis | Curve): string => item.label ?? item.id

type AxisSpec<A extends string> = A | Readonly<{ id: A; label?: string }>

/**
 * A radar from what it says. A curve's values are found by axis id, so a value for an axis that isn't there,
 * or none for one that is, doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const A extends string>(
  spec: Readonly<
    Omit<Model, "axes" | "curves"> & {
      axes: ReadonlyArray<AxisSpec<A>>
      curves: ReadonlyArray<Readonly<{ id: string; label?: string; values: Readonly<Record<A, number>> }>>
    }
  >
): Model => {
  const axes = spec.axes.map((axis): Axis => (typeof axis === "string" ? { id: axis } : axis))
  return {
    ...spec,
    axes,
    curves: spec.curves.map((curve) => ({
      id: curve.id,
      ...(curve.label === undefined ? {} : { label: curve.label }),
      values: spec.axes.map((axis) => curve.values[typeof axis === "string" ? axis : axis.id])
    }))
  }
}

const maxOf = (max: number | undefined, curves: ReadonlyArray<Curve>): number => max ?? Scale.extent(curves.flatMap((curve) => curve.values))?.hi ?? -Infinity

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const min = model.min ?? 0
  const max = maxOf(model.max, model.curves)
  return [
    ...Checks.rows(model.axes, Checks.duplicates((axis) => axis.id, (axis, index) => ({ code: "radar-axis-repeated", path: ["axes", index, "id"], what: `Two axes are named "${axis.id}"`, why: "A curve can't say which of them a value is for", fix: "Rename one of them" }))),
    ...Checks.rows(
      model.curves,
      Checks.duplicates((curve) => curve.id, (curve, index) => ({ code: "radar-curve-repeated", path: ["curves", index, "id"], what: `Two curves are named "${curve.id}"`, why: "The legend and a reader's pointer can't tell them apart", fix: "Rename one of them" })),
      (curve, index) => Checks.when(curve.values.length !== model.axes.length, () => ({ code: "radar-values", path: ["curves", index, "values"], what: `"${curve.id}" has ${Kit.plural(curve.values.length, "value")} for ${Kit.plural(model.axes.length, "axis", "axes")}`, why: "Each curve reaches a value along every axis, so a missing or extra one leaves the shape without an outline", fix: `Give "${curve.id}" exactly ${model.axes.length}` })),
      (curve, index) => curve.values.flatMap((value, at) => Checks.between(value, Checks.FINITE, () => ({ code: "radar-value", path: ["curves", index, "values", at], what: `"${curve.id}" has the value ${value}`, why: "A value that isn't a number has no reach", fix: "Give it a number" })))
    ),
    ...Checks.when(model.axes.length < 3 && model.curves.length > 0, () => ({ code: "radar-axes", severity: "warning", path: "axes", what: `The chart has ${Kit.plural(model.axes.length, "axis", "axes")}`, why: "A radar with fewer than 3 axes is a line or a point, not a shape", fix: "Add axes until there are at least 3" })),
    ...Checks.when(model.ticks !== undefined && !(Number.isInteger(model.ticks) && model.ticks >= 0 && model.ticks <= MAX_TICKS), () => ({ code: "radar-ticks", path: "ticks", what: `The scale has ${model.ticks} rings`, why: `A scale has from 0 to ${MAX_TICKS} rings`, fix: "Give a whole number of rings in that range", change: Problem.set("ticks", 5) })),
    ...Checks.when(model.curves.length > 0 && Number.isFinite(max) && max <= min, () => ({ code: "radar-range", path: "max", what: `The scale runs from ${min} to ${max}`, why: "A scale needs a top above its middle, or every value is drawn at the middle", fix: "Raise max, or lower min" })),
    ...Checks.when(model.axes.length === 0 && model.curves.length === 0, () => ({ code: "radar-empty", severity: "warning", path: "axes", what: "The chart has no axes or curves", why: "There is nothing to draw", fix: "Add axes, then curves with a value for each" }))
  ]
}

type Point = Readonly<{ x: number; y: number }>

/**
 * A closed Catmull-Rom spline through the points, as cubic curves.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const closedRoundCurve = (points: ReadonlyArray<Point>, tension: number): ReadonlyArray<Segment> => {
  const n = points.length
  const first = points[0]
  if (first === undefined) return []
  const out: Array<Segment> = [["M", first.x, first.y]]
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n] ?? first
    const p1 = points[i] ?? first
    const p2 = points[(i + 1) % n] ?? first
    const p3 = points[(i + 2) % n] ?? first
    out.push(["C", p1.x + (p2.x - p0.x) * tension, p1.y + (p2.y - p0.y) * tension, p2.x - (p3.x - p1.x) * tension, p2.y - (p3.y - p1.y) * tension, p2.x, p2.y])
  }
  out.push(["Z"])
  return out
}

/** An axis's name starts this far out along its axis: a twentieth past the rim (`REACH`) and a gap (`LIFT`). */
const [REACH, LIFT] = [1.05, 6]
/** The chart's margin either side of its rim. */
const MARGIN = 16
/** The least part of its size a chart shrinks to for its room. */
const LEAST = 0.375
/** How far a round curve's corners pull it toward its neighbours, as Catmull-Rom's tension. */
const TENSION = 0.17
/** The room between the circle and the legend beside it, and under it. */
const GAPS = { beside: 24, under: 12 }
/** How a curve is filled: faintly, under its outline. */
const FAINT = Sanitize.style("fill-opacity:0.2").style

/** Which way an axis's name runs from where it starts: right of it, left of it, or about it for an axis straight up or down. */
const sideOf = (u: Point): number => (u.x > 0.01 ? 1 : u.x < -0.01 ? -1 : 0)

/** An axis's name as `fit` reads it: the way its axis runs from the middle, and its words. */
type Name = Readonly<{ toward: Point; words: Mark.Words }>

/** How far something reaches from the middle to one side as the chart grows: `fixed + grows * part`. */
type Reach = Readonly<{ fixed: number; grows: number }>

/**
 * The part of its full size a chart is drawn at for the room it has across: 1 where it fits, and else the
 * largest part at which the rim's margin and every axis's name are inside the room on both sides.
 */
const fit = (room: number, width: number, radius: number, names: ReadonlyArray<Name>): number => {
  const reaches = (way: 1 | -1): ReadonlyArray<Reach> => [
    { fixed: MARGIN, grows: width / 2 },
    ...names.map((name) => ({ fixed: way * name.toward.x * LIFT + ((1 + way * sideOf(name.toward)) * name.words.width) / 2, grows: way * name.toward.x * radius * REACH }))
  ]
  const lefts = reaches(-1)
  const parts = reaches(1).flatMap((right) => lefts.flatMap((left) => (right.grows + left.grows > 0 ? [(room - right.fixed - left.fixed) / (right.grows + left.grows)] : [])))
  return Math.max(LEAST, Math.min(1, ...parts))
}

/**
 * The radar's places, each about the circle's middle, drawn there and moved by `origin` to where the frame puts it:
 * the diagram's guides and its rings; each axis's spoke's end and its name; and each curve's corners, whether it's
 * drawn round through them, its tone and the title a pointer shows.
 */
type Places = Readonly<{
  diagram: Chart.Guides & Readonly<{ origin: Point; rings: ReadonlyArray<Mark.Shape> }>
  axis: Readonly<{ origin: Point; end: Point; name: Chart.Label }>
  curve: Readonly<{ origin: Point; corners: ReadonlyArray<Point>; round: boolean; tone: Mark.Tone; title: string }>
}>

/**
 * The axes a part of a turn apart round a circle as large as the room lets it be, each named past the rim on the side
 * it points, the rings of the scale, and the curves a rule doesn't hide reaching along each axis to their value, from
 * `min` at the middle to `max` at the rim; the circle and the names framed with the legend at the side, lined up with
 * the circle's middle.
 */
const layout = (model: Model, laying: Type.Laying): Type.Placement => {
  const { small, measure } = Chart.sizes(laying.draw)
  const count = model.axes.length
  // Each axis a part of a turn round from the top, about the middle the chart is drawn at before it is moved into place.
  const angle = (i: number): number => (2 * Math.PI * i) / count
  const [full, fullHeight] = [Math.max(1, Math.min(model.width ?? 320, 4000)), Math.max(1, Math.min(model.height ?? 320, 4000))]
  const names = model.axes.map((axis, i) => ({ said: label(axis), toward: Coord.toward(Coord.polar({ x: 0, y: 0 }, 1), angle(i), 1), words: Text.words(label(axis), { size: small, measure }) }))
  const shrink = laying.draw.room === undefined ? 1 : fit(laying.draw.room - 2 * Frame.PAD, full, Math.min(full, fullHeight) / 2, names)
  const [natural, naturalHeight] = [full * shrink, fullHeight * shrink]
  const circle = Coord.polar({ x: 0, y: 0 }, Math.min(natural, naturalHeight) / 2)
  const at = circle.outer * REACH + LIFT
  const placed = names.map(({ said, toward, words }) => ({ said, words, x: toward.x * at + (sideOf(toward) * words.width) / 2, y: toward.y * at + (toward.y > 0.01 ? words.height / 2 : toward.y < -0.01 ? -words.height / 2 : 0) }))
  // The box the rim's margin and the names take, from the least of their starts to the most of their ends.
  const x0 = Math.min(-natural / 2 - MARGIN, ...placed.map((name) => name.x - name.words.width / 2))
  const x1 = Math.max(natural / 2 + MARGIN, ...placed.map((name) => name.x + name.words.width / 2))
  const y0 = Math.min(-naturalHeight / 2 - MARGIN, ...placed.map((name) => name.y - name.words.height / 2))
  const y1 = Math.max(naturalHeight / 2 + MARGIN, ...placed.map((name) => name.y + name.words.height / 2))
  const curves = Chart.rows(laying, "curve").map((row) => ({ row, curve: model.curves[Number(row.of[1])] ?? { id: row.key, values: [] }, tone: Paint.series(Number(row.of[1])) }))
  const [min, peak, ticks, round] = [model.min ?? 0, maxOf(model.max, curves.map(({ curve }) => curve)), model.ticks ?? 5, (model.graticule ?? "circle") === "circle"]
  const max = Number.isFinite(peak) ? peak : min + 1
  const legend = Chart.guide(laying.guides.legend, { at: "right", words: "{label}" })
  const { origin, ...framed } = Chart.frame(Chart.heading(laying, model.title), laying, {
    box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
    anchors: { center: circle.center },
    legend: { ...legend, shown: legend.shown && model.legend !== false },
    entries: curves.map(({ row, curve, tone }) => ({ key: curve.id, of: row.of, field: "label", said: { label: label(curve), id: curve.id }, tone, swatch: "area" })),
    gaps: GAPS,
    middle: circle.center
  })
  const rings = Array.from({ length: Math.ceil(ticks) }, (_, i): Mark.Shape => {
    const r = Math.min(circle.outer, (circle.outer * (i + 1)) / ticks)
    return round ? { type: "ellipse", cx: 0, cy: 0, rx: r, ry: r } : Mark.Path.polygon(model.axes.map((_, k) => Coord.toward(circle, angle(k), r)))
  })
  return Chart.placement(laying, framed, { ...framed.guides, origin, rings }, [
    ...Chart.rows(laying, "axis").flatMap((row) => {
      const [i, name] = [Number(row.of[1]), placed[Number(row.of[1])]]
      return name === undefined ? [] : [[row.index, { origin, end: Coord.toward(circle, angle(i), circle.outer), name: { id: `axis:${row.key}:label`, role: "axis-label", of: [...row.of, "label"], row: name.said, words: name.words, at: { x: name.x, y: name.y } } }] as const]
    }),
    ...curves.flatMap(({ row, curve, tone }) => curve.values.length !== count || count === 0 ? [] : [[row.index, {
      origin, round, tone,
      corners: curve.values.map((value, i) => {
        const clipped = Math.min(Math.max(value, min), max)
        const scaled = circle.outer * (clipped - min)
        const reach = Number.isFinite(scaled) ? scaled / (max - min) : circle.outer * ((clipped - min) / (max - min))
        return Coord.toward(circle, angle(i), Number.isFinite(reach) ? reach : 0)
      }),
      title: `${Label.decode(label(curve))}: ${curve.values.map((value, i) => `${Label.decode(label(model.axes[i] ?? { id: String(i) }))} ${Prose.num(value)}`).join(", ")}`
    }] as const])
  ])
}

const describe = (model: Model): string => {
  const min = model.min ?? 0
  return Prose.doc({
    title: Prose.titleOf("Radar chart", model.title),
    about: model.accDescr,
    paragraphs: [`A radar chart of ${Kit.plural(model.curves.length, "curve")} on ${Kit.plural(model.axes.length, "axis", "axes")}, scaled from ${Prose.num(min)} at the middle to ${Prose.num(Number.isFinite(maxOf(model.max, model.curves)) ? maxOf(model.max, model.curves) : min)} at the edge.`],
    lists: [model.axes.length > 0 && model.curves.length > 0 && Kit.table(["", ...model.curves.map((curve) => Label.decode(label(curve)))], model.axes.map((axis, i) => [Label.decode(label(axis)), ...model.curves.map((curve) => Prose.num(curve.values[i] ?? Number.NaN))]))]
  })
}

/**
 * The radar chart as a type: its name, the functions over its model that title, check, draw and describe it, and its
 * stages, its curves as its rows, laid out round the circle of its axes and drawn as shapes over its rings, in its layers.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model, Places> = Chart.type<Model, Places>({
  name: "radar",
  fallback: "Radar chart",
  check,
  describe,
  forms: Chart.LEGEND,
  instances: (model) => [Chart.diagram(model), ...model.axes.map((axis, at) => Chart.instance("axis", ["axes", at], axis, axis.id)), ...model.curves.map((curve, at) => Chart.instance("curve", ["curves", at], curve, curve.id))],
  layout,
  pieces: {
    diagram: ({ place: { origin, rings, ...guides } }) => [...Chart.guides(guides), ...rings.map((shape, i) => Mark.move({ id: `grid:${i}`, role: "grid", of: ["ticks"], shape, fill: "none", stroke: "line-faint" }, origin.x, origin.y))],
    axis: ({ instance, place }) =>
      [{ id: `axis:${instance.key}`, role: "axis", of: instance.of, row: place.name.row, shape: Mark.Path.line([{ x: 0, y: 0 }, place.end]), fill: "none", stroke: "line" } as const, Chart.text(place.name)].map(Mark.move(place.origin.x, place.origin.y)),
    curve: ({ instance, place }) => [
      Mark.move({ id: `curve:${instance.key}`, role: "curve", of: instance.of, shape: place.round ? { type: "path", segments: closedRoundCurve(place.corners, TENSION) } : Mark.Path.polygon(place.corners), fill: place.tone, stroke: place.tone, strokeWidth: 1.5, style: FAINT, title: place.title }, place.origin.x, place.origin.y)
    ]
  },
  layers: [["title"], ["grid"], ["axis"], ["curve"], ["axis-label"], ["legend-swatch", "legend"], ["note"]]
})
