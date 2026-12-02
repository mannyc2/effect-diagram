/**
 * Mind map, part 1 of 4: the model Schema. Ideas as a flat list of nodes, each naming the node it branches from, so
 * every idea is a part with an id, selectors, patches and drags. A node with no parent is a root: Mermaid holds one,
 * the model any number, each drawn as its own map. Children keep their order in the list.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** Mermaid's six bracket shapes; no shape draws a branch as a pill and a leaf as its words. */
export const Shape = /*#__PURE__*/ Schema.Literals(["rounded", "square", "circle", "cloud", "bang", "hexagon"])

export const Node = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("nodes", { parent: true })),
    shape: Schema.optionalKey(Shape),
    /** An icon name (`fa fa-book`); kept and written back, not drawn. */
    icon: Schema.optionalKey(Schema.String),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "MindmapNode", description: "An idea: a root, or a branch of its parent" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    nodes: Part.collection(Node, { role: "node", label: "label" }),
    /** Where a node's words wrap, in px (Mermaid's `maxNodeWidth`); absent, the look's wrap. */
    maxNodeWidth: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: 2000 })))
  }).check(Part.acyclic("nodes", "parent")).annotate({ identifier: "Mindmap", title: "Mind map" }))()

export type Mindmap = typeof Model.Type
