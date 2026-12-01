/**
 * A chart type from its parts, wired once: its title, the model's or a fallback, its check and its words, its forms by
 * room, and its stages, the instances of its rows, its layout, its pieces and the layers they draw in, which its own
 * `draw` runs with no look as a figure's stages run with one, so `type.draw(model)` is the figure of the type with
 * nothing set. What every chart's layout reads it reads here: the sizes of its words, its rows a rule doesn't hide, its
 * guides with the chart's own where the look gives none, its title set, and the words a guide's template says of a row.
 * A chart lays its body out in its own coordinates and `frame` places it, with its title, its legend at its side, where
 * it has one, and its notes at its anchors, so no chart frames itself, and `guides` draws them, so no chart draws its
 * own. The room moves its legend only as a form: a chart with a legend is drawn with it beside, then below (`LEGEND`).
 */
import { Predicate } from "effect"
import * as Type from "../../draw/Type.ts"
import type * as Channel from "../../model/Channel.ts"
import type * as Guide from "../../model/Guide.ts"
import type { Box, Mark, Of, Point, Role, Tone, Words } from "../../model/Mark.ts"
import type { Instance, Path } from "../../model/Part.ts"
import type * as Problem from "../../model/Problem.ts"
import type * as Forming from "../draw/Forming.ts"
import * as Pieces from "../draw/Pieces.ts"
import type * as Measure from "../text/Measure.ts"
import * as Prose from "../text/Prose.ts"
import * as Fit from "./Fit.ts"
import * as Frame from "./Frame.ts"
import * as Legend from "./Legend.ts"
import * as Text from "./Text.ts"

/** What a chart's model gives its title by: its title, and the words a screen reader takes in its place. */
export type Titled = Readonly<{ title?: string | undefined; accTitle?: string | undefined }>

/**
 * A chart: its name, the title it takes where its model gives none, its check and its words, its stages, and its
 * forms by room, the one that fits itself to the room (`Fit.FORMS`) where it gives none.
 */
export type Spec<Model, Parts extends Type.Places> = Type.Stages<Model, Parts> &
  Readonly<{
    name: string
    fallback: string
    check: (model: Model) => ReadonlyArray<Problem.Problem>
    describe: (model: Model) => string
    forms?: ReadonlyArray<Forming.Form> | undefined
  }>

/**
 * A chart's forms where it draws a legend beside its body: the legend where the model and the look put it, beside the
 * body unless they say otherwise, and then below the body, which a room too narrow for the first takes, as the first
 * that fits it or the narrower where neither does.
 *
 * NOTE: the other way was these forms only where the model's legend sits left or right, and one form elsewhere. Then
 * a look that moves a pie's legend from above it to its right would keep it there in a room too narrow for it. A form
 * that moves nothing is never narrower than the first, so it's never drawn: to take it, give `forms` from the model.
 */
export const LEGEND: ReadonlyArray<Forming.Form> = [{ name: "beside", set: {} }, { name: "below", set: { guides: { legend: { at: "below" } } } }]

/**
 * The chart as a type: titled by its model's `accTitle` or `title`, or else its fallback, and drawn as its stages draw
 * it with no look of a figure's, its instances laid out with no rule, by the draw's layout options and the guides of
 * the form `Type.make`'s draw draws it in, and drawn by its pieces in its layers.
 *
 * NOTE: the other way was the whole of the form's look, its rules too, run here as a figure's stages run them. Then a
 * chart's chunk would hold the rules' run, which only a figure needs. To take it, resolve the form's rules over the
 * instances here and paint the picture with them, as internal/draw/Stages.ts does.
 */
export const type = <Model extends Titled, Parts extends Type.Places>({ name, fallback, check, describe, forms = Fit.FORMS, ...stages }: Spec<Model, Parts>): Type.Type<Model, Parts> => {
  const chart: Type.Type<Model, Parts> = Type.make<Model, Parts>({
    name,
    check,
    describe,
    stages,
    forms: () => forms,
    title: (model) => Prose.titleOf(fallback, model.accTitle, model.title),
    draw: (model, draw = {}) => {
      const instances = stages.instances(model)
      const layout = instances.map(() => ({}))
      const guides = draw.forms?.find((form) => form.name === draw.form)?.set.guides ?? {}
      return Pieces.draw(chart, model, stages.layout(model, { instances, layout, options: draw.layout ?? {}, guides, draw }), instances, layout, stages.pieces)
    }
  })
  return chart
}

