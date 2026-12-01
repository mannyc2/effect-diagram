/**
 * The quadrant chart: points placed on a square by two measures from 0 to 1, in four named quadrants, with a
 * label under each axis's two ends. A point may take a radius and colours, its own or from a named class. A preset of
 * `Chart.type`: its rows are its points, placed on the square by their two values, each with its words beside it, and a
 * look sets its title, its points' words and a note at a quadrant, and grows, hides or paints a point.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/quadrant/render.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type * as Mark from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import type * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Chart from "../internal/kit/Chart.ts"
import * as Checks from "../internal/kit/Checks.ts"
import * as Coord from "../internal/kit/Coord.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Place from "../internal/kit/Place.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Ranges from "../internal/types/Ranges.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Unit = Schema.Finite.check(Schema.isBetween(Ranges.UNIT)).annotate({ description: "A number from 0 to 1" })
  const Slid = { [Draggable.draggable]: { least: Ranges.UNIT.minimum, most: Ranges.UNIT.maximum } }
  const Style = Schema.Struct({
    radius: Schema.optionalKey(Schema.Finite.annotate({ description: "The point's radius in pixels. 5 when left out" })),
    color: Schema.optionalKey(Schema.String.annotate({ description: "The point's fill, as a hex code with its #" })),
    strokeColor: Schema.optionalKey(Schema.String.annotate({ description: "The point's outline, as a hex code with its #. Drawn with a strokeWidth" })),
    strokeWidth: Schema.optionalKey(Schema.Finite.annotate({ description: "The outline's width in pixels" }))
  }).annotate({ title: "Style", description: "How a point is drawn" })
  const Point = Schema.Struct({
    label: Schema.String.annotate({ description: "What the point is called, written beside it" }),
    x: Unit.annotate({ description: "How far across, from 0 at the left to 1 at the right", ...Slid }),
    y: Unit.annotate({ description: "How far up, from 0 at the bottom to 1 at the top", ...Slid }),
    class: Schema.optionalKey(Schema.String.annotate({ description: "The name of a style in `classes` that the point takes" })),
    ...Style.fields
  }).annotate({ ...Part.named("point", { key: "label", steps: true }), title: "Point", description: "One thing placed on the chart by two measures" })
  const Ends = Schema.Struct({
    low: Schema.optionalKey(Schema.String.annotate({ description: "What the axis's start, at the left or the bottom, stands for" })),
    high: Schema.optionalKey(Schema.String.annotate({ description: "What the axis's end, at the right or the top, stands for" }))
  })
  const Quarter = Schema.String.annotate(Part.named("quadrant"))
  const Quadrants = Schema.Struct({
    topRight: Schema.optionalKey(Quarter),
    topLeft: Schema.optionalKey(Quarter),
    bottomLeft: Schema.optionalKey(Quarter),
    bottomRight: Schema.optionalKey(Quarter)
  }).annotate({ description: "The name of each quarter of the chart" })
  return Schema.Struct({
    ...Common.ChartAcc,
    xAxis: Schema.optionalKey(Ends.annotate({ ...Part.named("axis"), description: "What the axis across measures, at its left and right ends" })),
    yAxis: Schema.optionalKey(Ends.annotate({ ...Part.named("axis"), description: "What the axis up measures, at its bottom and top ends" })),
    quadrants: Schema.optionalKey(Quadrants),
    points: Schema.Array(Point),
    classes: Schema.optionalKey(Schema.Record(Schema.String, Style).annotate({ description: "Styles points share, by name" })),
    width: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's width in pixels. 500 when left out" })),
    height: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's height in pixels. 500 when left out" }))
  }).annotate({ title: "Quadrant chart", description: "Points placed on a square by two measures, in four named quadrants" })
})()
export type Model = typeof Model.Type

/**
 * How a point is drawn. Colours are hex, with the `#`; the stroke's width is in pixels.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Style = NonNullable<Model["classes"]>[string]

/**
 * One thing placed on the chart by two measures from 0 to 1, with its label, its style and the class it takes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Point = Model["points"][number]

/**
 * What an axis's two ends stand for: the start at the left or the bottom, and the end at the right or the top.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Ends = NonNullable<Model["xAxis"]>

/**
 * The name of each quarter of the chart.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Quadrants = NonNullable<Model["quadrants"]>

/**
 * The four quarters in Mermaid's order, from its quadrant-1 at the top right, then top left, bottom left and bottom
 * right.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const QUADRANTS = ["topRight", "topLeft", "bottomLeft", "bottomRight"] as const

/**
 * A quadrant chart from its model, as it is, so the type checker holds it to the model's fields.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Model): Model => spec

const GAP = 4
/** The room between an axis's words and the square, and between a quadrant's name and its tile's top. */
const SPACE = 5

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const { minimum, maximum } = Ranges.UNIT
  return [
    ...Checks.rows(
      model.points,
      (point, index) => (["x", "y"] as const).flatMap((axis) => Checks.between(point[axis], Ranges.UNIT, (value) => ({ code: "quadrant-range", path: ["points", index, axis], what: `"${point.label}" is at ${axis} = ${value}`, why: `A point can only be placed from ${minimum} to ${maximum} across and up, so this one has no place`, fix: `Give it a value from ${minimum} to ${maximum}`, change: Problem.set(["points", index, axis], Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : 0))) }))),
      (point, index) => Checks.when(point.class !== undefined && model.classes?.[point.class] === undefined, () => {
        const name = point.class ?? ""
        const near = Kit.closest(name, Object.keys(model.classes ?? {}))
        return { code: "quadrant-class", severity: "warning", path: ["points", index, "class"], what: `"${point.label}" takes the class "${name}", which isn't defined`, why: "The point is drawn plain", fix: Option.match(near, { onNone: () => `Define the class "${name}", or give the point another`, onSome: (other) => `Change it to \`"${other}"\`, or define the class "${name}"` }), change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(["points", index, "class"], value))) }
      }),
      (point, index) => Checks.when(point.color !== undefined && !/^#([\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/.test(point.color), () => ({ code: "quadrant-color", path: ["points", index, "color"], what: `"${point.label}" has the colour "${point.color}"`, why: "A colour is a hex code such as #ff3300", fix: "Write it as a hex code" }))
    ),
    ...Checks.when(model.points.length === 0 && model.quadrants === undefined, () => ({ code: "quadrant-empty", severity: "warning", path: "points", what: "The chart has no points", why: "Nothing is placed on it", fix: "Add a point with its two values" }))
  ]
}

