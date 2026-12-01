/**
 * The Schemas of a form an author writes in a look: when it holds, by the room's width and height, and the look it
 * sets over the figure's. They are here, below the look, so the look's Schema can hold a list of them, and
 * `Form` gives them by their own names.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"

const Width = /* @__PURE__ */ Schema.Finite.check(/* @__PURE__ */ Schema.isGreaterThanOrEqualTo(0))

/**
 * When a form holds: in a room at least `from` wide, under `below` wide, and with a height under `shorter`. Each
 * left out holds in every room, and a room with no height is shorter than none.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const When = /* @__PURE__ */ Schema.Struct({
  from: /* @__PURE__ */ Schema.optional(Width.annotate({ description: "The least width the form holds in, in pixels" })),
  below: /* @__PURE__ */ Schema.optional(Width.annotate({ description: "The width the form holds under, in pixels" })),
  shorter: /* @__PURE__ */ Schema.optional(Width.annotate({ description: "The height the form holds under, in pixels, in a room with a height" }))
}).annotate({ title: "When", description: "The rooms a form holds in: from a width, below one, and shorter than a height" })

/**
 * A form over the look `set` gives: its name, when it holds, and what it sets over the figure's look.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const formOf = <S, SE>(set: Schema.Codec<S, SE>) =>
  Schema.Struct({
    name: Schema.NonEmptyString.annotate({ description: "The form's name, as a picture drawn in it names it" }),
    when: Schema.optional(When),
    set: set.annotate({ description: "The look the form sets over the figure's, merged as looks merge" })
  }).annotate({ title: "Form", description: "A way to draw the figure in some rooms: the first that holds and fits is drawn" })
