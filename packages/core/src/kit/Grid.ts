/**
 * Parts in rows and columns, as Mermaid's block and C4 diagrams place them, for the manual engine: each grid fills its
 * columns in order, a part across as many as it spans (wrapping to the next row when the row has too few left), a
 * column as wide as its widest part's share and a row as tall as its tallest. A grid inside a grid (a group, or a
 * frame of nothing round a run of parts) is sized from its own parts first. A type hands `arrange` to kit/Graph's
 * `draw` as its arrangement.
 *
 * Columns are `"equal"` (Mermaid's block: every column as wide as the widest part's share) or `"fit"` (each column a
 * track of its own, as wide as its widest one-column part, and a part across several widening only the tracks it
 * spans). Fitting tracks is a bounded fixpoint (`fitTracks`): a spanning part's shortfall is shared among its tracks
 * in proportion to their widths, which can short another spanning part, so it repeats until every part fits or the
 * passes run out, when the shortfall left is shared evenly, which always fits.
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
  /** Each column's width. */
  readonly colW: ReadonlyArray<number>
  readonly rowH: ReadonlyArray<number>
  readonly w: number
  readonly h: number
}

/** How a grid's columns take their widths: all as wide as the widest share, or each its own track. */
export type Tracks = "equal" | "fit"

/** The passes `fitTracks` takes before it shares what is left evenly. */
const PASSES = 8

/**
 * Column widths for parts across `span` columns from `col` (each `w` wide, `gap` between columns), as a bounded
 * fixpoint: each column as wide as its widest one-column part, then each spanning part's shortfall shared among the
 * columns it spans in proportion to their widths (evenly among columns of no width), repeated until no part falls
 * short or `PASSES` run out, when each part's shortfall is shared evenly: widths only grow, so a part that fits keeps
 * fitting, and the last pass leaves none short. Says how many passes it took.
 */
export const fitTracks = (
  C: number,
  items: ReadonlyArray<{ readonly col: number; readonly span: number; readonly w: number }>,
  gap: number
): { readonly widths: ReadonlyArray<number>; readonly passes: number } => {
  const widths = globalThis.Array.from({ length: C }, () => 0)
  for (const it of items) if (it.span === 1) widths[it.col] = Math.max(widths[it.col] ?? 0, it.w)
  const spanning = Array.filter(items, (it) => it.span > 1)
  const short = (it: { readonly col: number; readonly span: number; readonly w: number }) => {
    let have = (it.span - 1) * gap
    for (let c = it.col; c < it.col + it.span; c++) have += widths[c] ?? 0
    return it.w - have
  }
  for (let pass = 1; pass <= PASSES; pass++) {
    let changed = false
    for (const it of spanning) {
      const need = short(it)
      if (!(need > 1e-9)) continue
      changed = true
      let total = 0
      for (let c = it.col; c < it.col + it.span; c++) total += widths[c] ?? 0
      for (let c = it.col; c < it.col + it.span; c++) {
        widths[c] = (widths[c] ?? 0) + (total > 0 ? (need * (widths[c] ?? 0)) / total : need / it.span)
      }
    }
    if (!changed) return { widths, passes: pass }
  }
  for (const it of spanning) {
    const need = short(it)
    if (need > 0) { for (let c = it.col; c < it.col + it.span; c++) widths[c] = (widths[c] ?? 0) + need / it.span }
  }
  return { widths, passes: PASSES + 1 }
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
  [gap, down]: readonly [number, number] = [p.spacing.node, p.spacing.node],
  tracks: Tracks = "equal"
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
        it.w = Math.max(inner.w, wide) + 2 * pad
        it.h = inner.h + 2 * pad + cap
      } else [it.w, it.h] = size.get(it.key) ?? [0, 0]
    }
    const C = Math.max(1, columns.get(c) ?? Number.sumAll(Array.map(items, (it) => it.span)))
    let col = 0
    let row = 0
    for (const it of items) {
      it.span = Math.min(it.span, C)
      if (col + it.span > C) {
        col = 0
        row = row + 1
      }
      it.col = col
      it.row = row
      col = col + it.span
    }
    const share = Math.max(
      0,
      Number.ReducerMax.combineAll(Array.map(items, (it) => (it.w - (it.span - 1) * gap) / it.span))
    )
    const colW = tracks === "fit"
      ? fitTracks(C, items, gap).widths
      : globalThis.Array.from({ length: C }, () => share)
    const rowH = items.length === 0 ? [] : globalThis.Array.from({ length: row + 1 }, () => 0)
    for (const it of items) rowH[it.row] = Math.max(rowH[it.row] ?? 0, it.h)
    const h = Number.sumAll(rowH) + Math.max(0, rowH.length - 1) * down
    const grid = { C, colW, rowH, w: (tracks === "fit" ? Number.sumAll(colW) : C * share) + (C - 1) * gap, h }
    grids.set(c, grid)
    return grid
  }
  const sizes = new Map<string, readonly [number, number]>()
  const rules: Array<Layout.Rule> = []
  const place = (c: string, x0: number, y0: number, W: number, H: number) => {
    const g = grids.get(c)
    if (g === undefined) return
    // Stretched, equal columns take the cell's width shared evenly when that is more; fitted tracks each take an even
    // share of the room beyond the grid's own width. Equal columns are placed by multiplying, as they always were.
    const equal = tracks === "equal"
    const one = equal ? Math.max(g.colW[0] ?? 0, stretch ? (W - (g.C - 1) * gap) / g.C : 0) : 0
    const grow = !equal && stretch ? Math.max(0, W - g.w) / g.C : 0
    const colW = equal ? Array.map(g.colW, () => one) : Array.map(g.colW, (w) => w + grow)
    const lefts = Array.map(Array.scan(colW, 0, (a, b) => a + b + gap), (l) => x0 + l)
    const xOf = (col: number) => (equal ? x0 + col * (one + gap) : lefts[col] ?? x0)
    const wOf = (col: number, span: number) =>
      equal
        ? span * one + (span - 1) * gap
        : (lefts[col + span] ?? x0 + Number.sumAll(colW) + g.C * gap) - gap - xOf(col)
    const extra = !stretch || g.rowH.length === 0 ? 0 : Math.max(0, H - g.h) / g.rowH.length
    // Each row's top, from the running sum of the rows above it (one more, the foot, is never read).
    const tops = Array.map(Array.scan(g.rowH, 0, (a, b) => a + b + extra + down), (t) => y0 + t)
    for (const it of kids.get(c) ?? []) {
      const x = xOf(it.col)
      const y = tops[it.row] ?? y0
      const w = wOf(it.col, it.span)
      const h = (g.rowH[it.row] ?? 0) + extra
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
