/**
 * The drawing kit for graph-family types (flowchart first; state, class, ER, C4, architecture, block, requirement
 * and mind map share it). It measures every label once, sizes each shape round its label from the look's outline,
 * builds a `Layout.Graph` keyed by part keys (groups as nested boxes, rules with ids and selectors expanded), runs
 * the chosen engine, applies `Nudge`, and paints with the look's tokens: cards with 1 px
 * borders, 1.5 px lines with heads whose tips sit on the target's outline, labels on a canvas halo placed clear of
 * nodes and of each other (a parallel line bows aside and a self loop's label sits outside its loop), groups as
 * tinted boxes with captions. Edge labels go inline, or as numbered notes under the drawing. Layout problems are
 * deduplicated by code and `at`. Schema-free.
 *
 * With it, a warning for a part left out and the hollow triangle of a generalisation.
 *
 * Its stages: graphPrepare.ts (the spec of graphSpec.ts, measured), graphArrange.ts (before and after layout), graphNode.ts
 * (a node's size and its marks) and graphPaint.ts (groups, lines, labels and the frame), on graphGeometry.ts.
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import type { DrawAttempt, Form } from "../run/diagramTypes.ts"
import { type Arranged, arranged, place } from "./graphArrange.ts"
import { canvas, paintNodes } from "./graphNode.ts"
import { frame, paintGroupsAndLines, placeLabels } from "./graphPaint.ts"
import { prepare, type Prepared, STACKED } from "./graphPrepare.ts"
import type { Spec } from "./graphSpec.ts"

/** How a graph type's `edges` are keyed, as the catalog keys them: an id, else `from->to`, else `#index`. */
export const EDGES: Part.Keying = { key: "edges", ends: ["from", "to"] }

/** What the kit draws of a look rule's shaping fields: words' size, weight and face, node shapes, and line ends. */
export const DRAWS: ReadonlyArray<Look.Shaping> = ["size", "weight", "font", "shape", "head", "tail"]

/**
 * Draws a graph measured already (`prepare`), as a form's `needs` measures it: lay out, place, paint, frame. `arrange`
 * sees the measured parts and the engine picked, and may grow nodes and add rules before layout (block's cells).
 */
export const drawPrepared = (
  first: Prepared,
  arrange?: (p: Prepared) => Arranged
): Effect.Effect<Scene.Scene, Solver.LayoutError | Kernel.BudgetExceeded> => {
  const p = arrange === undefined ? first : arranged(first, arrange(first))
  return Effect.map(p.picked.engine.run(p.graph, p.spacing, { engines: p.engines }), (placed) => {
    const at = place(p, placed)
    const c = canvas(p.m)
    paintGroupsAndLines(p, at, c)
    paintNodes(p, at, c)
    placeLabels(p, at, c)
    return frame(p, at, c)
  })
}

/** Draws a graph spec: measures it, then as `drawPrepared`. */
export const draw = (spec: Spec, attempt: DrawAttempt, arrange?: (p: Prepared) => Arranged) =>
  drawPrepared(prepare(spec, attempt), arrange)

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

/** A hollow triangle marker shared by class inheritance and use-case generalization. */
export const TRIANGLE = { path: "M0 0L1 0.5L0 1Z", size: 10, filled: false } as const

/** Pushes an `omitted` warning onto `problems`. */
export const omit = (problems: Array<Problem.Problem>, at: string, message: string): [] => (
  problems.push(Problem.make("omitted", at, message)), []
)
