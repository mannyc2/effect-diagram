/**
 * Entity-relationship diagram. An entity is a box: its name, then a compartment of its attributes, one a row, its
 * type, name, keys and comment in columns. A relationship ends in crow's-foot marks, the most of that end beside the
 * entity and the least past it: a bar for one, a ring for zero, a foot for many, one bar for a parent. It is solid
 * when identifying and dashed when not.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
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

export const drawable: Diagram.Drawable<ErDiagram> = /*#__PURE__*/ graph<ErDiagram>({
  name: "er",
  kind: "entity-relationship diagram",
  counts: (m) => [[m.entities.length, "entity", "entities"], [m.relationships.length, "relationship", "relationships"]],
  names: (m) => m.entities,
  parts: (m) => [
    ...parts("entities", m.entities, ({ attributes = [], frame }) => ({
      in: frame,
      sections: attributes.length === 0 ? undefined : [Array.map(attributes, ({ comment, keys = [], name, type }) => {
        const k = Array.join(keys, ", ")
        return [type, name, ...(comment === undefined ? (k === "" ? [] : [k]) : [k, comment])]
      })]
    })),
    ...parts("frames", m.frames, () => ({ holds: true }))
  ],
  lines: (m) =>
    lines("relationships", "relationship", m.relationships, (r) => ({
      line: r.identifying === false ? "dotted" : "solid",
      head: r.toCardinality,
      tail: r.fromCardinality
    })),
  markers
})
