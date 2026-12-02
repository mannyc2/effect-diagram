/**
 * State diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A state is a rounded box with its name, and its details under a rule; a start is a filled dot, an end a ringed
 * one, a choice a small rhombus, a fork or join a filled bar. A composite is a box around the states inside it, a
 * concurrent region an untitled box inside its composite. Transitions are arrows with their labels; a note is the
 * look's note shape, joined to its state by a dotted line.
 *
 * Forms, each filling only what the author left unset: `tall` (top to bottom, Mermaid's default), `wide` (left to
 * right), `narrow` (top to bottom, line labels as numbered notes).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import { keysOf } from "../../internal/keys.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type { StateDiagram } from "./model.ts"

const TRANSITIONS = { key: "transitions", id: "id", ends: ["from", "to"] as const }
/** A choice is a rhombus, whatever the look draws `diamond` as. */
const shapes = { choice: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" } }
const SHAPES: Readonly<Record<string, string>> = { start: "sm-circ", end: "fr-circ", choice: "choice", fork: "fork" }

/** Alt text: the title, the counts, and the first states. */
const describe = (model: StateDiagram): string => {
  const head = model.title === undefined ? "A state diagram" : `${model.title}: a state diagram`
  const named = model.states.filter((s) => s.kind === undefined).slice(0, 4).map((s) => s.label ?? s.id).join("; ")
  const counts = `${model.states.length} states and ${model.transitions.length} transitions`
  return `${head} of ${counts}${named === "" ? "" : `: ${named}`}.`
}

export const drawing: Diagram.Drawing<StateDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const ids = new Set(model.states.map((s) => s.id))
  const held = new Set(model.states.flatMap((s) => (s.parent !== undefined && ids.has(s.parent) ? [s.parent] : [])))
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
      ...(s.details === undefined || kind !== undefined ? {} : { sections: [s.details.map((d) => [d])] }),
      ...(kind === "fork" ? { style: { fill: "strong", stroke: "strong" } } : {})
    })
  }
  const keys = keysOf(model.transitions, TRANSITIONS)
  const edges = model.transitions.flatMap((t, i): Array<Kit.EdgeSpec> => {
    const key = keys[i] ?? ""
    if (!ids.has(t.from) || !ids.has(t.to)) {
      const at = `/transitions/${key}/${ids.has(t.from) ? "to" : "from"}`
      problems.push({ code: "omitted", severity: "warning", at, message: `the transition ${key} names no state` })
      return []
    }
    const line = { label: t.label, line: "solid", head: "arrow", tail: "none" } as const
    return [{ key: `transitions/${key}`, id: key, element: t, from: `states/${t.from}`, to: `states/${t.to}`, ...line }]
  })
  for (const n of model.notes ?? []) {
    const key = `notes/${n.id}`
    nodes.push({ key, id: n.id, element: n, label: n.text, shape: "note", group: group(n.for) })
    if (n.for === undefined || !ids.has(n.for)) continue
    const line = { part: key, id: n.id, element: n, line: "dotted", head: "none", tail: "none" } as const
    edges.push({ ...line, key: `${key}#for`, from: key, to: `states/${n.for}` })
  }
  const description = model.description ?? describe(model)
  const spec: Kit.Spec = { type: "state", title: model.title, description, nodes, edges, groups, shapes }
  return Run.map(
    Kit.draw(spec, context),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

export const forms: ReadonlyArray<Fit.Form<StateDiagram>> = [
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) }
]

export const engines: ReadonlyArray<Layout.Engine> = [Compose.layered, Compose.grid, Compose.manual]

export const drawable: Diagram.Drawable<StateDiagram> = { name: "state", drawing, forms, engines }
