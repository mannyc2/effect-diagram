/**
 * Sankey, part 1 of 4: the model Schema. Flows from one named node to another, drawn as bands whose thickness is the
 * flow, and nodes as bars as tall as what passes through them. Nodes are parts keyed by their name and links are
 * parts keyed `source->target` (`#2` for a repeat), so look rules and layout rules address both, and a node's column
 * is its distance from a node nothing flows into.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Schema from "effect/Schema"

/** The chart's width without its title, in px, when `width` is absent. */
export const WIDTH = 600
/** The chart's height without its title, in px, when `height` is absent. */
export const HEIGHT = 400
/** A bar's width in px when `nodeWidth` is absent. */
export const NODE_WIDTH = 10
/** The room between two bars of a column, in px, when `nodePadding` is absent. */
export const NODE_PADDING = 12
/** Whether a node's flow is written after its name when `showValues` is absent. */
export const SHOW_VALUES = true
/** Which column a node sits in when `alignment` is absent. */
export const ALIGNMENT = "justify"

export const Node = /*#__PURE__*/ (() =>
  M.struct({
    name: M.nonEmpty("What the node is called, written beside its bar; no two nodes share one"),
    color: M.optStr("The bar's colour, a CSS colour; the look's when left out")
  }, "Node"))()

export const Link = /*#__PURE__*/ (() =>
  M.struct({
    source: Part.ref("nodes", { end: "from" }).annotate(M.said("The node the flow leaves")),
    target: Part.ref("nodes", { end: "to" }).annotate(M.said("The node the flow enters")),
    value: M.numRange(0, undefined, "How much flows, 0 or more: the band's thickness")
  }, "Link"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    nodes: Part.collection(Node, { role: "node", id: "name", label: "name" }),
    links: Part.collection(Link, { role: "edge", value: "value" }),
    width: M.px(
      1,
      undefined,
      `The chart's width without its title, in px; ${WIDTH} when left out, never wider than its room`
    ),
    height: M.px(1, undefined, `The chart's height without its title, in px; ${HEIGHT} when left out`),
    nodeWidth: M.px(1, undefined, `A bar's width in px; ${NODE_WIDTH} when left out`),
    nodePadding: M.px(0, undefined, `The room between two bars of a column in px; ${NODE_PADDING} when left out`),
    showValues: M.optBool(`Write each node's flow after its name; ${SHOW_VALUES} when left out`),
    prefix: M.optStr("Written before a value, such as a currency sign"),
    suffix: M.optStr("Written after a value, such as a unit"),
    outlined: M.optBool("Write labels on a halo of the canvas's colour"),
    alignment: M.optLit(
      ["justify", "left", "right", "center"],
      `Which column a node sits in; ${ALIGNMENT} when left out`
    ),
    linkColor: M.optStr("What colours a band: source (when left out), target, gradient (as source) or a CSS colour")
  }, {
    identifier: "Sankey",
    title: "Sankey diagram",
    description: "Flows between named nodes, drawn as bands whose thickness is the flow"
  }))()

export interface Sankey extends M.Of<typeof _Model> {}
export type Node = typeof Node.Type
export type Link = typeof Link.Type
export const Model: Schema.Codec<Sankey, unknown> = _Model
