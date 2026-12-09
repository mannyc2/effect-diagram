/** Placement quality metrics (crossings, total edge length, bends, area, aspect ratio). Plain. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { sample } from "./geom.ts"
import type * as Layout from "./layoutTypes.ts"
import { v } from "./place.ts"

const crosses = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean => {
  for (let i = 0; i + 3 < a.length; i += 2) {
    const [x1, y1, dx1, dy1] = [v(a, i), v(a, i + 1), v(a, i + 2) - v(a, i), v(a, i + 3) - v(a, i + 1)]
    for (let j = 0; j + 3 < b.length; j += 2) {
      const [x3, y3, dx2, dy2] = [v(b, j), v(b, j + 1), v(b, j + 2) - v(b, j), v(b, j + 3) - v(b, j + 1)]
      const d = dx1 * dy2 - dy1 * dx2
      if (d === 0) continue
      const t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / d
      const u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / d
      if (t >= 0 && t < 1 && u >= 0 && u < 1) return true
    }
  }
  return false
}

export const quality = (graph: Layout.Graph, placed: Layout.Placed) => {
  const lines = Array.map(placed.routes, (r) => sample(r))
  let [crossings, length] = [0, 0]
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? []
    for (let k = 0; k + 3 < l.length; k += 2) length += Math.hypot(v(l, k + 2) - v(l, k), v(l, k + 3) - v(l, k + 1))
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [graph.edges[i], graph.edges[j]]
      if (a && b && (a.from === b.from || a.to === b.to || a.from === b.to || a.to === b.from)) continue
      if (crosses(l, lines[j] ?? [])) crossings++
    }
  }
  const bends = Number.sumAll(Array.map(placed.routes, (r) => Math.max(0, (r.length - 2) / 6 - 1)))
  const { height, width } = placed
  return {
    crossings,
    length,
    bends,
    area: width * height,
    aspect: width === 0 || height === 0 ? 1 : Math.max(width / height, height / width)
  }
}
