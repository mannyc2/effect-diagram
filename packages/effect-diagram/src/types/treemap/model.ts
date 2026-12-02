/**
 * Treemap, part 1 of 4: the model Schema. Sections and leaves as a flat list of nodes, each naming the section it
 * sits in, so every node is a part with an id, selectors, patches and drags. A node with nodes in it is a section,
 * as large as they are together; any other is a leaf, as large as its value. Nodes keep their order in the list.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })

export const Node = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name as written; absent, the id. */
    name: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("nodes", { parent: true })),
    value: Schema.optionalKey(
      Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate(
        said("A leaf's size: its area is its share of the whole. A section's is the sum of its nodes'")
      )
    ),
    /** Class names for look rules (Mermaid's `:::class` and `classDef`). */
    class: Schema.optionalKey(Schema.String)
  }).annotate({
    identifier: "TreemapNode",
    description: "A section, or a leaf with a size, in the section it names"
  }))()

const size = (what: string) =>
  Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 4000 })).annotate(said(what)))

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    nodes: Part.collection(Node, { role: "node", label: "name" }),
    showValues: Schema.optionalKey(Schema.Boolean.annotate(said("Whether values are written; they are when absent"))),
    valueFormat: Schema.optionalKey(
      Schema.String.annotate(said("How values are written, as d3's format: `,` (the default), `$,`, `.1%`"))
    ),
    width: size("The chart's width in px, never wider than its room; 640 when absent"),
    height: size("The chart's height in px; 400 when absent")
  }).check(Part.acyclic("nodes", "parent")).annotate({ identifier: "Treemap", title: "Treemap" }))()

export type Treemap = typeof Model.Type
