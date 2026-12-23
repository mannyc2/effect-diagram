/**
 * Flowchart. A step is its shape round its label, a group a box round its steps, a line its style and ends. Forms,
 * widest first: `wide` (left to right), `tall` (top to bottom), `narrow` (top to bottom, line labels as numbered notes),
 * `rail` (one column of stops, branches as indented runs).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Kit from "@effect-diagram/core/kit/Graph"
import { graph, lines, parts, type Table } from "@effect-diagram/core/kit/Table"
import * as Part from "@effect-diagram/doc/Part"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import type { Flowchart } from "./model.ts"

/** An invisible line (`~~~`) only spaces its ends, as Mermaid's does: the layout places it and nothing is drawn. */
export const unmarked: Diagram.Unmarked<Flowchart> = (model, part) =>
  part.collection === "edges" &&
  Array.some(
    Array.zip(Part.keysOf(model.edges, Kit.EDGES), model.edges),
    ([key, e]) => key === part.id && e.line === "invisible"
  )

/** The forms flowchart and swimlane share. */
export const forms: ReadonlyArray<Fit.Form<Flowchart>> = [
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) }
]

/** Flowchart's table, which swimlane draws with lanes. */
export const flow: Table<Flowchart> = {
  name: "flowchart",
  kind: "flowchart",
  counts: (m) => [[m.nodes.length, "step", "steps"], [m.edges.length, "line", "lines"]],
  within: (m) => [m.groups?.length ?? 0, "group", "groups"],
  names: (m) => m.nodes,
  parts: (m) => [
    ...parts("nodes", m.nodes, ({ group, shape = "box" }) => ({ in: group, shape })),
    ...parts("groups", m.groups, () => ({ holds: true }))
  ],
  lines: (m) =>
    lines("edges", "line", m.edges, ({ head = "arrow", line = "solid", tail = "none" }) => ({ head, line, tail })),
  forms: /*#__PURE__*/ Array.append(forms, {
    name: "rail",
    settings: () => ({ engine: "rail", edgeLabels: "inline" })
  }),
  engines: [Layout.layered, Layout.stress, Layout.grid, Layout.tree, Layout.manual, Layout.rail],
  visual: true
}

export const drawable: Diagram.Drawable<Flowchart> = /*#__PURE__*/ graph(flow)
