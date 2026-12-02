// A page that draws flowcharts from models it already holds: the type's Schema-free drawable through the plain
// door (measure, layout with the layered, grid, manual and rail engines, fit, paint) and the SVG writer. What step
// 7's draw path costs a page; it holds no effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import { drawable } from "effect-diagram/types/flowchart/draw"
import type { Flowchart } from "effect-diagram/types/flowchart/model"

/** The model as an SVG string fitted to `width` (the look's reading width when absent). */
export const svg = (model: Flowchart, width?: number): string =>
  Svg.write(Diagram.drawSync(drawable)(model, { width }).scene)
