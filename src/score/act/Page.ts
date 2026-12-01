/**
 * A page as a picture. A page's layout arrives as plain data, the places a reader of the page picked, each a box in
 * the viewport's space and in the document's, with the words in it where they were asked for, and becomes a picture
 * of boxes, so what reads a picture reads a page: a view round a part, a diff of two layouts, the mark under a point,
 * the floor a figure stands on, the SVG. It never reads a DOM, so boxes from a screenshot, a PDF or a native
 * accessibility tree serve as well. The Schema is this package's own of the shape the page's reader declares, and
 * neither imports the other.
 *
 * @since 0.1.0
 */
import { Function, Predicate, Schema } from "effect"
import type { Box, Picture, Point } from "../../model/Mark.ts"
import type * as Mark from "../../model/Mark.ts"
import { Box as BoxSchema, Point as PointSchema } from "../../internal/score/Schemas.ts"
import type { On } from "./Contact.ts"

/**
 * A word or a run of words in a place: its text, and its box in the viewport's space and, where given, the document's.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Words = Schema.Struct({
  text: Schema.String,
  box: BoxSchema.annotate({ description: "In the viewport's CSS pixels" }),
  page: Schema.optional(BoxSchema.annotate({ description: "In the document's CSS pixels" }))
}).annotate({ title: "Words", description: "A word or a run of words in a place, by its box" })

/**
 * A place of a page: its id, the name it was picked by; what it is, as the page's role, accessible name and tag say;
 * its box in the viewport's space and in the document's, where given; and the words in it that were asked for.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Place = Schema.Struct({
  id: Schema.String.annotate({ description: "The name it was picked by" }),
  role: Schema.optional(Schema.String.annotate({ description: "Its role, as button or link" })),
  name: Schema.optional(Schema.String.annotate({ description: "Its accessible name" })),
  tag: Schema.optional(Schema.String.annotate({ description: "Its element's tag" })),
  box: BoxSchema.annotate({ description: "In the viewport's CSS pixels" }),
  page: Schema.optional(BoxSchema.annotate({ description: "In the document's CSS pixels; the box and the scroll where none is given" })),
  words: Schema.optional(Schema.Array(Words))
}).annotate({ title: "Place", description: "A place of a page a reader picked, by its box" })

/**
 * A place of a page.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Place = typeof Place.Type

/**
 * A page's layout as its reader gives it: the document it was read from, the viewport's size, the scroll, the scale of
 * a CSS pixel in the device's, and the places picked, all read in one call so a stale read can be told.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Layout = Schema.Struct({
  document: Schema.optional(Schema.String.annotate({ description: "The id of the document it was read from" })),
  viewport: Schema.Struct({ width: Schema.Finite, height: Schema.Finite }),
  scroll: Schema.optional(PointSchema.annotate({ description: "How far the page is scrolled, in CSS pixels; none where none is given" })),
  scale: Schema.optional(Schema.Finite.annotate({ description: "Device pixels to a CSS pixel; 1 where none is given" })),
  places: Schema.Array(Place)
}).annotate({ title: "Layout", description: "A page's places a reader picked, with the viewport and the scroll" })

/**
 * A page's layout.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layout = typeof Layout.Type

/**
 * The space a page is drawn in: the viewport's, which the screen shows, or the document's, which scrolls under it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Space = "viewport" | "document"

/** The roles a reader presses, whose places a picture of the page draws as pressable. */
const PRESSED: ReadonlySet<string> = new Set(["button", "link", "tab", "checkbox", "radio", "switch", "menuitem", "option", "textbox", "searchbox", "combobox", "slider"])

/** A place's box in a space: the document's, its own or the viewport's box moved by the scroll. */
const boxIn = (layout: Layout, box: Box, page: Box | undefined, space: Space): Box =>
  space === "viewport" ? box : page ?? { ...box, x: box.x + (layout.scroll?.x ?? 0), y: box.y + (layout.scroll?.y ?? 0) }

/**
 * The page as a picture in a space, the document's by default: a box for each place, by its id, as wide as the
 * viewport and as tall as the furthest place or the viewport's bottom; its role, a place's own; its title, its
 * accessible name; its kind, its tag; pressable where its role is one a reader presses. The words in a place are boxes
 * of their own, `id.words.0` on, each named by its text. Nothing is filled, and each box has a thin outline, so the
 * SVG is a wireframe of the page.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const picture = (layout: Layout, space: Space = "document"): Picture => {
  const marks = layout.places.flatMap((place): ReadonlyArray<Mark.Mark> => {
    const box = boxIn(layout, place.box, place.page, space)
    const own: Mark.Mark = {
      id: place.id,
      role: place.role ?? "place",
      of: [],
      shape: { type: "box", ...box },
      fill: "none",
      stroke: "line",
      strokeWidth: 1,
      ...(place.name === undefined ? {} : { title: place.name }),
      ...(place.tag === undefined ? {} : { kind: place.tag }),
      ...(place.role !== undefined && PRESSED.has(place.role) ? { press: true } : {})
    }
    const words = (place.words ?? []).map((word, at): Mark.Mark => ({ id: `${place.id}.words.${at}`, role: "words", of: [], shape: { type: "box", ...boxIn(layout, word.box, word.page, space) }, fill: "none", name: word.text }))
    return [own, ...words]
  })
  const bottom = Math.max(layout.viewport.height + (space === "document" ? layout.scroll?.y ?? 0 : 0), ...marks.map((mark) => (mark.shape.type === "box" ? mark.shape.y + mark.shape.height : 0)))
  return { width: layout.viewport.width, height: space === "viewport" ? layout.viewport.height : Math.ceil(bottom), marks }
}

/**
 * The view of the document the viewport shows at its scroll: what a page's layer of a stack is seen through.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const view = (layout: Layout): Box => ({ x: layout.scroll?.x ?? 0, y: layout.scroll?.y ?? 0, ...layout.viewport })

/**
 * Where a contact lands on the page, in a space, the viewport's by default: its point, which is the viewport's, moved
 * by the scroll in the document's, or the middle of its place's box. None where no place has the id. Data-first, or
 * in a pipe from the layout.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const point: {
  (on: On, space?: Space): (layout: Layout) => Point | undefined
  (layout: Layout, on: On, space?: Space): Point | undefined
} = /* @__PURE__ */ Function.dual((args) => Predicate.hasProperty(args[0], "places"), (layout: Layout, on: On, space: Space = "viewport"): Point | undefined => {
  if ("x" in on) return space === "viewport" ? on : { x: on.x + (layout.scroll?.x ?? 0), y: on.y + (layout.scroll?.y ?? 0) }
  const place = layout.places.find((each) => each.id === on.place)
  if (place === undefined) return undefined
  const box = boxIn(layout, place.box, place.page, space)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
})
