/**
 * A cartesian chart's frame and axes: its size from its room, its title, its legend at the right of its plot, and its
 * two axes, the places along the one across, a band of named places, a range of numbers or as many as its first
 * series' values, and the values up the other, made round where the chart gives no range, each a list of ticks with
 * their words; the plot's box, inside the room the axes' ticks, labels and titles take on the left and below, the
 * legend's beside it and the words' past the values' end; and the frame drawn, its title, the plot's gridlines, its two
 * axis lines and the base its bars stand on, each tick with its words, each axis's title, and its legend. Flipped, as a
 * horizontal chart is, the places run down the left and the values along the bottom, as `Coord.cartesian` draws them.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/xychart/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Type from "../../draw/Type.ts"
import { type Mark, type Of, Path, type Point, type Words } from "../../model/Mark.ts"
import * as Parts from "../picture/Parts.ts"
import type * as Measure from "../text/Measure.ts"
import * as Chart from "./Chart.ts"
import * as Coord from "./Coord.ts"
import * as Frame from "./Frame.ts"
import * as Legend from "./Legend.ts"
import * as Scale from "./Scale.ts"
import * as Text from "./Text.ts"

/** A tick's length, in pixels. */
const TICK = 4

/** The most a value may be either way, so a plot of huge ones stays finite. */
const LIMIT = 1e300

/** A value that is a number, held within ±1e300, or none. */
export const finite = (value: number | undefined): number | undefined => (typeof value === "number" && isFinite(value) ? Math.min(Math.max(value, -LIMIT), LIMIT) : undefined)

/**
 * A place along an axis: where it is, its words, the part of the model it comes from, a category or else the axis, and
 * for a category the name its marks go by, so they follow it; a number's go by their place.
 */
export type Tick = Readonly<{ at: number; words: Words | undefined; text: string; of: Of; name?: string | undefined }>

/** A series as the frame reads it: bars or a line, its values, and the words beside its points. */
export type Series = Readonly<{ kind: "bar" | "line"; values: ReadonlyArray<number>; labels?: ReadonlyArray<string> | undefined }>

/** What a cartesian chart is framed from. */
export type Spec = Readonly<{
  /** The chart's size where its room holds it, and the draw's room and size. */
  width: number
  height: number
  draw: Type.Drawing
  /** The places down the left and the values along the bottom, as a horizontal chart has them. */
  flip: boolean
  title: string | undefined
  /** The legend's entries, each wrapped at 0.3 of the width. */
  legend: ReadonlyArray<Legend.Entry>
  /** The axis across: its named places, or its range; and its title. */
  across: Readonly<{ categories: ReadonlyArray<string> | undefined; range: Readonly<{ min: number; max: number }> | undefined; title: string | undefined }>
  /** The axis up: its range, or none where it's made round to hold the values; and its title. */
  up: Readonly<{ range: Readonly<{ min: number; max: number }> | undefined; title: string | undefined }>
  /** The series drawn, each value with a place across, so a named place's past the last isn't. */
  series: ReadonlyArray<Series>
  /** Whether the bars' values are written, over the plot, or past their ends on a flipped one. */
  written: boolean
}>

/** An axis's title set, with its words. */
type Titled = Readonly<{ words: Words; text: string }> | undefined

/**
 * A cartesian chart framed: its size and title, its plot, its scales, its axes' ticks and titles, how many series of
 * bars stand on it and whether their values are written, and its legend where it's drawn.
 */
export type Plot = Readonly<{
  width: number
  height: number
  title: Frame.Title | undefined
  coord: Coord.Cartesian
  flip: boolean
  up: Scale.Linear
  places: Scale.Band
  band: boolean
  inset: number
  ranged: boolean
  left: ReadonlyArray<Tick>
  bottom: ReadonlyArray<Tick>
  wrap: number
  titles: Readonly<{ left: Titled; bottom: Titled }>
  bars: number
  written: boolean
  small: number
  tiny: number
  measure: Measure.Measure | undefined
  legend: Readonly<{ legend: Legend.Legend; at: Readonly<{ x: number; y: number }> }>
}>