const styled = (point: Point, shared: Style | undefined): Readonly<{ radius: number; width: number; style: Readonly<Record<string, string>> }> => {
  const radius = Math.min(point.radius ?? shared?.radius ?? 5, 2000)
  const color = point.color ?? shared?.color
  const strokeColor = point.strokeColor ?? shared?.strokeColor
  const strokeWidth = point.strokeWidth ?? shared?.strokeWidth
  const parts: Array<string> = []
  if (color !== undefined) parts.push(`fill:${color}`)
  if (strokeWidth !== undefined) {
    if (strokeColor !== undefined) parts.push(`stroke:${strokeColor}`)
    parts.push(`stroke-width:${strokeWidth}px`)
  }
  return { radius, width: strokeWidth ?? 0, style: Sanitize.style(parts).style }
}

/**
 * The quadrant chart's places: the diagram's guides, its four quadrants' tiles and the words of the quadrants and the
 * axes; and each point's dot and its words where they're written.
 */
type Places = Readonly<{
  diagram: Chart.Guides & Readonly<{ tiles: ReadonlyArray<Mark.Mark>; words: ReadonlyArray<Chart.Label> }>
  point: Readonly<{ dot: Mark.Mark; label: Chart.Label | undefined }>
}>

/**
 * The square sized to the room under the title, the axes' words beside it and its four quadrants filling it, a gap
 * between them, each named at its top where there are points and in its middle where there are none; the points a
 * rule doesn't hide placed on it by their two values, each as big as a rule grows it, and their words below, above,
 * right or left of them or under their quadrant's name, the first of those inside the square and clear of the gaps,
 * the names, the dots and the words placed before, or in a second round, clear of all but the gaps.
 */
