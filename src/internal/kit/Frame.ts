/**
 * One frame for a picture: its title, set one way and centred over the picture, the gap between the title and the
 * body under it, and a guide beside, above or below the body, such as a chart's legend. The types that draw a title set
 * it and place it here, so no two set a title, space it or place a guide by the body their own way.
 */
import type * as Label from "../../text/Label.ts"
import { type Mark, type Point, r, type Words } from "../../model/Mark.ts"
import type * as Measure from "../text/Measure.ts"
import * as Text from "./Text.ts"

/** The room between the picture's edges and what it draws, on every side, in pixels. */
export const PAD = 8

/** The title's size where the drawing gives none, as the diagram's own words are. */
export const SIZE = 14

/** The title's weight. */
export const WEIGHT = 600

/** The room between the title and the body under it, in pixels. */
export const GAP = 12

/** The room between the body and a guide beside, above or below it, in pixels. */
export const BESIDE = 24

/** A title set: its words, and how far down the body starts under it, the words and the gap. */
export type Title = Readonly<{ words: Words; height: number }>

/** How a title is set: at the drawing's size, wrapped in a room, read as its type's grammar reads a label. */
export type Options = Readonly<{
  /** The drawing's size, `SIZE` where it's left out. */
  size?: number | undefined
  measure?: Measure.Measure | undefined
  /** The room across it wraps in: it's set on one line where it's left out. */
  width?: number | undefined
  /** The title read plain, a `<br>` or a line break its only markup, as Mermaid's journey reads one. */
  plain?: boolean | undefined
  icons?: Label.Icons | undefined
}>

/** The title set bold at the drawing's size, or none where there's no title. */
export const title = (text: string | undefined, options: Options = {}): Title | undefined =>
  text === undefined || text === ""
    ? undefined
    : of(Text.words(text, { size: options.size ?? SIZE, weight: WEIGHT, measure: options.measure, width: options.width, plain: options.plain, icons: options.icons }))

/**
 * A title of words its type set itself, at `SIZE` and `WEIGHT`, where its grammar reads a title as `title` reads none:
 * a railroad diagram's says a character code as written, and a gantt chart's a break.
 */
export const of = (words: Words): Title => ({ words, height: words.height + GAP })

/**
 * The title as its mark, centred over a picture `width` across, its top `top` down, the padding where it's left out;
 * no mark where there's no title.
 */
export const marks = (title: Title | undefined, width: number, top = PAD): ReadonlyArray<Mark> =>
  title === undefined ? [] : [Text.mark("title", "title", ["title"], title.words, { x: width / 2, top })]

/** Where a guide sits by the body: beside it, above or below it, or over its middle. */
export type Side = "right" | "left" | "above" | "below" | "center"

/** A width and a height, in pixels. */
export type Size = Readonly<{ width: number; height: number }>

/** A frame placed: the picture's size, and the top left of its body and of its guide. */
export type Placed = Readonly<{ width: number; height: number; body: Point; guide: Point }>

/**
 * The body and a guide placed in a frame under its title, the padding round them: the guide `gap` from the body at
 * its side, `BESIDE` where it's left out, with its middle along that side at `middle`, a point of the body from its
 * top left, or over it, the body's own middle where it's left out, and the two in the middle under a title wider than
 * they are. A guide of no size takes no room, and one moved off the body's middle takes the room it reaches past it.
 * The picture is as wide as all that rounded to the tenth of a pixel its marks are written at, and then up, so a body
 * fitted to a room isn't a pixel over it by the last digit of its sum.
 */
export const place = (title: Title | undefined, body: Size, guide: Size, side: Side, room = BESIDE, middle?: Point): Placed => {
  const gap = guide.width > 0 && guide.height > 0 ? room : 0
  const across = side === "left" || side === "right"
  const down = side === "above" || side === "below"
  // How far the guide's middle is from the body's, across and down, and how far past the larger of the two that takes it.
  const shift = { x: middle === undefined ? 0 : middle.x - body.width / 2, y: middle === undefined ? 0 : middle.y - body.height / 2 }
  const past = (moved: number, one: number, other: number): number => Math.max(0, Math.abs(moved) - Math.abs(one - other) / 2)
  const width = across ? body.width + gap + guide.width : down ? Math.max(body.width, guide.width) + past(shift.x, body.width, guide.width) : body.width
  const height = across ? Math.max(body.height, guide.height) + past(shift.y, body.height, guide.height) : down ? body.height + gap + guide.height : body.height
  const outer = Math.max(width, title?.words.width ?? 0)
  const left = PAD + (outer - width) / 2
  const top = PAD + (title?.height ?? 0)
  const bodyAt = {
    x: side === "left" ? left + guide.width + gap : down ? left + Math.max(0, (guide.width - body.width) / 2 - shift.x) : left,
    y: side === "above" ? top + guide.height + gap : across ? top + Math.max(0, (guide.height - body.height) / 2 - shift.y) : top
  }
  const x = side === "right" ? left + body.width + gap : side === "left" ? left : bodyAt.x + (body.width - guide.width) / 2 + shift.x
  const y = side === "above" ? top : side === "below" ? top + body.height + gap : bodyAt.y + (body.height - guide.height) / 2 + shift.y
  return { width: Math.ceil(r(outer) + 2 * PAD), height: Math.ceil(top + height + PAD), body: bodyAt, guide: { x, y } }
}