/** The chart framed: its plot placed in its room under its title, its axes' ticks and titles beside it, and its legend at its right. */
export const frame = (spec: Spec): Plot => {
  const { flip } = spec
  const { size, small, tiny, measure } = Chart.sizes(spec.draw)
  const width = Math.round(spec.draw.room === undefined ? spec.width : Math.min(spec.width, Math.max(240, spec.draw.room)))
  const height = Math.round(spec.height * Math.max(0.6, width / spec.width))
  const words = (raw: string | undefined, at: number, max: number): Words | undefined => (raw === undefined || raw === "" ? undefined : Text.words(raw, { size: at, width: max, measure }))
  const titled = (raw: string | undefined, max: number): Titled => (raw === undefined || raw === "" ? undefined : { words: Text.words(raw, { size: small, width: max, measure }), text: raw })
  const lineHeight = Text.words("0", { size: small, measure }).height
  const tinyHeight = Text.words("0", { size: tiny, measure }).height
  const heading = Frame.title(spec.title, { size, measure, width: width - 2 * Frame.PAD })
  const legend = Legend.make(spec.legend, { size: small, width: width * 0.3, measure })
  const legendSpace = legend.rows.length > 0 ? legend.width + Frame.BESIDE : 0

  // The values with a place across, the series of bars, and the range across: the one given, or else 1 to as many as
  // the first series' values where the places aren't named.
  const band = spec.across.categories
  const data = spec.series.map((series) => (band === undefined ? series.values : series.values.slice(0, band.length)))
  const bars = spec.series.filter((series) => series.kind === "bar").length
  const first = spec.series[0]?.values.length ?? 0
  const range = spec.across.range ?? (band === undefined && first > 0 ? { min: 1, max: first } : undefined)
  const x0 = finite(range?.min)
  const x1 = finite(range?.max)
  const yMin = finite(spec.up.range?.min)
  const yMax = finite(spec.up.range?.max)
  // The scale up: the range given, or else the values', with 0 in it where bars stand on it, made round at both ends
  // once the room for its ticks is known.
  const exact = yMin !== undefined && yMax !== undefined && yMin !== yMax
  let up = exact ? { lo: yMin, hi: yMax } : Scale.linear(Scale.extent(data.flat().flatMap((raw) => finite(raw) ?? [])), { zero: bars > 0 })
  const valueTicks = (length: number, spacing: number): ReadonlyArray<Tick> => {
    const step = Scale.stepOf(up, Scale.tickCount(length, spacing))
    if (!exact) up = Scale.nice(up, step)
    return Scale.ticks(up, step).map((value) => ({ at: Scale.at(up, value), words: words(String(value), small, 4000), text: String(value), of: ["yAxis"] }))
  }

  const places = Scale.band(band?.length ?? Math.max(...data.map((values) => values.length)), 0.3)
  const inset = band !== undefined || bars > 0 ? places.step / 2 : 0
  const ranged = x0 !== undefined && x1 !== undefined && x0 !== x1
  const leftTitle = titled(flip ? spec.across.title : spec.up.title, height * 0.8)
  const bottomTitle = titled(flip ? spec.up.title : spec.across.title, width * 0.8)
  const wrap = flip ? width * 0.3 : Math.max(48, Scale.slot(places, width - 2 * Frame.PAD - 64 - legendSpace) - 8)
  const categories = band === undefined ? [] : band.map((category) => words(category, small, wrap))
  const categoryWidth = categories.reduce((most, laid) => Math.max(most, laid?.width ?? 0), 0)
  const categoryHeight = categories.reduce((most, laid) => Math.max(most, laid?.height ?? 0), 0)

  // The labelled places of the axis across. Labels that would run into each other are thinned out.
  const placeTicks = (length: number): ReadonlyArray<Tick> => {
    if (band !== undefined) {
      const need = categories.length === 0 ? 8 : flip ? categoryHeight : categoryWidth + 12
      const every = Math.max(1, Math.ceil(need / Scale.slot(places, length)))
      const names = Parts.named(band)
      return band.flatMap((text, i) => (i % every === 0 ? [{ at: Scale.middle(places, i), words: categories[i], text, of: ["xAxis", "categories", i], name: names[i] ?? String(i) }] : []))
    }
    if (ranged) {
      const along = { lo: x0, hi: x1 }
      return Scale.ticks(along, Scale.stepOf(along, Scale.tickCount(length, flip ? 32 : 80))).map((value) => ({ at: inset + Scale.at(along, value) * (1 - 2 * inset), words: words(String(value), small, 4000), text: String(value), of: ["xAxis"] }))
    }
    return x0 === undefined ? [] : [{ at: 0.5, words: words(String(x0), small, 4000), text: String(x0), of: ["xAxis"] }]
  }

  // Room past the end of the value axis for what is written beside a point, or past a bar on a flipped chart.
  const widest = (all: ReadonlyArray<string>): number => all.reduce((most, said) => Math.max(most, Text.words(said, { size: tiny, measure }).width), 0)
  const labelWidth = widest(spec.series.flatMap((series) => series.labels ?? []))
  const endWidth = spec.written ? widest(spec.series.flatMap((series, index) => (series.kind === "bar" ? (data[index] ?? []).map((value) => String(finite(value) ?? "")) : []))) : 0
  const bottomLabelHeight = flip || band === undefined ? lineHeight : categoryHeight
  const bottomSpace = TICK + (bottomLabelHeight > 0 ? bottomLabelHeight + 4 : 0) + (bottomTitle === undefined ? 0 : bottomTitle.words.height + 4)
  const headroom = flip ? 0 : labelWidth > 0 || spec.written ? tinyHeight + 4 : lineHeight / 2
  const top = Frame.PAD + (heading?.height ?? 0) + headroom
  const plotHeight = Math.max(1, height - Frame.PAD - bottomSpace - top)

  const left = flip ? placeTicks(plotHeight) : valueTicks(plotHeight, 56)
  const leftLabelWidth = left.reduce((most, tick) => Math.max(most, tick.words?.width ?? 0), 0)
  const x = Frame.PAD + (leftTitle === undefined ? 0 : leftTitle.words.height + 6) + (leftLabelWidth > 0 ? leftLabelWidth + 6 : 0) + TICK
  const beside = Math.max(labelWidth > 0 ? labelWidth + 12 : 0, endWidth > 0 ? endWidth + 8 : 0)
  const reach = flip ? Math.min(width * 0.25, beside) : 0
  let plotWidth = Math.max(1, width - Frame.PAD - x - legendSpace - reach)
  const bottom = flip ? valueTicks(plotWidth, 80) : placeTicks(plotWidth)
  if (legendSpace + reach === 0) plotWidth = Math.max(1, plotWidth - bottom.reduce((over, tick) => Math.max(over, tick.at * plotWidth + (tick.words?.width ?? 0) / 2 - plotWidth), 0))

  return {
    width,
    height,
    title: heading,
    coord: Coord.cartesian({ x, y: top, width: plotWidth, height: plotHeight }, flip),
    flip,
    up,
    places,
    band: band !== undefined,
    inset,
    ranged,
    left,
    bottom,
    wrap,
    titles: { left: leftTitle, bottom: bottomTitle },
    bars,
    written: spec.written,
    small,
    tiny,
    measure,
    legend: { legend, at: { x: x + plotWidth + reach + Frame.BESIDE, y: top + Math.max(0, (plotHeight - legend.height) / 2) } }
  }
}