const layout = (model: Model, laying: Type.Laying): Type.Placement => {
  const { size, small, tiny, measure } = Chart.sizes(laying.draw)
  const natural = Math.round(Math.max(100, Math.min(model.width ?? 500, 4000)))
  const width = Math.round(laying.draw.room === undefined ? natural : Math.min(natural, Math.max(280, laying.draw.room)))
  const height = Math.round((Math.max(100, Math.min(model.height ?? 500, 4000)) * width) / natural)
  const side = width - 2 * Frame.PAD
  const heading = Chart.heading(laying, model.title, side)
  const titled = heading?.height ?? 0
  const rows = Chart.rows(laying, "point")
  const set = (text: string | undefined, at: number, across: number): Mark.Words | undefined => (text === undefined || text === "" ? undefined : Text.words(text, { size: at, width: Math.max(across, 40), measure }))
  // An axis's two ends' words, each across half the room where the end is given, the start's drawn across all of it
  // where the end has no words, their thickness and the room they take beside the square.
  const sides = (axis: Ends | undefined, long: number) => {
    const [low, high] = [set(axis?.low, small, axis?.high === undefined ? long : long / 2 - 16), set(axis?.high, small, long / 2 - 16)]
    const thick = Math.max(low?.height ?? 0, high?.height ?? 0)
    return { low, high, drawn: high === undefined ? set(axis?.low, small, long) : low, thick, space: low === undefined && high === undefined ? 0 : thick + SPACE }
  }
  const across = sides(model.xAxis, side)
  const tall = height - 2 * Frame.PAD - titled - across.space
  const up = sides(model.yAxis, tall)
  // The square as a flipped coordinate: a point's place how far down it is from the top, `1 - y`, and its value how far across, `x`.
  // NOTE: the other way is the square unflipped, each point at `Coord.point(coord, point.x, point.y)`. Its y is the same
  // but for its last digit, `top + h - y * h` where Pele wrote `top + (1 - y) * h`, and that digit decides whether words
  // that meet a dot edge to edge overlap it: the corpus's quadrant example 2 drawn at size 16 moves two points' words to
  // another side of their dots, in 4,700 rows of the snapshot. To take it, drop the `true` and swap the point's values.
  const coord = Coord.cartesian({ x: Frame.PAD + up.space, y: Frame.PAD + titled + (rows.length > 0 ? 0 : across.space), width: Math.max(0, side - up.space), height: Math.max(0, tall) }, true)
  const { x: left, y: top, width: w, height: h } = coord.box
  const [tileW, tileH] = [Math.max(0, (w - GAP) / 2), Math.max(0, (h - GAP) / 2)]
  const tiles = QUADRANTS.map((name, k) => {
    const box = { x: k === 0 || k === 3 ? left + w - tileW : left, y: k < 2 ? top : top + h - tileH, width: tileW, height: tileH }
    const words = set(model.quadrants?.[name], size, tileW - 16)
    const at = { x: box.x + tileW / 2, y: rows.length > 0 ? box.y + SPACE + (words?.height ?? 0) / 2 : box.y + tileH / 2 }
    return { name, box, words, at, foot: at.y + (words?.height ?? 0) / 2 }
  })
  const dots = rows.flatMap((row) => {
    const point = model.points[Number(row.of[1])]
    if (point === undefined || !(Checks.within(Ranges.UNIT, point.x) && Checks.within(Ranges.UNIT, point.y))) return []
    const look = styled(point, point.class === undefined ? undefined : model.classes?.[point.class])
    const radius = look.radius * (row.set.grow ?? 1)
    return [{ row, point, look, radius, at: Coord.point(coord, 1 - point.y, point.x), reach: radius + Math.min(look.width, 400) / 2 }]
  })
  // The boxes a point's words keep clear of: the gaps between the quadrants, the quadrants' names, the dots, and the words placed before.
  const taken: Place.Taken | undefined = dots.length > 300 ? undefined : [
    { x: left + tileW, y: top, width: w - 2 * tileW, height: h },
    { x: left, y: top + tileH, width: w, height: h - 2 * tileH },
    ...tiles.map(({ at, words }) => Place.about(at, words ?? { width: 0, height: 0 })),
    ...dots.map(({ at, reach }) => Place.about(at, { width: 2 * reach, height: 2 * reach }))
  ]
  const label = Chart.guide(laying.guides.label, { place: "auto", words: "{label}" })
  const seen = new Map<string, number>()
  const points = dots.map(({ row, point, look, radius, at, reach }) => {
    const again = (seen.get(point.label) ?? 0) + 1
    seen.set(point.label, again)
    const id = `point:${point.label}${again === 1 ? "" : `#${again}`}`
    const words = Text.words(Chart.say(label.words, { label: point.label, x: Prose.num(point.x), y: Prose.num(point.y) }), { size: tiny, width: w, measure })
    const [away, half, head] = [reach + SPACE, words.height / 2, tiles[point.x < 0.5 ? (point.y > 0.5 ? 1 : 2) : point.y > 0.5 ? 0 : 3]]
    const spots = [
      { x: at.x, y: at.y + away + half, slide: 0 }, { x: at.x, y: at.y - away - half, slide: 0 }, { x: at.x + away + words.width / 2, y: at.y }, { x: at.x - away - words.width / 2, y: at.y },
      { x: at.x, y: Math.max(at.y + away, (head?.foot ?? 0) + SPACE) + half, slide: Math.min(away, Math.max(0, (tileW - words.width) / 2)) }
    ] as const
    const dot: Mark.Mark = { id, role: "point", of: row.of, row: point.label, ...(point.class === undefined ? {} : { kind: point.class }), shape: { type: "ellipse", cx: at.x, cy: at.y, rx: radius, ry: radius }, fill: Paint.series(0),
      ...(look.width > 0 && point.strokeColor === undefined && model.classes?.[point.class ?? ""]?.strokeColor === undefined ? { stroke: Paint.series(0) } : {}), ...(Object.keys(look.style).length === 0 ? {} : { style: look.style }), title: `${Label.decode(point.label)}: ${Prose.num(point.x)}, ${Prose.num(point.y)}` }
    return [row.index, { dot, label: label.shown ? { id: `${id}:label`, role: "point-label", of: [...row.of, "label"], row: point.label, words, at: Place.first(spots, words, coord.box, taken, [0, 2]) } : undefined }] as const
  })
  // An axis's ends' words, each where it's drawn, turned as the axis is.
  const ends = (axis: ReturnType<typeof sides>, name: "xAxis" | "yAxis", low: Mark.Point, high: Mark.Point, turn?: number): ReadonlyArray<Chart.Label> =>
    ([["low", axis.drawn, low], ["high", axis.high, high]] as const).flatMap(([end, words, at]) => (words === undefined ? [] : [{ id: `${name.charAt(0)}-axis:${end}`, role: "axis", of: [name, end], words, at, fill: "muted", turn } as const]))
  const [ay, ax] = [rows.length > 0 ? top + h + SPACE + across.thick / 2 : top - SPACE - across.thick / 2, left - SPACE - up.thick / 2]
  const { origin: _, ...framed } = Chart.frame(heading, laying, {
    box: { x: Frame.PAD, y: Frame.PAD + titled, width: side, height: Math.max(0, height - 2 * Frame.PAD - titled) },
    anchors: Object.fromEntries(tiles.map(({ name, box }) => [name, { x: box.x + box.width / 2, y: box.y + box.height / 2 }])),
    size: { width, height }
  })
  return Chart.placement(laying, framed, {
    ...framed.guides,
    tiles: tiles.map(({ name, box }) => ({ id: `quadrant:${name}`, role: "quadrant", of: ["quadrants", name], shape: { type: "box", ...box, radius: 4 }, fill: "raised", stroke: "frame-line" })),
    words: [
      ...tiles.flatMap(({ name, words, at }) => (words === undefined ? [] : [{ id: `quadrant:${name}:label`, role: "quadrant-label", of: ["quadrants", name], words, at } as const])),
      ...ends(across, "xAxis", { x: across.high === undefined ? left + (across.low?.width ?? 0) / 2 : left + w / 4, y: ay }, { x: left + (w * 3) / 4, y: ay }),
      ...ends(up, "yAxis", { x: ax, y: up.high === undefined ? top + h - (up.low?.width ?? 0) / 2 : top + (h * 3) / 4 }, { x: ax, y: top + h / 4 }, -90)
    ]
  }, points)
}