/** An instance of a part at a path, keyed by its key, or by its path where it has none, with its fields. */
export const instance = (part: string, of: Path, fields: object, key?: string): Instance => ({
  part,
  key: key ?? of.join("."),
  of,
  fields: Object.fromEntries(Object.entries(fields).filter((field): field is [string, string | number | boolean] => Predicate.isString(field[1]) || Predicate.isBoolean(field[1]) || Number.isFinite(field[1])))
})

/** The diagram's instance, first of a chart's, with the model's own words, numbers and truth values as its fields. */
export const diagram = (model: object): Instance => instance("diagram", [], model, "diagram")

/** The sizes a chart's words are set at: the draw's, the small size of its legend and labels, and the tiny one of its values. */
export type Sizes = Readonly<{ size: number; small: number; tiny: number; measure: Measure.Measure | undefined }>

/** The sizes of a chart's words, from the draw's size, `Frame.SIZE` where it gives none. */
export const sizes = (draw: Type.Drawing): Sizes => {
  const size = draw.size ?? Frame.SIZE
  return { size, small: Math.round(size * 0.875), tiny: Math.round(size * 0.75), measure: draw.measure }
}

/** A layout option the look gives as a number, or undefined. */
export const number = (option: unknown): number | undefined => (typeof option === "number" ? option : undefined)

/** A guide as the look gives it over the chart's own, and whether it's drawn: unless the look says `shown: false`. */
export const guide = <G extends Readonly<{ shown?: boolean | undefined }>>(given: G | undefined, own: Required<Omit<G, "shown">>): Required<Omit<G, "shown">> & Readonly<{ shown: boolean }> => ({
  ...own,
  ...given,
  shown: given?.shown !== false
})

/** Words from a template: each `{field}` in it the row's field of that name, and one the row has none of as it's written. */
export const say = (template: string, fields: Readonly<Record<string, string>>): string => template.replace(/\{(\w+)\}/g, (whole, name: string) => fields[name] ?? whole)

/** A row: an instance of a part a rule doesn't hide, its place among the instances, and what the rules set on it. */
export type Row = Instance & Readonly<{ index: number; set: Channel.Layout }>

/** The instances of a part a rule doesn't hide, in the instances' order, a look's sort's. */
export const rows = ({ instances, layout }: Type.Laying, part: string): ReadonlyArray<Row> =>
  instances.flatMap((instance, index) => (instance.part === part && layout[index]?.hidden !== true ? [{ ...instance, index, set: layout[index] ?? {} }] : []))

/** The title's words: the look's in place of the model's, or none where the look hides the title. */
export const titled = ({ guides }: Type.Laying, title: string | undefined): string | undefined => (guides.title?.shown === false ? undefined : (guides.title?.words ?? title))

/** The title set at the chart's size, its words as `titled` gives them, wrapped across `width` where it's given. */
export const heading = (laying: Type.Laying, title: string | undefined, width?: number): Frame.Title | undefined => {
  const { size, measure } = sizes(laying.draw)
  return Frame.title(titled(laying, title), { size, measure, width })
}

/** A legend's entry as a chart gives it: its key, the row it stands for and the field its words are of, what the legend's template may say of it, its tone, and its swatch where it isn't a box. */
export type Entry = Readonly<{ key: string; of: Of; field: string; said: Readonly<Record<string, string>>; tone: Tone; swatch?: Legend.Entry["swatch"] }>

/**
 * What a chart frames: its body's box and the points a note can name, in its own coordinates, its legend as its guide
 * and the look give it, with its entries, the room between the body and the legend beside it and under it, and the
 * point of the body the legend's middle lines up with, the box's middle where it's left out; a chart with no legend
 * leaves those out. A chart that sizes itself gives the picture's size, which the frame keeps.
 */
export type Body = Readonly<{
  box: Box
  anchors: Readonly<Record<string, Point>>
  legend?: Readonly<{ shown: boolean; at: Frame.Side; words: string }> | undefined
  entries?: ReadonlyArray<Entry> | undefined
  gaps?: Readonly<{ beside: number; under: number }> | undefined
  middle?: Point | undefined
  size?: Frame.Size | undefined
}>

/** A chart framed: the picture's size, where its own coordinates' middle is drawn, its anchors in the picture, and its guides placed. */
export type Framed = Readonly<{ width: number; height: number; origin: Point; anchors: Readonly<Record<string, Point>>; guides: Guides }>

