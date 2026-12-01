/**
 * One route for words: words set at a style and fitted to their room, and words as a mark of their own, placed by
 * an anchor. The types lay their words out and place them through it, so no two types fit or place words their own
 * way, and none writes a mark of words by hand.
 */
import * as Label from "../../text/Label.ts"
import type { Align, Link, Mark, Of, Role, Tone, Words } from "../../model/Mark.ts"
import { r } from "../../model/Mark.ts"
import * as Parts from "../picture/Parts.ts"
import type * as Measure from "../text/Measure.ts"

/**
 * What words wider than their room do: wrap onto more lines, or end in an ellipsis on as many lines as `lines`
 * allows; or first shrink, a step at a time down to the least size, and only there wrap or end in an ellipsis.
 */
export type Fit = "wrap" | "ellipsis" | "shrink-wrap" | "shrink-ellipsis"

/** How words are set, and the room they fit in. Words given no `width` are set as they break, however wide. */
export type Style = Readonly<{
  /** The size, `Label.SIZE` where it's left out. */
  size?: number | undefined
  weight?: number | undefined
  mono?: boolean | undefined
  align?: Align | undefined
  measure?: Measure.Measure | undefined
  /** The icons the words name, drawn as `Label.layout` draws them. */
  icons?: Label.Icons | undefined
  /** The text read plain, a `<br>` or a line break its only markup, as `Parts.plain` reads a journey's label. */
  plain?: boolean | undefined
  /** The room across, in pixels. */
  width?: number | undefined
  /** What words wider than `width` do: they wrap where it's left out. */
  fit?: Fit | undefined
  /** The least size a shrink goes down to: the size itself where it's left out, so the words don't shrink. */
  least?: number | undefined
  /** How far a shrink steps down each time: half a pixel where it's left out. */
  step?: number | undefined
  /** The most lines words that shrink or end in an ellipsis take: one where it's left out. */
  lines?: number | undefined
}>

/** A style whose words always come out: set as they are, wrapped, or shrunk and then wrapped. */
export type Whole = Style & Readonly<{ fit?: "wrap" | "shrink-wrap" | undefined }>

/**
 * The words set at a style and fitted to its `width` by its `fit`. Words that end in an ellipsis are the longest start
 * of them that fits with the ellipsis after it, and nothing where not one character does.
 */
export function words(text: string, style?: Whole): Words
export function words(text: string, style: Style): Words | undefined
export function words(text: string, style: Style = {}): Words | undefined {
  const size = style.size ?? Label.SIZE
  const set = (said: string, at: number, maxWidth: number | undefined): Words =>
    Label.layout(style.plain === true ? Parts.plain(said) : said, { size: at, weight: style.weight, mono: style.mono, align: style.align, measure: style.measure, icons: style.icons, maxWidth })
  const fit = style.fit ?? "wrap"
  if (style.width === undefined || fit === "wrap") return set(text, size, style.width)
  const room = Math.max(1, style.width)
  const lines = style.lines ?? 1
  // Words on one line are measured whole, as they are drawn, since a word set whole can be a little wider than its
  // pieces are when the room splits it. Words on more lines are wrapped at the room.
  const tried = (said: string, at: number): Words | undefined => {
    const laid = set(said, at, lines === 1 ? undefined : room)
    return laid.lines.length <= lines && laid.width <= room ? laid : undefined
  }
  const least = fit === "ellipsis" ? size : Math.min(size, style.least ?? size)
  const step = style.step ?? 0.5
  for (let at = size; at >= least; at -= step) {
    const whole = tried(text, at)
    if (whole !== undefined) return whole
  }
  if (fit === "shrink-wrap") return set(text, least, room)
  // The longest start that fits with the ellipsis, found by halves, as a longer start is never narrower.
  const chars = Array.from(text)
  const cut = (count: number): string => `${chars.slice(0, count).join("").trimEnd()}…`
  let low = 0
  let high = chars.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (tried(cut(mid), least) === undefined) high = mid - 1
    else low = mid
  }
  return low === 0 ? undefined : tried(cut(low), least)
}

/** The widest of several texts, each set at the style on one line, or as the style's width wraps it. */
export const widest = (texts: ReadonlyArray<string>, style?: Whole): number => texts.reduce((most, text) => Math.max(most, words(text, style).width), 0)

/**
 * Where a words mark goes and what it carries beside its words. `x` is its box's start, middle or end, by `align` or
 * the words' own align, and `top` or `middle` its box's top or middle down. The rest are the mark's own fields, each
 * written only where it's given.
 */
export type Place = Readonly<
  {
    x: number
    /** Which of the box's sides `x` is: the words' own align where it's left out. */
    align?: Align | undefined
    /** The box's numbers each rounded to a tenth of a pixel, as a mark is written, unless this is false. */
    round?: boolean | undefined
    /** A turn in degrees, clockwise, about the anchor. */
    turn?: number | undefined
    /** The box's least width and height, for something a finger presses: the words stay in its middle down. */
    least?: number | undefined
    /** The data row the words are of, as `Mark.row` names it. */
    row?: string | undefined
    kind?: string | undefined
    fill?: Tone | "none" | undefined
    ink?: Tone | undefined
    title?: string | undefined
    link?: Link | undefined
    press?: boolean | undefined
  } & ({ top: number; middle?: undefined } | { middle: number; top?: undefined })
>

/** Words as a mark of their own, in a box of their size placed by its anchor. */
export const mark = (id: string, role: Role, of: Of, words: Words, place: Place): Mark => {
  const width = Math.max(words.width, place.least ?? 0)
  const height = Math.max(words.height, place.least ?? 0)
  const align = place.align ?? words.align
  const left = align === "start" ? place.x : align === "end" ? place.x - width : place.x - width / 2
  const y = place.top === undefined ? place.middle : place.top
  const top = place.top === undefined ? place.middle - height / 2 : place.top - (height - words.height) / 2
  const kept = place.round === false ? (value: number): number => value : r
  return {
    id,
    role,
    of,
    ...(place.row === undefined ? {} : { row: place.row }),
    ...(place.kind === undefined ? {} : { kind: place.kind }),
    shape: { type: "text", x: kept(left), y: kept(top), width: kept(width), height: kept(height) },
    words,
    ...(place.fill === undefined ? {} : { fill: place.fill }),
    ...(place.ink === undefined ? {} : { ink: place.ink }),
    ...(place.link === undefined ? {} : { link: place.link }),
    ...(place.press === true ? { press: true } : {}),
    ...(place.title === undefined ? {} : { title: place.title }),
    ...(place.turn === undefined ? {} : { turn: { angle: place.turn, x: place.x, y } })
  }
}