const describe = (model: Model): string => {
  const ends = (name: string, axis: Ends | undefined): string =>
    axis === undefined ? "" : `${name} runs from ${Label.decode(axis.low ?? "low")} to ${Label.decode(axis.high ?? "high")}. `
  const names: ReadonlyArray<readonly [string, string | undefined]> = [
    ["Top right", model.quadrants?.topRight],
    ["Top left", model.quadrants?.topLeft],
    ["Bottom left", model.quadrants?.bottomLeft],
    ["Bottom right", model.quadrants?.bottomRight]
  ]
  const named = names.filter(([, text]) => text !== undefined && !Label.blank(text))
  // The quadrants' names are a table with a blank line after it, as a paragraph is, whether points follow or not.
  return Prose.doc({
    title: Prose.titleOf("Quadrant chart", model.title),
    about: model.accDescr,
    paragraphs: [
      `A quadrant chart of ${Kit.plural(model.points.length, "point")}. ${ends("Across", model.xAxis)}${ends("Up", model.yAxis)}`.trim(),
      named.length > 0 && Kit.table(["Quadrant", "Name"], named.map(([place, text]) => [place, Label.decode(text ?? "")]))
    ],
    lists: [model.points.length > 0 && Kit.table(["Point", "Across", "Up", "Quadrant"], model.points.map((point) => [Label.decode(point.label), Prose.num(point.x), Prose.num(point.y), quadrantOf(point)]))]
  })
}

