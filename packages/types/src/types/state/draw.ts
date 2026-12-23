/**
 * State diagram. A state is a rounded box with its name, and its details under a rule; a start is a filled dot, an end
 * a ringed one, a choice a small rhombus, a fork or join a filled bar. A composite is a box around the states inside
 * it, a concurrent region an untitled box inside its composite.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Array from "effect/Array"
import type { StateDiagram } from "./model.ts"

/** The kinds drawn as a mark with no words: each one's shape. */
const MARKS = { start: "sm-circ", end: "fr-circ", choice: "choice", fork: "fork", join: "fork" }
const BAR = { fill: "strong", stroke: "strong" }

export const drawable: Diagram.Drawable<StateDiagram> = /*#__PURE__*/ graph<StateDiagram>({
  name: "state",
  kind: "state diagram",
  counts: (m) => [[m.states.length, "state", "states"], [m.transitions.length, "transition", "transitions"]],
  names: (m) => Array.filter(m.states, (s) => s.kind === undefined),
  parts: ({ states }) =>
    parts("states", states, ({ details, id, kind, label = id }) => {
      if (Array.some(states, (s) => s.parent === id)) {
        return { holds: true, label: kind === "region" ? undefined : label }
      }
      if (kind !== undefined && kind !== "region") {
        return { label: "", shape: MARKS[kind], style: MARKS[kind] === "fork" ? BAR : undefined }
      }
      return { label, shape: "round", sections: details && !kind ? [Array.map(details, (d) => [d])] : undefined }
    }),
  lines: (m) => lines("transitions", "transition", m.transitions, () => ({})),
  notesInside: true,
  // A choice is a rhombus, whatever the look draws `diamond` as.
  shapes: { choice: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" } },
  // Tighter side padding in the narrow forms lets a three-state rank fit 390 px at scale 1.
  narrow: (_, { look }) => 10 * look.metrics.font.size
})
