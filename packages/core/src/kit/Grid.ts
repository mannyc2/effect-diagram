/**
 * Parts in rows and columns, as Mermaid's block and C4 diagrams place them, for the manual engine: each grid fills its
 * columns in order, a part across as many as it spans (wrapping to the next row when the row has too few left), a
 * column as wide as its widest part's share and a row as tall as its tallest. A grid inside a grid (a group, or a
 * frame of nothing round a run of parts) is sized from its own parts first. A type hands `arrange` to kit/Graph's
 * `draw` as its arrangement.
 *
 * @since 1.0.0
 */
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Arranged, Prepared } from "./Graph.ts"

/** A cell's part: its key, whether it holds a grid of its own, and whether it grows to fill its cells. */
export interface Item {
  /** Its part key. */
  readonly key: string
  /** Whether it holds a grid of its own (a group, or a frame round a run of parts). */
  readonly grid: boolean
  /** Whether it grows to fill its cells. */
  readonly fill: boolean
  /** How many columns it spans, held to its grid's. */
  span: number
  /** Its column, once placed. */
  col: number
  /** Its row, once placed. */
  row: number
  /** Its width, once sized. */
  w: number
  /** Its height, once sized. */
  h: number
}
/** A part for a grid, across `span` columns (one by default), not yet sized or placed. */
export const item = (key: string, grid: boolean, fill: boolean, span = 1): Item => ({
  key,
  grid,
  fill,
  span,
  col: 0,
  row: 0,
  w: 0,
  h: 0
})

interface Grid {
  readonly C: number
  readonly colW: number
  readonly rowH: ReadonlyArray<number>
  readonly w: number
  readonly h: number
}

/**
 * Each part's cells as a pin at their middle, and its size when it fills them: for the manual engine only. `kids` are
 * each grid's parts by its key (`""` the top), `columns` each grid's columns (absent, all in one row); with `stretch`, a
 * grid's columns and rows grow to fill the cells it is in. `gaps` are the room between columns and between rows
 * (absent, the node spacing).
 */
export const arrange = (
  kids: ReadonlyMap<string, ReadonlyArray<Item>>,
  columns: ReadonlyMap<string, number | undefined>,
  stretch: boolean,
  p: Prepared,
  [gap, down]: readonly [number, number] = [p.spacing.node, p.spacing.node]
): Arranged => {
  if (p.picked.engine.name !== "manual") return {}
  const size = new Map(Array.map(p.nodes, (n) => [n.key, [n.w, n.h] as const]))
  const box = new Map(Array.map(p.graph.groups, (g) => [g.id, g] as const))
  const room = (key: string) => {
    const g = box.get(key)
    return [g?.padding ?? 0, g?.label === undefined ? 0 : g.label.height + 4, g?.label?.width ?? 0] as const
  }
  const grids = new Map<string, Grid>()
  const natural = (c: string, seen: ReadonlySet<string>): Grid => {
    const items = kids.get(c) ?? []
    for (const it of items) {
      if (it.grid && !seen.has(it.key)) {
        const inner = natural(it.key, new Set(seen).add(it.key))
        const [pad, cap, wide] = room(it.key)
        ;[it.w, it.h] = [Math.max(inner.w, wide) + 2 * pad, inner.h + 2 * pad + cap]
      } else [it.w, it.h] = size.get(it.key) ?? [0, 0]
    }
    const C = Math.max(1, columns.get(c) ?? Number.sumAll(Array.map(items, (it) => it.span)))
    let [col, row] = [0, 0]
    for (const it of items) {
      it.span = Math.min(it.span, C)
      if (col + it.span > C) [col, row] = [0, row + 1]
      ;[it.col, it.row, col] = [col, row, col + it.span]
    }
    const colW = Math.max(
      0,
      Number.ReducerMax.combineAll(Array.map(items, (it) => (it.w - (it.span - 1) * gap) / it.span))
    )
    const rowH = items.length === 0 ? [] : globalThis.Array.from({ length: row + 1 }, () => 0)
    for (const it of items) rowH[it.row] = Math.max(rowH[it.row] ?? 0, it.h)
    const h = Number.sumAll(rowH) + Math.max(0, rowH.length - 1) * down
    const grid = { C, colW, rowH, w: C * colW + (C - 1) * gap, h }
    grids.set(c, grid)
    return grid
  }
  const sizes = new Map<string, readonly [number, number]>()
  const rules: Array<Layout.Rule> = []
  const place = (c: string, x0: number, y0: number, W: number, H: number) => {
    const g = grids.get(c)
    if (g === undefined) return
    const colW = stretch ? Math.max(g.colW, (W - (g.C - 1) * gap) / g.C) : g.colW
    const extra = !stretch || g.rowH.length === 0 ? 0 : Math.max(0, H - g.h) / g.rowH.length
    // Each row's top, from the running sum of the rows above it (one more, the foot, is never read).
    const tops = Array.map(Array.scan(g.rowH, 0, (a, b) => a + b + extra + down), (t) => y0 + t)
    for (const it of kids.get(c) ?? []) {
      const [x, y] = [x0 + it.col * (colW + gap), tops[it.row] ?? y0]
      const [w, h] = [it.span * colW + (it.span - 1) * gap, (g.rowH[it.row] ?? 0) + extra]
      if (it.grid) {
        const [pad, cap] = room(it.key)
        if (grids.has(it.key)) place(it.key, x + pad, y + pad + cap, w - 2 * pad, h - 2 * pad - cap)
        grids.delete(it.key)
      } else if (size.has(it.key)) {
        if (it.fill) sizes.set(it.key, [w, h])
        rules.push({ _tag: "Pin", part: it.key, x: x + w / 2, y: y + h / 2 })
      }
    }
  }
  const top = natural("", new Set())
  place("", 0, 0, top.w, top.h)
  return { sizes, rules }
}
