/**
 * Wardley map, part 1 of 4: the model Schema. Components placed by how visible they are to the user (up, 0 to 100)
 * and how far they have evolved (right, 0 at genesis to 100 at commodity), joined by what each needs. A part of a
 * pipeline names its pipeline's component; a component heading somewhere says where (`evolve`). Notes, numbered
 * annotations and the forces that speed or slow evolution sit on the map at their own places.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const Percent = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 100 }))
const Place = { visibility: Percent, evolution: Percent }

export const Sourcing = /*#__PURE__*/ Schema.Literals(["build", "buy", "outsource", "market"])

export const Node = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** An anchor is the user need the map starts from; absent, a component. */
    kind: Schema.optionalKey(Schema.Literals(["anchor", "component"])),
    ...Place,
    /** The component whose pipeline this is a part of: drawn in its box, at its own evolution. */
    pipeline: Schema.optionalKey(Part.ref("nodes", { parent: true })),
    /** Where it is heading: drawn as a dashed arrow to its evolution then. */
    evolve: Schema.optionalKey(Percent),
    /** It resists change: a bar beside it. */
    inertia: Schema.optionalKey(Schema.Boolean),
    sourcing: Schema.optionalKey(Sourcing),
    /** Moves the label from the dot, in px (Mermaid's `label [x, y]`). */
    labelOffset: Schema.optionalKey(Schema.Struct({ x: Schema.Finite, y: Schema.Finite }))
  }).annotate({ identifier: "WardleyNode", description: "An anchor, a component or a part of a pipeline" }))()

export const Link = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: a link without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref("nodes", { end: "from" }),
    to: Part.ref("nodes", { end: "to" }),
    label: Schema.optionalKey(Schema.String),
    dashed: Schema.optionalKey(Schema.Boolean),
    /** Which way what it carries moves: arrowheads at `to`, at `from`, or both. */
    flow: Schema.optionalKey(Schema.Literals(["forward", "backward", "bidirectional"]))
  }).annotate({ identifier: "WardleyLink", description: "What a node needs" }))()

const placed = <F extends Schema.Struct.Fields>(fields: F, identifier: string) =>
  Schema.Struct({ id: Schema.optionalKey(Part.Id), ...fields, ...Place }).annotate({ identifier })

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    nodes: Part.collection(Node, { role: "node", label: "label" }),
    links: Part.collection(Link, { role: "edge", label: "label" }),
    notes: Schema.optionalKey(Part.collection(placed({ text: Schema.String }, "WardleyNote"), {
      role: "note",
      label: "text"
    })),
    annotations: Schema.optionalKey(
      Part.collection(placed({ number: Schema.Int, text: Schema.optionalKey(Schema.String) }, "WardleyAnnotation"), {
        role: "note",
        label: "text"
      })
    ),
    /** Where the list of annotations goes; under the map when absent. */
    annotationsAt: Schema.optionalKey(Schema.Struct(Place)),
    /** Arrows that speed evolution (accelerators) or slow it. */
    forces: Schema.optionalKey(
      Part.collection(placed({ name: Schema.String, slows: Schema.optionalKey(Schema.Boolean) }, "WardleyForce"), {
        role: "item",
        label: "name"
      })
    ),
    /** The stages of evolution across the bottom, each ending at `boundary` (0 to 1) when every one says; absent, the usual four. */
    stages: Schema.optionalKey(Schema.Array(Schema.Struct({
      name: Schema.String,
      boundary: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })))
    }))),
    /** The map's size in px, margins included (Mermaid's `size`); absent, 900 by 600. */
    size: Schema.optionalKey(Schema.Struct({
      width: Schema.Finite.check(Schema.isBetween({ minimum: 200, maximum: 10000 })),
      height: Schema.Finite.check(Schema.isBetween({ minimum: 200, maximum: 10000 }))
    })),
    showGrid: Schema.optionalKey(Schema.Boolean)
  }).check(Part.acyclic("nodes", "pipeline")).annotate({ identifier: "Wardley", title: "Wardley map" }))()

export type Wardley = typeof Model.Type
