/**
 * The guides a figure draws beside its parts, as the JSON an agent writes: its title, its legend, the labels on its
 * parts and its notes. A title, a legend or a label is a record of what it says and where, or `false`, which decodes
 * as `{ shown: false }`, so a later look that says where a hidden legend goes leaves it hidden unless it says `shown:
 * true`. A note goes at what a selector picks or at an anchor the layout names. `schemaOf` gives one type's guides,
 * its notes' selectors of that type's parts, so a misspelt guide, field or part fails to decode, under
 * `onExcessProperty: "error"`, with the names listed.
 *
 * @since 0.1.0
 */
import { Schema, SchemaTransformation } from "effect"
import type * as Part from "./Part.ts"
import * as Selector from "./Selector.ts"

const shown = Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether it's drawn. `false` in the guide's place says the same as `{ shown: false }`" }))

/**
 * A title: whether it's drawn, and its words, where they aren't the model's.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Title = Schema.Struct({
  shown,
  words: Schema.optionalKey(Schema.String.annotate({ description: "The title's words, in place of the model's" }))
}).annotate({ title: "Title", description: "The figure's heading" })

/**
 * The type of a title.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Title = typeof Title.Type

/**
 * A legend: whether it's drawn, where it sits beside the figure, and what each entry says.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Legend = Schema.Struct({
  shown,
  at: Schema.optionalKey(Schema.Literals(["right", "left", "above", "below", "center"]).annotate({ description: "Where the legend sits: beside the figure, above or below it, or in its middle" })),
  words: Schema.optionalKey(Schema.String.annotate({ description: "What each entry says, in place of its part's name" }))
}).annotate({ title: "Legend", description: "An entry for each kind of part, its swatch and its name" })

/**
 * The type of a legend.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Legend = typeof Legend.Type

/**
 * A label on each part: whether it's drawn, what it says, and where it sits on its part.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Label = Schema.Struct({
  shown,
  words: Schema.optionalKey(Schema.String.annotate({ description: "What each label says, in place of its part's own words" })),
  place: Schema.optionalKey(
    Schema.Literals(["inside", "outside", "auto"]).annotate({ description: "Where a label sits: inside its part, outside it, or inside where it fits and outside where it doesn't" })
  )
}).annotate({ title: "Label", description: "The words on each part" })

/**
 * The type of a label.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Label = typeof Label.Type

/**
 * A point the layout names, such as a pie's `center`, where a note can go.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Anchor = Schema.Struct({ anchor: Schema.String.annotate({ description: "The point's name, as the type's layout gives it" }) })

/**
 * The type of an anchor.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Anchor = typeof Anchor.Type

// An anchor is read before a selector, which would read `{ anchor: "center" }` as the instance "center" of a part
// named anchor.
const noteOf = (select: Schema.Codec<Selector.Selector>) =>
  Schema.Struct({
    at: Schema.Union([Anchor, select]).annotate({ description: "What the note is about: the parts a selector picks, or an anchor the layout names" }),
    words: Schema.String.annotate({ description: "What the note says" })
  }).annotate({ title: "Note", description: "Words beside the figure about one place in it" })

/**
 * A note: words at what a selector picks, or at an anchor the layout names.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Note = noteOf(Selector.Selector)

/**
 * The type of a note.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Note = typeof Note.Type

/** A guide, or `false` in its place, read as the guide that says it isn't shown. */
const hideable = <A, E>(guide: Schema.Codec<A, E>, hidden: E) =>
  Schema.Union([guide, Schema.Literal(false).pipe(Schema.decodeTo(guide, SchemaTransformation.transform({ decode: (): E => hidden, encode: (): false => false })))])

const guidesOf = (select: Schema.Codec<Selector.Selector>) =>
  Schema.Struct({
    title: Schema.optionalKey(hideable(Title, { shown: false })),
    legend: Schema.optionalKey(hideable(Legend, { shown: false })),
    label: Schema.optionalKey(hideable(Label, { shown: false })),
    notes: Schema.optionalKey(Schema.Array(noteOf(select)))
  }).annotate({ title: "Guides", description: "What the figure draws beside its parts: a title, a legend, labels and notes" })

/**
 * Any type's guides, its notes' selectors' part names and fields as strings.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Guides = guidesOf(Selector.Selector)

/**
 * The type of guides: each a record, a hidden one among them.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Guides = typeof Guides.Type

/**
 * Guides as an agent writes them: a title, a legend or a label may be `false`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Written = typeof Guides.Encoded

/**
 * One type's guides: its notes' selectors of that type's parts, so a misspelt part or field in one fails to decode,
 * under `onExcessProperty: "error"`, with the names listed.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = (parts: Part.Parts): Schema.Codec<Guides, Written> => guidesOf(Selector.schemaOf(parts))
