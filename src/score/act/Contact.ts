/**
 * Contacts: the moments a drawn part touches something, as data, and the check that the part is where its contact
 * says, read off the picture drawn at that time, with no browser. A contact a page answers is plain JSON in
 * milliseconds, the shape a browser's glue sends as input (`Score.contacts` gives a score's): a press, a double
 * press, a pointer over, keys typed or a going, on a point or on a place of the page's layout by its id.
 *
 * @since 0.1.0
 */
import { Function, Predicate, Schema } from "effect"
import { isBox, nearestOf } from "../../internal/drag/Outline.ts"
import * as Schemas from "../../internal/score/Schemas.ts"
import type * as Mark from "../../model/Mark.ts"
import type { Box, Picture, Point } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"

/**
 * What a page is sent at a contact: a `press`, a `double` press, a pointer that `hover`s, keys a `type` sends, or a
 * `go` to another page.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Kind = Schemas.ContactKind

/**
 * What a page is sent at a contact.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Kind = typeof Kind.Type

/**
 * Where a contact lands: a point of the page, or a place of its layout by the place's id.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const On = Schemas.ContactOn

/**
 * Where a contact lands.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type On = typeof On.Type

/**
 * A contact as a page takes it: when, in milliseconds from the start; what the page is sent; where; a label a log
 * names it by; the part that touches, such as `hand:right`; and for keys typed, the keys.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Contact = Schema.Struct({
  t: Schema.Finite.annotate({ description: "When, in milliseconds from the start" }),
  kind: Kind,
  at: On,
  ...Schemas.ContactMeta
}).annotate({ title: "Contact", description: "A moment a part touches a page, and what the page is sent" })

/**
 * A contact as a page takes it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Contact = typeof Contact.Type

// ---------------------------------------------------------------------------------------------- checked

/**
 * A part's touch to check: the part, by a name its marks are found by, and what it touches, in the picture's own
 * space: a point, or a box, a line where it has no height, as a floor or the top of a button. `t` says what a problem
 * names, and `target` too, its marks never read as the part's.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Touch = Readonly<{ by: string; at: Point | Box; t?: number | undefined; target?: string | undefined }>

/**
 * How a touch is checked: the marks that draw its part, by default each whose id has the part's name as a word of
 * it (`hand.right` and `parcel-hand.right.palm` for `hand.right`); and how far the drawn part may be, in pixels, a
 * pixel by default.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{ marks?: ((mark: Mark.Mark) => boolean) | undefined; within?: number | undefined }>

/**
 * How near a drawn part comes to what it touches: the drawn point and the target's point nearest each other, and how
 * far apart they are, none where they meet or one is inside the other.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Near = Readonly<{ drawn: Point; on: Point; distance: number }>

/**
 * A touch checked: how near the drawn part comes, none where no mark draws the part, and a problem where it is
 * further than allowed or not drawn.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Checked = Readonly<{ near: Near | undefined; problem: Problem.Problem | undefined }>

/** Each mark whose id holds the name as a word of it, between the start, the end, `.`, `-`, `:` and `/`. */
const named = (by: string) => {
  const word = new RegExp(`(^|[.\\-:/])${by.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[.\\-:/])`)
  return (mark: Mark.Mark): boolean => word.test(mark.id)
}

/**
 * How near a mark's drawing comes to a point or a box of the page, its turn and scale applied, and its stroke's ink,
 * half its width beyond the outline, counted as drawn: none where nothing is drawn. A point inside a filled shape, or
 * a box that meets it, is on it, at no distance.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const nearest: {
  (at: Point | Box): (mark: Mark.Mark) => Near | undefined
  (mark: Mark.Mark, at: Point | Box): Near | undefined
} = /* @__PURE__ */ Function.dual(2, nearestOf)

/** A length to a tenth of a pixel. */
const tenth = (value: number): string => (Math.round(value * 10) / 10).toFixed(1)

/** Which way a drawn point is from a target's, in words: "14.0 px left and 2.0 px above". */
const offset = (near: Near): string => {
  const [dx, dy] = [near.drawn.x - near.on.x, near.drawn.y - near.on.y]
  const across = Math.abs(dx) < 0.05 ? [] : [`${tenth(Math.abs(dx))} px ${dx < 0 ? "left" : "right"}`]
  const down = Math.abs(dy) < 0.05 ? [] : [`${tenth(Math.abs(dy))} px ${dy < 0 ? "above" : "below"}`]
  return [...across, ...down].join(" and ")
}

/**
 * A touch checked against the picture drawn at its time: how near the drawn part comes to what it touches, and a
 * problem where it is further than `within`, saying how far and which way, as "hand.right is 14.1 px from button:copy
 * at 2.567: 14.0 px left and 2.0 px above." Data-first, or in a pipe from the picture.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const check: {
  (touch: Touch, options?: Options): (picture: Picture) => Checked
  (picture: Picture, touch: Touch, options?: Options): Checked
} = /* @__PURE__ */ Function.dual((args) => Predicate.hasProperty(args[0], "marks"), (picture: Picture, touch: Touch, options: Options = {}): Checked => {
  const picked = options.marks ?? named(touch.by)
  // Never what it touches: a target whose id has the part's name as a word, as a knob `design:body.w` has `body`.
  const touched = touch.target === undefined ? () => false : named(touch.target)
  const within = options.within ?? 1
  let best: Near | undefined
  for (const mark of picture.marks) {
    if (!picked(mark) || touched(mark)) continue
    const near = nearest(mark, touch.at)
    if (near !== undefined && (best === undefined || near.distance < best.distance)) best = near
  }
  const target = touch.target ?? (isBox(touch.at) ? `${tenth(touch.at.x)}, ${tenth(touch.at.y)}, ${tenth(touch.at.width)} by ${tenth(touch.at.height)}` : `${tenth(touch.at.x)}, ${tenth(touch.at.y)}`)
  const when = touch.t === undefined ? "" : ` at ${touch.t}`
  if (best === undefined) {
    return {
      near: undefined,
      problem: Problem.make({ code: "contact-not-drawn", path: "/by", what: `No mark draws ${touch.by}${when}.`, why: "A contact is checked against the part the picture draws.", fix: "Draw the part, or name the marks that draw it." })
    }
  }
  if (best.distance <= within) return { near: best, problem: undefined }
  return {
    near: best,
    problem: Problem.make({
      code: "contact-off",
      path: "/at",
      what: `${touch.by} is ${tenth(best.distance)} px from ${target}${when}: ${offset(best)}.`,
      why: `A contact's part is drawn on what it touches, to ${within} px.`,
      fix: `Move ${touch.by} onto ${target} at that time, or the contact to where ${touch.by} is.`
    })
  }
})
