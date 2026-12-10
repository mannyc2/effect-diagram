/**
 * Flowchart's drawing under a type's name: flowchart's (`draw.ts`), and swimlane's, whose model is a flowchart's.
 * Internal: the package exports `drawing` from `draw.ts`, not this module. The kit's spec carries the type's name, so
 * a look rule's `type` selector picks the type drawn.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { counted } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import type { Flowchart } from "./model.ts"

export { DRAWS } from "@effect-diagram/core/kit/Graph"

const EDGES: Part.Keying = { key: "edges", ends: ["from", "to"] }

/** Alt text: the title, the counts, and the first steps. */
export const describe = (model: Flowchart): string => {
  const head = model.title === undefined ? "A flowchart" : `${model.title}: a flowchart`
  const groups = model.groups?.length ?? 0
  const first = Array.join(Array.map(model.nodes.slice(0, 4), (n) => n.label ?? n.id), "; ")
  const counts = `${counted(model.nodes.length, "step", "steps")} and ${counted(model.edges.length, "line", "lines")}${
    groups > 0 ? ` in ${counted(groups, "group", "groups")}` : ""
  }`
  return `${head} of ${counts}${first === "" ? "" : `, starting: ${first}`}.`
}

/**
 * The drawing under a type's name. `measured`: what the attempt's `needs` measured, when it did (flowchart's);
 * `adjust`: the type's change to the spec for the attempt (swimlane's narrow lanes).
 */
export const drawingOf = (
  type: string,
  measured?: typeof known,
  adjust?: (spec: Kit.Spec, context: Diagram.Context) => Kit.Spec
): Diagram.Drawing<Flowchart> =>
(model, context) => {
  const made = specOf(type, model)
  const [spec, problems] = [adjust?.(made.spec, context) ?? made.spec, made.problems]
  return Kernel.map(
    Kit.draw(spec, context, undefined, measured?.(spec, context)),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

/**
 * What a form's `needs` measured, by the attempt's settings: Fit hands an attempt's needs and its draw the same model
 * and the same settings object, and the pipeline the same members around them.
 */
const measures = /*#__PURE__*/ new WeakMap<object, { spec: Kit.Spec; context: Diagram.Context; p: Kit.Prepared }>()

/** What a form needs, `bound` read from the measured parts before layout, which the attempt's draw then takes. */
export const needsOf =
  (type: string, bound: (p: Kit.Prepared) => Fit.Need) => (model: Flowchart, context: Diagram.Context): Fit.Need => {
    const { spec } = specOf(type, model)
    const p = Kit.prepare(spec, context)
    measures.set(context.settings, { spec, context, p })
    return bound(p)
  }

/** What the attempt's `needs` measured, when it measured this spec in a context of the same members. */
export const known = (spec: Kit.Spec, context: Diagram.Context): Kit.Prepared | undefined => {
  const m = measures.get(context.settings)
  const same = m?.spec === spec && Array.every(Record.toEntries(context), ([k, v]) => Reflect.get(m.context, k) === v)
  return same ? m.p : undefined
}

/**
 * The kit's spec of a model and the problems found building it. The last is kept: a draw's forms, their needs and
 * their draws, all take the same model, and a drag's states are let go once drawn.
 */
// pattern-exception: PAT-14 — a pure memo of one entry, keyed by the model and the type: a WeakMap would keep a spec for every model still held (a board's history, a drag's states), and the draw reads it for each form, so it stays until a measurement clears one
// oxlint-disable-next-line effect-diagram/no-module-let
let last: { model: Flowchart; type: string; spec: Kit.Spec; problems: Array<Problem.Problem> } | undefined
const specOf = (type: string, model: Flowchart) => {
  if (last?.model === model && last.type === type) return last
  const problems: Array<Problem.Problem> = []
  const groupIds = new Set(Array.map(model.groups ?? [], (g) => g.id))
  const nodeIds = new Set(Array.map(model.nodes, (n) => n.id))
  const end = (id: string) => (nodeIds.has(id) ? `nodes/${id}` : groupIds.has(id) ? `groups/${id}` : undefined)
  const keys = Part.keysOf(model.edges, EDGES)
  const edges = Array.flatMap(model.edges, (e, i): Array<Kit.EdgeSpec> => {
    const [from, to] = [end(e.from), end(e.to)]
    if (from !== undefined && to !== undefined) {
      const { head = "arrow", line = "solid", tail = "none" } = e
      // A line spans 1 to 16 ranks; more (or fewer) is drawn at the nearest and reported.
      const length = e.length === undefined ? undefined : Number.clamp(e.length, { minimum: 1, maximum: 16 })
      if (length !== e.length) {
        problems.push(
          Problem.make(
            "unhonored",
            `/edges/${keys[i]}/length`,
            `the line ${keys[i]} spans ${length} ranks, not ${e.length}`
          )
        )
      }
      return [{
        key: `edges/${keys[i]}`,
        id: keys[i] ?? "",
        element: e,
        from,
        to,
        label: e.label,
        line,
        head,
        tail,
        length
      }]
    }
    const at = `/edges/${keys[i]}/${from === undefined ? "from" : "to"}`
    problems.push(Problem.make("omitted", at, `the line ${keys[i]} names no part; it is not drawn`))
    return []
  })
  const group = (g: string | undefined) => (g !== undefined && groupIds.has(g) ? `groups/${g}` : undefined)
  const spec: Kit.Spec = {
    type,
    title: model.title,
    description: model.description ?? describe(model),
    nodes: Array.map(model.nodes, (n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: n,
      label: n.label ?? n.id,
      shape: n.shape ?? "box",
      group: group(n.group),
      link: n.link
    })),
    edges,
    groups: Array.map(model.groups ?? [], (g) => ({
      key: `groups/${g.id}`,
      id: g.id,
      element: g,
      label: g.label ?? g.id,
      parent: group(g.parent)
    }))
  }
  return (last = { model, type, spec, problems })
}