/** Where the `index`th of `count` values is along the places, from 0 to 1: its category's middle, or its share of the way across the inset range. */
export const along = (plot: Plot, index: number, count: number): number =>
  plot.band ? Scale.middle(plot.places, index) : plot.inset + (count > 1 ? index / (count - 1) : plot.ranged ? 0 : 0.5) * (1 - 2 * plot.inset)

/** Where a value is up the plot's scale, from 0 at its start to 1 at its end. */
export const up = (plot: Plot, value: number): number => Scale.at(plot.up, value)

/** Where the bars stand, up the plot from 0 to 1: at 0, held inside the plot. */
export const base = (plot: Plot): number => Math.min(Math.max(up(plot, 0), 0), 1)

/** A line through points, in the axes' tone, or a gridline's. */
const line = (id: string, role: string, of: Of, points: ReadonlyArray<Point>, stroke: "line" | "line-faint" = "line"): Mark => ({ id, role, of, shape: Path.line(points), fill: "none", stroke })

/**
 * The frame's marks: its title, the plot's gridlines at its value ticks, its axes, the base its bars stand on where
 * there are bars and it's inside the plot, each tick on the left and along the bottom with its words, each axis's
 * title, beside or under the plot, and the legend's rows that fit above the picture's foot.
 */
export const marks = (plot: Plot): ReadonlyArray<Mark> => {
  const { x: left, y: top, width, height } = plot.coord.box
  const bottom = top + height
  const style = { measure: plot.measure, size: plot.small }
  const turned = (axis: "x" | "y"): string => (plot.flip === (axis === "x") ? "xAxis" : "yAxis")
  const standing = plot.bars > 0 ? base(plot) : 0
  return [
    ...Frame.marks(plot.title, plot.width),
    ...(plot.flip ? plot.bottom : plot.left).map((tick, index) => line(`grid:${index}`, "grid", ["yAxis"], Coord.rule(plot.coord, tick.at), "line-faint")),
    line("axis:left", "axis", [turned("x")], [{ x: left, y: top }, { x: left, y: bottom }]),
    line("axis:bottom", "axis", [turned("y")], [{ x: left, y: bottom }, { x: left + width, y: bottom }]),
    ...(standing > 0 && standing < 1 ? [line("axis:base", "axis", ["yAxis"], Coord.rule(plot.coord, standing))] : []),
    ...plot.left.flatMap((tick, index) => {
      const at = plot.flip ? top + tick.at * height : bottom - tick.at * height
      const words = tick.words === undefined ? [] : [Text.mark(`label:left:${tick.name ?? index}`, "axis-label", tick.of, Text.words(tick.text, { ...style, align: "end", width: plot.flip ? plot.wrap : 4000 }), { x: left - TICK - 6, middle: at, round: false, fill: "muted" })]
      return [line(`tick:left:${tick.name ?? index}`, "tick", tick.of, [{ x: left, y: at }, { x: left - TICK, y: at }]), ...words]
    }),
    ...plot.bottom.flatMap((tick, index) => {
      const at = left + tick.at * width
      const words = tick.words === undefined ? [] : [Text.mark(`label:bottom:${tick.name ?? index}`, "axis-label", tick.of, Text.words(tick.text, { ...style, width: plot.flip ? 4000 : plot.wrap }), { x: at, middle: bottom + TICK + 4 + tick.words.height / 2, round: false, fill: "muted" })]
      return [line(`tick:bottom:${tick.name ?? index}`, "tick", tick.of, [{ x: at, y: bottom }, { x: at, y: bottom + TICK }]), ...words]
    }),
    ...(plot.titles.left === undefined ? [] : [Text.mark("title:left", "axis-title", [turned("x"), "title"], plot.titles.left.words, { x: Frame.PAD + plot.titles.left.words.height / 2, middle: top + height / 2, round: false, turn: -90 })]),
    ...(plot.titles.bottom === undefined ? [] : [Text.mark("title:bottom", "axis-title", [turned("y"), "title"], plot.titles.bottom.words, { x: left + width / 2, middle: plot.height - Frame.PAD - plot.titles.bottom.words.height / 2, round: false })]),
    ...Legend.marks(plot.legend.legend, plot.legend.at.x, plot.legend.at.y, plot.height)
  ]
}
