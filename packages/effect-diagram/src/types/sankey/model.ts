/**
 * Sankey, part 1 of 4: the model Schema. Flows from one named node to another, drawn as bands whose thickness is the
 * flow, and nodes as bars as tall as what passes through them. Nodes are parts keyed by their name and links are
 * parts keyed `source->target` (`#2` for a repeat), so look rules and layout rules address both, and a node's column
 * is its distance from a node nothing flows into.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import { range } from "../../internal/chartModel.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })
const size = (least: number, description: string) =>
  Schema.optionalKey(Schema.Finite.check(range(least)).annotate(said(description)))
const text = (description: string) => Schema.optionalKey(Schema.String.annotate(said(description)))

export const Node = /*#__PURE__*/ (() =>
  Schema.Struct({
    name: Schema.String.annotate(said("What the node is called, written beside its bar; no two nodes share one")),
    color: text("The bar's colour, a CSS colour; the look's when left out")
  }).annotate({ identifier: "Node" }))()

export const Link = /*#__PURE__*/ (() =>
  Schema.Struct({
    source: Part.ref("nodes", { end: "from" }).annotate(said("The node the flow leaves")),
    target: Part.ref("nodes", { end: "to" }).annotate(said("The node the flow enters")),
    value: Schema.Finite.check(range(0)).annotate(said("How much flows, 0 or more: the band's thickness"))
  }).annotate({ identifier: "Link" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    nodes: Part.collection(Node, { role: "node", id: "name", label: "name" }),
    links: Part.collection(Link, { role: "edge", value: "value" }),
    width: size(1, "The chart's width without its title, in px; 600 when left out, never wider than its room"),
    height: size(1, "The chart's height without its title, in px; 400 when left out"),
    nodeWidth: size(1, "A bar's width in px; 10 when left out"),
    nodePadding: size(0, "The room between two bars of a column in px; 12 when left out"),
    showValues: Schema.optionalKey(Schema.Boolean.annotate(said("Write each node's flow after its name; it is"))),
    prefix: text("Written before a value, such as a currency sign"),
    suffix: text("Written after a value, such as a unit"),
    outlined: Schema.optionalKey(Schema.Boolean.annotate(said("Write labels on a halo of the canvas's colour"))),
    alignment: Schema.optionalKey(
      Schema.Literals(["justify", "left", "right", "center"]).annotate(said("Which column a node sits in; justify"))
    ),
    linkColor: text("What colours a band: source (when left out), target, gradient (as source) or a CSS colour")
  }).annotate({
    identifier: "Sankey",
    title: "Sankey diagram",
    description: "Flows between named nodes, drawn as bands whose thickness is the flow"
  }))()

export type Sankey = typeof Model.Type
export type Node = typeof Node.Type
export type Link = typeof Link.Type
