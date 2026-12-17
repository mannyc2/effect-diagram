/**
 * Venn diagram, part 1 of 4: the model Schema. Sets drawn as circles whose areas are their sizes, the overlaps where
 * they meet, and short texts written inside a set or an overlap. Sets and texts are parts keyed by their ids, and
 * overlaps by their place (`#0`), so look rules and layout rules address them. Styles stay as Mermaid writes them,
 * CSS on the ids they name, since a style names a region by its sets.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

const size = (description: string) => M.opt(Schema.Finite.annotate(M.said(description)))

export const VennSet = /*#__PURE__*/ (() =>
  M.struct({
    id: M.nonEmpty("The set's name, which overlaps, texts and styles use; no two sets share one"),
    label: M.optStr("What the circle is called, written in it in place of the id"),
    size: size("The circle's area, more than 0; 10 when left out")
  }, "Set"))()

export const Overlap = /*#__PURE__*/ (() =>
  M.struct({
    sets: Schema.Array(Part.ref("sets")).check(M.minItems(2), M.uniqueStrings).annotate(
      M.said("The two or more distinct sets whose circles share the region")
    ),
    label: M.optStr("What is written in the region"),
    size: size("The region's area, more than 0; 10 over the square of its sets' number when left out")
  }, "Overlap"))()

export const Text = /*#__PURE__*/ (() =>
  M.struct({
    id: M.nonEmpty("The text's name, which a style uses"),
    label: M.optStr("What is written, in place of the id"),
    in: Schema.Array(Part.ref("sets")).check(M.minItems(1)).annotate(
      M.said("The set, or the sets of the overlap, it is written in")
    )
  }, "Text"))()

export const Rule = /*#__PURE__*/ (() =>
  M.struct({
    on: Schema.Array(Schema.String).annotate(M.said("A set's id, an overlap's sets, or a text's id")),
    style: M.StringMap.annotate(
      M.said("CSS the drawing takes: fill, fill-opacity, stroke, stroke-width, color and font-weight")
    )
  }, "VennRule"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    sets: Part.collection(VennSet, { role: "node", label: "label" }),
    overlaps: M.opt(Part.collection(Overlap, { role: "item", label: "label" })),
    texts: M.opt(Part.collection(Text, { role: "note", label: "label" })),
    styles: M.opt(
      Schema.Array(Rule).annotate(
        M.said("Looks for sets, overlaps and texts, later ones winning; the look's rules paint over them")
      )
    )
  }, {
    identifier: "Venn",
    title: "Venn diagram",
    description: "Sets as circles with areas in proportion to their sizes, where they overlap, and texts inside"
  }))()

export interface Venn extends M.Of<typeof _Model> {}
export type VennSet = typeof VennSet.Type
export type Overlap = typeof Overlap.Type
export type Text = typeof Text.Type
export type Rule = typeof Rule.Type
export const Model: Schema.Codec<Venn, unknown> = _Model
