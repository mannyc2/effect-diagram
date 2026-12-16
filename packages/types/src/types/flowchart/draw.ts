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
 * Engines: layered (the default), then stress, grid, tree, manual and rail, asked for by name in `layout.engine`; a
 * name not among them is drawn with layered and reported `unknown-engine`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { pictured } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, drawingOf, DRAWS, known, needsOf } from "./drawing.ts"
import type { Flowchart } from "./model.ts"

const scene = /*#__PURE__*/ drawingOf("flowchart", known)

/** The drawing, given as a visual (contract C1, D1's pilot): its parts bound to their keys (`pictured`). */
export const drawing: Diagram.Drawing<Flowchart> = (model, context) => pictured(scene(model, context), context, DRAWS)

/** Each form but the last says what it needs from its measured parts before layout, so one that cannot fit is not laid out. */
const needs = /*#__PURE__*/ needsOf("flowchart", Kit.needs)

export const forms: ReadonlyArray<Fit.Form<Flowchart>> = [
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }), needs },
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }), needs },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }), needs },
  { name: "rail", settings: () => ({ engine: "rail", edgeLabels: "inline" }) }
]

/** Layered first (the default), then stress, grid, tree, manual and rail. */
export const engines: ReadonlyArray<Layout.Engine> = [
  Layout.layered,
  Layout.stress,
  Layout.grid,
  Layout.tree,
  Layout.manual,
  Layout.rail
]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Flowchart> = {
  name: "flowchart",
  describe,
  drawing,
  forms,
  engines,
  draws: DRAWS
}
