/**
 * What an actor knows of where it acts, as `Page` shares it with its implementation: the parts of a page (each a box,
 * maybe an outline and the words inside it) and the surfaces that can be stood on, read once and handed to every seam
 * a plan calls. A host reads its page into a `Snapshot`; `Page` re-exports these.
 */
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as Stream from "effect/Stream"

/** A part of the page, in its own words: `copy`, `tab:Schedule`, `42`, or a board's `flow#nodes/review`. */
export const Part = /*#__PURE__*/ Schema.String.annotate({
  description: "A part of the page in its own words: copy, tab:Schedule, 42."
})
export type Part = typeof Part.Type

/** A point in the page's space (document px for a web page). */
export const Point = /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({
  identifier: "Point"
})
export type Point = typeof Point.Type

/** A box in the page's space. */
export const Box = /*#__PURE__*/ Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite
}).annotate({ identifier: "Box" })
export type Box = typeof Box.Type

/** A word of a part's text and its box: what a line of code is walked along by. */
export const Word = /*#__PURE__*/ Schema.Struct({ text: Schema.String, box: Box })
export type Word = typeof Word.Type

/** One part as read: its box, the words inside it, and its outline when it is not its box (a drawn line). */
export const Shape = /*#__PURE__*/ Schema.Struct({
  box: Box,
  words: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Word)),
  /** An outline's points, flat (`x, y, x, y…`), when the part is a line or a shape other than its box. */
  outline: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.Finite)),
  /** Whether the outline is closed. */
  closed: /*#__PURE__*/ Schema.optionalKey(Schema.Boolean),
  /** How the part names itself to a reader: its label or its text. */
  label: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}).annotate({ identifier: "Shape" })
export type Shape = typeof Shape.Type

/** What can be stood on: a part's top edge, or a line of its text, from its left end to its right. */
export const Surface = /*#__PURE__*/ Schema.Struct({ part: Part, from: Point, to: Point }).annotate({
  identifier: "Surface"
})
export type Surface = typeof Surface.Type

/** A page as read at one moment: its parts by id, what can be stood on, and the view the reader had then. */
export const Snapshot = /*#__PURE__*/ Schema.Struct({
  parts: /*#__PURE__*/ Schema.HashMap(Part, Shape),
  surfaces: /*#__PURE__*/ Schema.Array(Surface),
  /** The part of the page on screen when it was read (a web page's viewport, in document px). */
  view: Box
}).annotate({ identifier: "Snapshot" })
export type Snapshot = typeof Snapshot.Type

/** A host could not read its page. */
export class PageError
  extends /*#__PURE__*/ Schema.TaggedError<PageError, { readonly "~effect-diagram/motion/PageError": unique symbol }>()(
    "PageError",
    {
      reason: Schema.String
    }
  )
{
  override get message(): string {
    return this.reason
  }
}

/**
 * What an actor knows of where it acts: the latest reading of the page, and a new one on each load, resize, end of a
 * scroll or change, never per frame. A host provides it; a plan reads it once.
 */
export class Page extends /*#__PURE__*/ Context.Service<Page, {
  readonly now: Effect.Effect<Snapshot>
  readonly changes: Stream.Stream<Snapshot, PageError>
}>()("effect-diagram/Page/Page") {}
