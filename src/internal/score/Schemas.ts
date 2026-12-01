// Shared geometric and contact Schemas for score subpaths, kept independent of model/MarkSchema.ts so score entries
// never pull in the full picture Schema.
import { Schema } from "effect"

/** A point, in pixels. */
export const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

/** A box: its top left corner, its width and its height, in pixels. */
export const Box = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite })

/** What a page is sent at a contact. */
export const ContactKind = Schema.Literals(["press", "double", "hover", "type", "go"]).annotate({
  title: "Kind",
  description: "What a page is sent at a contact"
})

/** Where a contact lands: a point of the page, or a place of its layout by the place's id. */
export const ContactOn = Schema.Union([
  Point,
  Schema.Struct({ place: Schema.String.annotate({ description: "The id of a place of the page's layout" }) })
]).annotate({ title: "On", description: "A point of the page, or a place of its layout by its id" })

/** Optional metadata shared by contacts across Cue, Contact, and PageTrack. */
export const ContactMeta = {
  by: Schema.optional(Schema.String.annotate({ description: "The part that touches, such as hand:right" })),
  label: Schema.optional(Schema.String.annotate({ description: "What a log names it by" })),
  text: Schema.optional(Schema.String.annotate({ description: "The keys a type sends" }))
}
