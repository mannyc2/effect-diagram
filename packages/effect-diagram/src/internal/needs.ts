/**
 * A graph's needs before layout, for a form's `needs` (`Fit.Form.needs`): the kit's measured parts against the
 * layered engine's ranks. Its own module, so the kit reaches the engine only through the composer, and only a type
 * whose forms say what they need loads this.
 */
import * as Layered from "../engines/layered.ts"
import type * as Fit from "../Fit.ts"
import * as Compose from "./compose.ts"
import type { Prepared } from "./graph.ts"

/**
 * What a graph needs (`Fit.Form.needs`), from its measured parts before layout: laid out left to right by the
 * layered engine, with no groups and no rules, at least its ranks' extent or its title, and the margins (the frame
 * never draws narrower); its smallest text at most its nodes' labels'. Otherwise nothing.
 */
export const needs = (p: Prepared): Fit.Need => {
  const { graph: g, margin, title } = p
  if (p.picked.engine !== Compose.layered || g.groups.length + g.rules.length > 0 || p.tb) {
    return { width: 0, smallestText: 0 }
  }
  let smallest = Infinity
  for (const n of p.nodes) {
    if (n.s.hidden !== true && n.text.lines.some((l) => l !== "")) smallest = Math.min(smallest, n.font.size)
  }
  const width = Math.max(Layered.flowExtent(g, p.spacing), title?.width ?? 0) + 2 * margin
  return { width, smallestText: smallest === Infinity ? 0 : smallest }
}