const quadrantOf = (point: Point): string => `${point.y >= 0.5 ? "top" : "bottom"} ${point.x >= 0.5 ? "right" : "left"}`

/**
 * The quadrant chart as a type: its name, the functions over its model that title, check, draw and describe it, and
 * its stages, its points as its rows, placed on the square of its quadrants and drawn as dots with their words, in its
 * layers.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model, Places> = Chart.type<Model, Places>({
  name: "quadrantChart",
  fallback: "Quadrant chart",
  check,
  describe,
  instances: (model) => [
    Chart.diagram(model),
    ...(["xAxis", "yAxis"] as const).flatMap((name) => (model[name] === undefined ? [] : [Chart.instance("axis", [name], model[name])])),
    ...QUADRANTS.flatMap((name) => (model.quadrants?.[name] === undefined ? [] : [Chart.instance("quadrant", ["quadrants", name], { value: model.quadrants[name] })])),
    ...model.points.map((point, at) => Chart.instance("point", ["points", at], point, point.label))
  ],
  layout,
  pieces: {
    diagram: ({ place: { tiles, words, ...guides } }) => [...Chart.guides(guides), ...tiles, ...words.map(Chart.text)],
    point: ({ place }) => [place.dot, ...(place.label === undefined ? [] : [Chart.text(place.label)])]
  },
  layers: [["title"], ["quadrant"], ["quadrant-label"], ["axis"], ["point"], ["point-label"], ["note"]]
})
