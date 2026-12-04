/**
 * A graph's needs before layout, for a form's `needs` (`Fit.Form.needs`): the kit's measured parts against the
 * layered engine's ranks. Its own module, so the kit reaches the engine only through the composer, and only a type
 * whose forms say what they need loads this.
 */
import * as Layered from "../engines/layered.ts"
import type * as Fit from "../Fit.ts"
import type * as Layout from "../Layout.ts"
import * as Compose from "./compose.ts"
import type { Prepared } from "./graph.ts"

/**
 * A level's least width: laid out by the layered engine with no rules, its ranks' extent left to right, its widest
 * rank's row top to bottom; by any other engine, its widest part, which any placement spans.
 */
const least = (g: Layout.Graph, s: Layout.Spacing, engine: Layout.Engine): number => {
  if (engine === Compose.layered && g.rules.length === 0) {
    return g.direction === "TB" || g.direction === "BT" ? Layered.rowExtent(g, s) : Layered.flowExtent(g, s)
  }
  let widest = 0
  for (const n of g.nodes) widest = Math.max(widest, n.width)
  return widest
}

/**
 * What a graph needs (`Fit.Form.needs`), from its measured parts before layout: laid out by the layered engine with no
 * rules but its groups' (a group's direction, engine or gap), at least its least width (each group's own inside its
 * parent's, as the composer lays them out) or its title, and the margins (the frame never draws narrower); its
 * smallest text at most its nodes' labels' and its groups' captions'. Otherwise nothing.
 */
export const needs = (p: Prepared): Fit.Need => {
  const { graph: g, margin, title } = p
  if (p.picked.engine !== Compose.layered || g.rules.some((r) => r._tag !== "Group")) {
    return { width: 0, smallestText: 0 }
  }
  let smallest = Infinity
  for (const t of [...p.nodes, ...p.groups]) {
    if (t.s.hidden !== true && t.text?.lines.some((l) => l !== "")) smallest = Math.min(smallest, t.font.size)
  }
  const width = g.groups.length === 0
    ? least(g, p.spacing, Compose.layered)
    : Compose.leastWidth(Compose.layered, g, p.spacing, least) ?? 0
  return { width: Math.max(width, title?.width ?? 0) + 2 * margin, smallestText: smallest === Infinity ? 0 : smallest }
}
