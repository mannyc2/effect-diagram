/**
 * What a rule may set on a part, in three classes by the stage that reads them: layout's, which lay the figure out
 * again when they change; paint's, which repaint it and move nothing; and motion's, how a part comes and goes, and
 * how it moves while the drawing holds still.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import { isIn, LAYOUT, PAINT } from "../internal/model/Picks.ts"

/**
 * The channels layout reads: a change lays the figure out again.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Layout = Schema.Struct({
  grow: Schema.optionalKey(Schema.Finite.annotate({ description: "How much bigger the part is drawn, as a share of its size: 1.2 is a fifth bigger" })),
  size: Schema.optionalKey(Schema.Finite.annotate({ description: "The part's size in pixels, where its type draws it at one" })),
  shape: Schema.optionalKey(Schema.String.annotate({ description: "The outline the part is drawn in, by its type's name for it" })),
  words: Schema.optionalKey(Schema.String.annotate({ description: "The words the part says in place of its own" })),
  order: Schema.optionalKey(Schema.Literals(["first", "last"]).annotate({ description: "Where the part goes among its own: first or last" })),
  hidden: Schema.optionalKey(Schema.Boolean.annotate({ description: "true leaves the part out of the drawing" }))
})

/**
 * The layout channels a rule sets.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layout = typeof Layout.Type

/**
 * The channels paint alone reads: a change repaints the figure and moves nothing.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Paint = Schema.Struct({
  fill: Schema.optionalKey(Schema.String.annotate({ description: "The part's fill, by a tone's name, such as accent or series-2" })),
  stroke: Schema.optionalKey(Schema.String.annotate({ description: "The part's outline, by a tone's name" })),
  width: Schema.optionalKey(Schema.Finite.annotate({ description: "How thick its outline is drawn, in pixels" })),
  dash: Schema.optionalKey(Schema.Literals(["dashed", "dotted"])),
  opacity: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })).annotate({ description: "How much of it shows, from 0 to 1" })),
  ink: Schema.optionalKey(Schema.String.annotate({ description: "The tone of its words" }))
})

/**
 * The paint channels a rule sets.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Paint = typeof Paint.Type

/**
 * The channels motion reads: how a part comes into a drawing and leaves it, and how it moves while the drawing holds
 * still.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Motion = Schema.Struct({
  enter: Schema.optionalKey(Schema.String.annotate({ description: "How the part comes in, by a motion's name" })),
  leave: Schema.optionalKey(Schema.String.annotate({ description: "How the part leaves, by a motion's name" })),
  move: Schema.optionalKey(Schema.Literals(["pulse", "sway", "boil"]).annotate({ description: "How the part moves while the drawing holds still: pulse, sway or boil" }))
})

/**
 * The motion channels a rule sets.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Motion = typeof Motion.Type

/**
 * Every channel a rule may set, of all three classes.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Channels = Schema.Struct({ ...Layout.fields, ...Paint.fields, ...Motion.fields })

/**
 * The channels a rule sets.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Channels = typeof Channels.Type

/**
 * A channel's name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Name = keyof Channels

/**
 * The stage that reads a channel.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Class = "layout" | "paint" | "motion"

/**
 * The stage that reads a channel.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const classOf = (name: Name): Class => (isIn(LAYOUT, name) ? "layout" : isIn(PAINT, name) ? "paint" : "motion")

/**
 * Whether any channel set is one layout reads, so the figure is laid out again.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const laysOut = (channels: Channels): boolean => Object.keys(channels).some((name) => isIn(LAYOUT, name))
