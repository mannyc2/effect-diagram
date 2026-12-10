/**
 * Entity-relationship diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * An entity is a box: its name, then a compartment of its attributes, one a row, its type, name, keys and comment set
 * in columns. A relationship ends in crow's-foot marks, the most of that end beside the entity and the least past it:
 * a bar for one, a ring for zero, a foot for many, one bar for a parent. It is solid when identifying and dashed when
 * not. Frames are nested boxes, and a relationship may end at one.
 *
 * Forms, each filling only what the author left unset: `tall` (top to bottom, Mermaid's default), `wide` (left to
 * right), `narrow` (top to bottom, line labels as numbered notes), `stacked` (one box a row in one column).
 * Engines: the graph kit's, layered (the default) and manual; grid when the host offers it by name
 * (`Layout.register([Layout.grid])`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { counted } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import type { ErDiagram } from "./model.ts"

// The marks in a box 24 px along the line (1 at the entity) and across: bars 12 px, a foot 12 deep, a ring 9 px wide.
// Each open mark is one stroke that runs back along the line (y 0.5) between its pieces, so it is one path in the
// drawing, not one a piece; on a dashed line those stretches show solid.
const BAR = "M0.71 0.25L0.71 0.75"
const FOOT = "M1 0.21L0.5 0.5L1 0.5L0.5 0.5L1 0.79"
const RING = "M0.08 0.5C0.08 0.395 0.165 0.31 0.27 0.31C0.375 0.31 0.46 0.395 0.46 0.5" +
  "C0.46 0.605 0.375 0.69 0.27 0.69C0.165 0.69 0.08 0.605 0.08 0.5Z"
/** The ends an ER diagram draws, by cardinality. */
const markers = {
  "only-one": { path: `${BAR}L0.71 0.5L0.5 0.5L0.5 0.25L0.5 0.75`, size: 24, filled: false },
  "zero-or-one": { path: BAR + RING, size: 24, filled: false },
  "one-or-more": { path: `${FOOT}L0.5 0.5L0.33 0.5L0.33 0.25L0.33 0.75`, size: 24, filled: false },
  "zero-or-more": { path: FOOT + RING, size: 24, filled: false },
  parent: { path: BAR, size: 24, filled: false }
}

/** Alt text: the title, the counts, and the first entities. */
export const describe = (model: ErDiagram): string => {
  const head = model.title === undefined ? "An entity-relationship diagram" : `${model.title}: an ER diagram`
  const first = Array.join(Array.map(model.entities.slice(0, 4), (e) => e.label ?? e.id), "; ")
  const [entities, relationships] = [model.entities.length, model.relationships.length]
  const counts = `${counted(entities, "entity", "entities")} and ${
    counted(relationships, "relationship", "relationships")
  }`
  return `${head} of ${counts}${first === "" ? "" : `: ${first}`}.`
}

export const drawing: Diagram.Drawing<ErDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const ids = new Set(Array.map(model.entities, (e) => e.id))
  const frames = new Set(Array.map(model.frames ?? [], (f) => f.id))
  const group = (f: string | undefined) => (f !== undefined && frames.has(f) ? `frames/${f}` : undefined)
  const end = (id: string) => (ids.has(id) ? `entities/${id}` : group(id))
  const nodes = Array.map(model.entities, (e): Kit.NodeSpec => ({
    key: `entities/${e.id}`,
    id: e.id,
    element: e,
    group: group(e.frame),
    label: e.label ?? e.id,
    shape: "box",
    sections: e.attributes === undefined || e.attributes.length === 0 ? undefined : [Array.map(e.attributes, (a) => {
      const k = a.keys === undefined ? "" : Array.join(a.keys, ", ")
      return [a.type, a.name, ...(a.comment === undefined ? (k === "" ? [] : [k]) : [k, a.comment])]
    })]
  }))
  const keys = Part.keysOf(model.relationships, { key: "relationships", ends: ["from", "to"] })
  const edges = Array.flatMap(model.relationships, (r, i): Array<Kit.EdgeSpec> => {
    const [id, from, to] = [keys[i] ?? "", end(r.from), end(r.to)]
    if (from === undefined || to === undefined) {
      return Kit.missingEnd(problems, "relationships", id, from === undefined, "relationship", "entity")
    }
    return [{
      key: `relationships/${id}`,
      id,
      element: r,
      from,
      to,
      line: r.identifying === false ? "dotted" : "solid",
      head: r.toCardinality,
      tail: r.fromCardinality,
      label: r.label
    }]
  })
  const groups = Array.map(model.frames ?? [], (f) => ({
    key: `frames/${f.id}`,
    id: f.id,
    element: f,
    label: f.label ?? f.id,
    parent: group(f.parent)
  }))
  const description = model.description ?? describe(model)
  return Kit.draw({ type: "er", title: model.title, description, nodes, edges, groups, markers, problems }, context)
}

export const forms: ReadonlyArray<Fit.Form<ErDiagram>> = Kit.forms

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

export const drawable: Diagram.Drawable<ErDiagram> = { name: "er", drawing, forms, engines, draws: Kit.DRAWS }
