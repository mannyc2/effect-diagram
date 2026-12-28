/**
 * Mind map, part 1 of 4: the model Schema. Ideas as a flat list of nodes, each naming the node it branches from, so
 * every idea is a part with an id, selectors, patches and drags. A node with no parent is a root: Mermaid holds one,
 * the model any number, each drawn as its own map. Children keep their order in the list.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** Mermaid's six bracket shapes; no shape draws a branch as a pill and a leaf as its words. */
export const Shape = /*#__PURE__*/ Schema.Literals(["rounded", "square", "circle", "cloud", "bang", "hexagon"])

export const Node = /*#__PURE__*/ (() =>
  M.struct({
    ...M.groupFields("nodes"),
    shape: M.opt(Shape),
    /** An icon name (`fa fa-book`); kept and written back, not drawn. */
    icon: M.str,
    class: M.str
  }, ["MindmapNode", "An idea: a root, or a branch of its parent"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    nodes: Part.collection(Node, { role: "node", label: "label", order: true }),
    /** Where a node's words wrap, in px (Mermaid's `maxNodeWidth`); absent, the look's wrap. */
    maxNodeWidth: M.px(1, 2000)
  }, { identifier: "Mindmap", title: "Mind map" }).check(Part.acyclic("nodes", "parent")))()

export interface Mindmap extends M.Of<typeof _Model> {}
export type Shape = typeof Shape.Type
export type Node = typeof Node.Type
export const Model: Schema.Codec<Mindmap, unknown> = _Model
