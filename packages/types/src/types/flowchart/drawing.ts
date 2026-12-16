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
import type * as Scene from "@effect-diagram/scene/Scene"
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
 * The drawing's scene under a type's name: flowchart gives it as a visual (kit/Draw's `pictured`), swimlane as it is.
 * `measured`: what the attempt's `needs` measured, when it did (flowchart's); `adjust`: the type's change to the spec
 * for the attempt (swimlane's narrow lanes).
 */
export const drawingOf = (
  type: string,
  measured?: typeof known,
  adjust?: (spec: Kit.Spec, context: Diagram.DrawEnv) => Kit.Spec
) =>
(model: Flowchart, context: Diagram.DrawEnv): Kernel.Run<Scene.Scene> => {
  const made = specAt(type, model, context)
  const [spec, problems] = [adjust?.(made.spec, context) ?? made.spec, made.problems]
  return Kernel.map(
    Kit.draw(spec, context, undefined, measured?.(spec, context)),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

/** A model's spec for the kit, with the problems found building it. */
interface Made {
  readonly model: Flowchart
  readonly type: string
  readonly spec: Kit.Spec
  readonly problems: ReadonlyArray<Problem.Problem>
}

/**
 * What a form's `needs` made and measured, by the attempt's settings: Fit hands an attempt's needs and its draw the
 * same model and the same settings object, and the pipeline the same members around them. A pure memo: a draw finds
 * the spec its own attempt made, checked against its model, type and context, and builds one when it finds none, so
 * no draw sees another's (two draws running at once each keep their own attempt's).
 */
const measures = /*#__PURE__*/ new WeakMap<
  object,
  Made & { readonly context: Diagram.DrawEnv; readonly p: Kit.Prepared }
>()

/** What a form needs, `bound` read from the measured parts before layout, which the attempt's draw then takes. */
export const needsOf =
  (type: string, bound: (p: Kit.Prepared) => Fit.Need) => (model: Flowchart, context: Diagram.DrawEnv): Fit.Need => {
    const made = specOf(type, model)
    const p = Kit.prepare(made.spec, context)
    measures.set(context.settings, { ...made, context, p })
    return bound(p)
  }

/** The spec of a model for an attempt: the one its `needs` made, else a new one. */
const specAt = (type: string, model: Flowchart, context: Diagram.DrawEnv): Made => {
  const m = measures.get(context.settings)
  return m !== undefined && m.model === model && m.type === type ? m : specOf(type, model)
}

/** What the attempt's `needs` measured, when it measured this spec in a context of the same members. */
export const known = (spec: Kit.Spec, context: Diagram.DrawEnv): Kit.Prepared | undefined => {
  const m = measures.get(context.settings)
  const same = m?.spec === spec && Array.every(Record.toEntries(context), ([k, v]) => Reflect.get(m.context, k) === v)
  return same ? m.p : undefined
}

/** The kit's spec of a model and the problems found building it, built anew. */
const specOf = (type: string, model: Flowchart): Made => {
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
  return { model, type, spec, problems }
}
