/**
 * A graph's needs before layout, for a form's `needs` (`Fit.Form.needs`): the kit's measured parts against the
 * layered engine's least width (`Layout.leastWidth`).
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import type * as Fit from "../../Fit.ts"
import type { Prepared } from "./graphPrepare.ts"

/**
 * What a graph needs (`Fit.Form.needs`), from its measured parts before layout: laid out by the layered engine with no
 * rules but its groups' (a group's direction, engine or gap), at least its least width (each group's own inside its
 * parent's, as the composer lays them out) or its title, and the margins (the frame never draws narrower); its
 * smallest text at most its nodes' labels' and its groups' captions'. Otherwise nothing.
 */
export const needs = (p: Prepared): Fit.Need => {
  const { graph: g, margin, title } = p
  if (p.picked.engine.name !== Layout.layered.name || Array.some(g.rules, (r) => r._tag !== "Group")) {
    return { width: 0, smallestText: 0 }
  }
  let smallest = Infinity
  for (const t of [...p.nodes, ...p.groups]) {
    if (t.s.hidden !== true && t.text !== undefined && Array.some(t.text.lines, (l) => l !== "")) {
      smallest = Math.min(smallest, t.font.size)
    }
  }
  const width = Layout.leastWidth(Layout.layered, g, p.spacing, { engines: p.engines })
  return { width: Math.max(width, title?.width ?? 0) + 2 * margin, smallestText: smallest === Infinity ? 0 : smallest }
}
