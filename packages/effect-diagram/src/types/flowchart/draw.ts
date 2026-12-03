/**
 * Flowchart, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here. `drawable` is
 * what `Diagram.draw` takes, so a page that draws typed models imports this module and the model's type, and never
 * loads Schema.
 *
 * The drawing measures every label once, builds a `Layout.Graph` (groups as nested boxes, their own direction or
 * engine from `Group` rules, ports from `Port` rules), runs the chosen engine as a resumable kernel, then paints
 * with the look's tokens: tinted cards, two line weights, one type scale. Rules the engine does not honour land on
 * `scene.layout` as `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide`: direction LR, labels inline.
 * - `tall`: direction TB, labels inline, wrap narrower.
 * - `narrow`: direction TB, edge labels as numbered notes under the drawing (reported `moved-label`).
 * - `rail`: the `rail` engine, one column of stops, branches as indented runs (reported `form-changed`).
 *
 * Engines: layered (the default), grid, manual and rail. `stress` and `tree` are asked for by name and arrive with
 * steps 8f and 8d; until then a model naming one is drawn with layered and reported `unknown-engine`.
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
import type { Flowchart } from "./model.ts"

const EDGES = { key: "edges", id: "id", ends: ["from", "to"] as const }

/** Alt text: the title, the counts, and the first steps. */
const describe = (model: Flowchart): string => {
  const head = model.title === undefined ? "A flowchart" : `${model.title}: a flowchart`
  const groups = model.groups?.length ?? 0
  const first = model.nodes.slice(0, 4).map((n) => n.label ?? n.id).join("; ")
  const counts = `${model.nodes.length} steps and ${model.edges.length} lines${
    groups > 0 ? ` in ${groups} groups` : ""
  }`
  return `${head} of ${counts}${first === "" ? "" : `, starting: ${first}`}.`
}

/** The drawing under a type's name: flowchart's, and swimlane's, whose model is a flowchart's. */
export const drawingOf = (type: string): Diagram.Drawing<Flowchart> => (model, context) => {
  const problems: Array<Problem.Problem> = []
  const groupIds = new Set((model.groups ?? []).map((g) => g.id))
  const nodeIds = new Set(model.nodes.map((n) => n.id))
  const end = (id: string) => (nodeIds.has(id) ? `nodes/${id}` : groupIds.has(id) ? `groups/${id}` : undefined)
  const keys = keysOf(model.edges, EDGES)
  const edges = model.edges.flatMap((e, i): Array<Kit.EdgeSpec> => {
    const [from, to] = [end(e.from), end(e.to)]
    if (from !== undefined && to !== undefined) {
      const { head = "arrow", line = "solid", tail = "none" } = e
      // A line spans 1 to 16 ranks; more (or fewer) is drawn at the nearest and reported.
      const length = e.length === undefined ? undefined : Math.min(16, Math.max(1, e.length))
      if (length !== e.length) {
        problems.push({
          code: "unhonored",
          severity: "warning",
          at: `/edges/${keys[i]}/length`,
          message: `the line ${keys[i]} spans ${length} ranks, not ${e.length}`
        })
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
    problems.push({
      code: "omitted",
      severity: "warning",
      at,
      message: `the line ${keys[i]} names no part; it is not drawn`
    })
    return []
  })
  const group = (g: string | undefined) => (g !== undefined && groupIds.has(g) ? `groups/${g}` : undefined)
  const spec: Kit.Spec = {
    type,
    title: model.title,
    description: model.description ?? describe(model),
    nodes: model.nodes.map((n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: n,
      label: n.label ?? n.id,
      shape: n.shape ?? "box",
      group: group(n.group),
      link: n.link
    })),
    edges,
    groups: (model.groups ?? []).map((g) => ({
      key: `groups/${g.id}`,
      id: g.id,
      element: g,
      label: g.label ?? g.id,
      parent: group(g.parent)
    }))
  }
  return Run.map(
    Kit.draw(spec, context),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

export const drawing: Diagram.Drawing<Flowchart> = /*#__PURE__*/ drawingOf("flowchart")

export const forms: ReadonlyArray<Fit.Form<Flowchart>> = [
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) },
  { name: "rail", settings: () => ({ engine: "rail", edgeLabels: "inline" }) }
]

/** Layered first (the default), then grid, manual and rail; stress and tree arrive with steps 8f and 8d. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.layered, Compose.grid, Compose.manual, Compose.rail]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Flowchart> = { name: "flowchart", drawing, forms, engines }
