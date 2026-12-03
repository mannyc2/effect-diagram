/**
 * Venn diagram, part 1 of 4: the model Schema. Sets drawn as circles whose areas are their sizes, the overlaps where
 * they meet, and short texts written inside a set or an overlap. Sets and texts are parts keyed by their ids, and
 * overlaps by their place (`#0`), so look rules and layout rules address them. Styles stay as Mermaid writes them,
 * CSS on the ids they name, since a style names a region by its sets.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })
const text = (description: string) => Schema.optionalKey(Schema.String.annotate(said(description)))
const size = (description: string) => Schema.optionalKey(Schema.Finite.annotate(said(description)))
const sets = (description: string) => Schema.Array(Part.ref("sets")).annotate(said(description))

export const VennSet = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Schema.String.annotate(said("The set's name, which overlaps, texts and styles use; no two sets share one")),
    label: text("What the circle is called, written in it in place of the id"),
    size: size("The circle's area, more than 0; 10 when left out")
  }).annotate({ identifier: "Set" }))()

export const Overlap = /*#__PURE__*/ (() =>
  Schema.Struct({
    sets: sets("The two or more sets whose circles share the region"),
    label: text("What is written in the region"),
    size: size("The region's area, more than 0; 10 over the square of its sets' number when left out")
  }).annotate({ identifier: "Overlap" }))()

export const Text = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Schema.String.annotate(said("The text's name, which a style uses")),
    label: text("What is written, in place of the id"),
    in: sets("The set, or the sets of the overlap, it is written in")
  }).annotate({ identifier: "Text" }))()

export const Rule = /*#__PURE__*/ (() =>
  Schema.Struct({
    on: Schema.Array(Schema.String).annotate(said("A set's id, an overlap's sets, or a text's id")),
    style: Schema.Record(Schema.String, Schema.String).annotate(
      said("CSS the drawing takes: fill, fill-opacity, stroke, stroke-width, color and font-weight")
    )
  }).annotate({ identifier: "Style" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    sets: Part.collection(VennSet, { role: "node", id: "id", label: "label" }),
    overlaps: Schema.optionalKey(Part.collection(Overlap, { role: "item", label: "label" })),
    texts: Schema.optionalKey(Part.collection(Text, { role: "note", id: "id", label: "label" })),
    styles: Schema.optionalKey(
      Schema.Array(Rule).annotate(said("Looks for sets, overlaps and texts, later ones winning"))
    )
  }).annotate({
    identifier: "Venn",
    title: "Venn diagram",
    description: "Sets as circles with areas in proportion to their sizes, where they overlap, and texts inside"
  }))()

export type Venn = typeof Model.Type
export type VennSet = typeof VennSet.Type
export type Overlap = typeof Overlap.Type
export type Text = typeof Text.Type
export type Rule = typeof Rule.Type
