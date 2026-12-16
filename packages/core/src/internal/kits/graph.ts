/**
 * The drawing kit for graph-family types (flowchart first; state, class, ER, C4, architecture, block, requirement
 * and mind map share it). It measures every label once, sizes each shape round its label from the look's outline,
 * builds a `Layout.Graph` keyed by part keys (groups as nested boxes, rules with ids and selectors expanded), runs
 * the chosen engine as one resumable run, applies `Nudge`, and paints with the look's tokens: cards with 1 px
 * borders, 1.5 px lines with heads whose tips sit on the target's outline, labels on a canvas halo placed clear of
 * nodes and of each other (a parallel line bows aside and a self loop's label sits outside its loop), groups as
 * tinted boxes with captions. Edge labels go inline, or as numbered notes under the drawing. Layout problems are
 * deduplicated by code and `at`. Schema-free.
 *
 * Its stages: graphPrepare.ts (the spec, measured), graphArrange.ts (before and after layout) and graphPaint.ts
 * (painting and the frame), on graphGeometry.ts.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Part from "@effect-diagram/doc/Part"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type { DrawEnv, Form } from "../run/diagramTypes.ts"
import { type Arranged, arranged, place } from "./graphArrange.ts"
import { canvas, frame, paintGroupsAndLines, paintNodes, placeLabels } from "./graphPaint.ts"
import { prepare, type Prepared, type Spec, STACKED } from "./graphPrepare.ts"
/** How a graph type's `edges` are keyed, as the catalog keys them: an id, else `from->to`, else `#index`. */
export const EDGES: Part.Keying = { key: "edges", ends: ["from", "to"] }

/** What the kit draws of a look rule's shaping fields: words' size, weight and face, node shapes, and line ends. */
export const DRAWS: ReadonlyArray<Look.Shaping> = ["size", "weight", "font", "shape", "head", "tail"]

/**
 * Draws a graph spec: measure and size, lay out as one resumable run, place, paint, frame. `arrange` sees the
 * measured parts and the engine picked, and may grow nodes and add rules before layout (block's cells). `prepared`:
 * the spec already measured in this context, as a form's `needs` measured it.
 */
export const draw = (
  spec: Spec,
  context: DrawEnv,
  arrange?: (p: Prepared) => Arranged,
  prepared?: Prepared
): Kernel.Run<Scene.Scene> => {
  const first = prepared ?? prepare(spec, context)
  const p = arrange === undefined ? first : arranged(first, arrange(first))
  return Kernel.map(p.picked.engine.run(p.graph, p.spacing, { engines: p.engines }), (placed) => {
    const at = place(p, placed)
    const c = canvas()
    paintGroupsAndLines(p, at, c)
    paintNodes(p, at, c)
    placeLabels(p, at, c)
    return frame(p, at, c)
  })
}

/**
 * A graph's forms, each filling only what the author left unset: tall, wide, narrow (labels as notes), and stacked
 * (as narrow, one box a row in one column, groups one under another in it, a line past the next box routed beside
 * the column) where boxes side by side would scroll.
 */
export const forms: ReadonlyArray<Form<unknown>> = [
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) },
  { name: "stacked", settings: () => ({ direction: "TB", edgeLabels: "notes", rules: STACKED }) }
]

/**
 * A graph's engines: layered first (the default), then manual. Grid is the host's to offer by name
 * (`Layout.register([Layout.grid])`) for a model that names it, so a class diagram never loads it; the types that run
 * it (architecture, block, c4, swimlane, flowchart) list it themselves.
 */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.layered, Layout.manual]
