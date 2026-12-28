/**
 * Wardley map, part 1 of 4: the model Schema. Components placed by how visible they are to the user (up, 0 to 100)
 * and how far they have evolved (right, 0 at genesis to 100 at commodity), joined by what each needs. A part of a
 * pipeline names its pipeline's component; a component heading somewhere says where (`evolve`). Notes, numbered
 * annotations and the forces that speed or slow evolution sit on the map at their own places.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

const Percent = /*#__PURE__*/ M.numRange(0, 100)
const Place = { visibility: Percent, evolution: Percent }
const Dim = /*#__PURE__*/ M.numRange(200, 10000)
/** The map's width in px, margins included, when `size` is absent. */
export const WIDTH = 900
/** The map's height in px, margins included, when `size` is absent. */
export const HEIGHT = 600

export const Sourcing = /*#__PURE__*/ Schema.Literals(["build", "buy", "outsource", "market"])

export const Node = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** An anchor is the user need the map starts from; absent, a component. */
    kind: M.optLit(["anchor", "component"]),
    ...Place,
    /** The component whose pipeline this is a part of: drawn in its box, at its own evolution. */
    pipeline: M.optRef("nodes", true),
    /** Where it is heading: drawn as a dashed arrow to its evolution then. */
    evolve: M.opt(Percent),
    /** It resists change: a bar beside it. */
    inertia: M.bool,
    sourcing: M.opt(Sourcing),
    /** Moves the label from the dot, in px (Mermaid's `label [x, y]`). */
    labelOffset: M.opt(Schema.Struct({ x: M.numRange(-2000, 2000), y: M.numRange(-2000, 2000) }))
  }, ["WardleyNode", "An anchor, a component or a part of a pipeline"]))()

export const Link = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: a link without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends("nodes"),
    label: M.str,
    dashed: M.bool,
    /** Which way what it carries moves: arrowheads at `to`, at `from`, or both. */
    flow: M.optLit(["forward", "backward", "bidirectional"])
  }, ["WardleyLink", "What a node needs"]))()

const placed = <F extends Schema.Struct.Fields>(fields: F, identifier: string) =>
  Schema.Struct({ id: M.idOpt, ...fields, ...Place }).annotate({ identifier })

const _Model = /*#__PURE__*/ (() =>
  M.model({
    nodes: Part.collection(Node, { role: "node", label: "label" }),
    links: Part.collection(Link, { role: "edge", label: "label" }),
    notes: M.opt(Part.collection(placed({ text: Schema.String }, "WardleyNote"), { role: "note", label: "text" })),
    annotations: M.opt(
      Part.collection(placed({ number: M.intRange(1), text: M.str }, "WardleyAnnotation"), {
        role: "note",
        label: "text"
      })
    ),
    /** Where the list of annotations goes; under the map when absent. */
    annotationsAt: M.opt(Schema.Struct(Place)),
    /** Arrows that speed evolution (accelerators) or slow it. */
    forces: M.opt(
      Part.collection(placed({ name: Schema.String, slows: M.bool }, "WardleyForce"), { role: "item", label: "name" })
    ),
    /** The stages of evolution across the bottom, each ending at `boundary` (0 to 1) when every one says; absent, the usual four. */
    stages: M.opt(Schema.Array(Schema.Struct({ name: Schema.String, boundary: M.px(0, 1) }))),
    /** The map's size in px, margins included (Mermaid's `size`); absent, {@link WIDTH} by {@link HEIGHT}. */
    size: M.opt(Schema.Struct({ width: Dim, height: Dim })),
    showGrid: M.bool
  }, { identifier: "Wardley", title: "Wardley map" }).check(Part.acyclic("nodes", "pipeline")))()

export interface Wardley extends M.Of<typeof _Model> {}
export type Sourcing = typeof Sourcing.Type
export type Node = typeof Node.Type
export type Link = typeof Link.Type
export const Model: Schema.Codec<Wardley, unknown> = _Model
