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
import type * as Layout from "../../Layout.ts"
import { drawingOf } from "./drawing.ts"
import type { Flowchart } from "./model.ts"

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
