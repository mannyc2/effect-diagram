/**
 * State diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A state is a rounded box with its name, and its details under a rule; a start is a filled dot, an end a ringed
 * one, a choice a small rhombus, a fork or join a filled bar. A composite is a box around the states inside it, a
 * concurrent region an untitled box inside its composite. Transitions are arrows with their labels; a note is the
 * look's note shape, joined to its state by a dotted line.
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
import { counted, describeList } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import type { StateDiagram } from "./model.ts"

/** A choice is a rhombus, whatever the look draws `diamond` as. */
const shapes = { choice: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" } }
const SHAPES: Readonly<Record<string, string>> = { start: "sm-circ", end: "fr-circ", choice: "choice", fork: "fork" }

/** Alt text: the title, the counts, and the first states. */
export const describe = (model: StateDiagram): string =>
  describeList(
    model.title,
    "state diagram",
    `${counted(model.states.length, "state", "states")} and ${
      counted(model.transitions.length, "transition", "transitions")
    }`,
    Array.filter(model.states, (s) => s.kind === undefined)
  )

const heldOf = (model: StateDiagram, ids = new Set(Array.map(model.states, (s) => s.id))) =>
  new Set(Array.flatMap(model.states, (s) => (s.parent !== undefined && ids.has(s.parent) ? [s.parent] : [])))

export const drawing: Diagram.Drawing<StateDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const ids = new Set(Array.map(model.states, (s) => s.id))
  const held = heldOf(model, ids)
  const group = (p: string | undefined) => (p !== undefined && held.has(p) ? `states/${p}` : undefined)
  const nodes: Array<Kit.NodeSpec> = []
  const groups: Array<Kit.GroupSpec> = []
  for (const s of model.states) {
    const part = { key: `states/${s.id}`, id: s.id, element: s }
    if (held.has(s.id)) {
      groups.push({ ...part, label: s.kind === "region" ? undefined : s.label ?? s.id, parent: group(s.parent) })
      continue
    }
    const kind = s.kind === "join" ? "fork" : s.kind
    nodes.push({
      ...part,
      group: group(s.parent),
      link: s.link,
      label: kind === undefined || kind === "region" ? s.label ?? s.id : "",
      shape: SHAPES[kind ?? ""] ?? "round",
      ...(s.details !== undefined && kind === undefined && { sections: [Array.map(s.details, (d) => [d])] })
    })
  }
  const keys = Part.keysOf(model.transitions, { key: "transitions", ends: ["from", "to"] })
  const edges = Array.flatMap(model.transitions, (t, i): Array<Kit.EdgeSpec> => {
    const id = keys[i] ?? ""
    if (!ids.has(t.from) || !ids.has(t.to)) {
      return Kit.missingEnd(problems, "transitions", id, !ids.has(t.from), "transition", "state")
    }
    return [{
      key: `transitions/${id}`,
      id,
      element: t,
      from: `states/${t.from}`,
      to: `states/${t.to}`,
      label: t.label,
      line: "solid",
      head: "arrow",
      tail: "none"
    }]
  })
  Kit.addNotes(model.notes, nodes, edges, (id) => (ids.has(id) ? `states/${id}` : undefined), group)
  const description = model.description ?? describe(model)
  // In the narrow forms (notes below), tighter side padding lets a three-state rank fit 390 px at scale 1.
  const narrow = context.settings.edgeLabels === "notes" ? 10 * context.look.metrics.font.size : undefined
  return Kit.draw(
    { type: "state", title: model.title, description, nodes, edges, groups, shapes, problems, narrow },
    context
  )
}

export const forms: ReadonlyArray<Fit.Form<StateDiagram>> = Kit.forms

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

/** A fork and a join are filled bars, under the look's rules. */
const styles = (model: StateDiagram) => {
  const held = heldOf(model)
  return Array.flatMap(
    model.states,
    (s) => !held.has(s.id) && (s.kind === "fork" || s.kind === "join") ? [[`states/${s.id}`, BAR] as const] : []
  )
}
const BAR: Look.Style = { fill: "strong", stroke: "strong" }

export const drawable: Diagram.Drawable<StateDiagram> = {
  name: "state",
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS,
  styles
}