/**
 * The body framed under the chart's title as `heading` sets it, with its legend at the side asked for, whatever the
 * room, lined up with the point the chart names, and the look's notes at the anchors the chart names. A room too
 * narrow for a legend beside the body takes the chart's form with it below (`LEGEND`).
 */
export const frame = (title: Frame.Title | undefined, laying: Type.Laying, body: Body): Framed => {
  const { guides, draw } = laying
  const { size, small, measure } = sizes(draw)
  const { legend = { shown: false, at: "right", words: "" }, box, gaps = { beside: 0, under: 0 } } = body
  const key = legend.shown ? Legend.make((body.entries ?? []).map(({ said, ...entry }) => ({ ...entry, text: say(legend.words, said) })), { size: small, measure }) : Legend.NONE
  const side = legend.at
  const middle = body.middle === undefined ? undefined : { x: body.middle.x - box.x, y: body.middle.y - box.y }
  const placed = Frame.place(title, box, key, side, side === "above" || side === "below" ? gaps.under : gaps.beside, middle)
  const [origin, { width, height }] = [{ x: placed.body.x - box.x, y: placed.body.y - box.y }, body.size ?? placed]
  const anchors = Object.fromEntries(Object.entries(body.anchors).map(([name, point]) => [name, { x: origin.x + point.x, y: origin.y + point.y }]))
  return { width, height, origin, anchors, guides: { width, title, legend: { legend: key, at: placed.guide }, notes: notes(guides.notes, anchors, { size, measure }) } }
}

/** A chart's placement: the picture's size and the anchors it names, the diagram's place, and each row's place by its index. */
export const placement = ({ instances }: Type.Laying, { width, height, anchors }: Pick<Type.Placement, "width" | "height" | "anchors">, diagram: unknown, places: ReadonlyArray<readonly [number, unknown]>): Type.Placement => {
  const at = new Map(places)
  return { width, height, anchors, places: instances.map((instance, index) => (instance.part === "diagram" ? diagram : at.get(index))) }
}

/** Words placed as a guide or a piece places them: their mark's id, role and part, the row they're of, their middle, and their turn about it in degrees. */
export type Label = Readonly<{ id: string; role: Role; of: Of; row?: string | undefined; words: Words; at: Point; fill?: Tone | undefined; turn?: number | undefined }>

/** A chart's guides as its frame places them: the picture's width, its title, its legend at its top left, and its notes. */
export type Guides = Readonly<{ width: number; title?: Frame.Title | undefined; legend?: Readonly<{ legend: Legend.Legend; at: Point }> | undefined; notes?: ReadonlyArray<Label> | undefined }>

/**
 * The notes at anchors the layout names, each set bold at the chart's size with its middle on its anchor. A note at a
 * selector, or at an anchor the layout doesn't name, isn't drawn yet.
 */
const notes = (notes: Guide.Guides["notes"], anchors: Readonly<Record<string, Point>>, style: Text.Whole): ReadonlyArray<Label> =>
  (notes ?? []).flatMap((note, index) => {
    const at = Predicate.hasProperty(note.at, "anchor") ? anchors[String(note.at.anchor)] : undefined
    return at === undefined ? [] : [{ id: `note:${index}`, role: "note", of: ["notes", index], words: Text.words(note.words, { ...style, weight: 600, align: "middle" }), at }]
  })

/** Placed words as their mark, their middle at their point. */
export const text = (label: Label): Mark => Text.mark(label.id, label.role, label.of, label.words, { x: label.at.x, middle: label.at.y, round: false, row: label.row, fill: label.fill, turn: label.turn })

/** The guides' marks: the title, the legend's rows and the notes. */
export const guides = (place: Guides): ReadonlyArray<Mark> => [
  ...Frame.marks(place.title, place.width),
  ...(place.legend === undefined ? [] : Legend.marks(place.legend.legend, place.legend.at.x, place.legend.at.y)),
  ...(place.notes ?? []).map(text)
]

/** The least box that holds every box given whose numbers are all numbers. */
export const span = (boxes: ReadonlyArray<Box>): Box => {
  const kept = boxes.filter((box) => Number.isFinite(box.x + box.y + box.width + box.height))
  const x = Math.min(...kept.map((box) => box.x))
  const y = Math.min(...kept.map((box) => box.y))
  return { x, y, width: Math.max(...kept.map((box) => box.x + box.width)) - x, height: Math.max(...kept.map((box) => box.y + box.height)) - y }
}
