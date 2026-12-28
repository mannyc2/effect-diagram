/**
 * Treemap, part 1 of 4: the model Schema. Sections and leaves as a flat list of nodes, each naming the section it
 * sits in, so every node is a part with an id, selectors, patches and drags. A node with nodes in it is a section,
 * as large as they are together; any other is a leaf, as large as its value. Nodes keep their order in the list.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Schema from "effect/Schema"

/** Whether values are written when `showValues` is absent. */
export const SHOW_VALUES = true
/** How values are written when `valueFormat` is absent (or not one d3 reads), as d3's format. */
export const VALUE_FORMAT = ","
/** The chart's width in px when `width` is absent. */
export const WIDTH = 640
/** The chart's height in px when `height` is absent. */
export const HEIGHT = 400

export const Node = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name as written; absent, the id. */
    name: M.str,
    parent: M.optRef("nodes", true),
    value: M.px(
      0,
      undefined,
      "A leaf's size: its area is its share of the whole. A section's is the sum of its nodes'"
    ),
    /** Class names for look rules (Mermaid's `:::class` and `classDef`). */
    class: M.str
  }, ["TreemapNode", "A section, or a leaf with a size, in the section it names"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    nodes: Part.collection(Node, { role: "node", label: "name", order: true }),
    showValues: M.optBool(`Whether values are written; they are${SHOW_VALUES ? "" : " not"} when absent`),
    valueFormat: M.optStr(`How values are written, as d3's format: \`${VALUE_FORMAT}\` (the default), \`$,\`, \`.1%\``),
    width: M.optInt(10, 4000, `The chart's width in px, never wider than its room; ${WIDTH} when absent`),
    height: M.optInt(10, 4000, `The chart's height in px; ${HEIGHT} when absent`)
  }, { identifier: "Treemap", title: "Treemap" }).check(Part.acyclic("nodes", "parent")))()

export interface Treemap extends M.Of<typeof _Model> {}
export type Node = typeof Node.Type
export const Model: Schema.Codec<Treemap, unknown> = _Model
