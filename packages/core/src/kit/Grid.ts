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
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Arranged, Prepared } from "./Graph.ts"

/** A cell's part. */
export interface Item {
  /** Its part key. */
  readonly key: string
  /** Whether it holds a grid of its own (a group, or a frame round a run of parts). */
  readonly grid: boolean
  /** Whether it grows to fill its cells. */
  readonly fill: boolean
  /** How many columns it spans, held to its grid's. */
  readonly span: number
}
/** A part for a grid, across `span` columns (one by default). */
export const item = (key: string, grid: boolean, fill: boolean, span = 1): Item => ({ key, grid, fill, span })

/** A part in its first column and its row, with its size, and the grid it holds. */
interface Cell extends Item {
  readonly col: number
  readonly row: number
  readonly w: number
  readonly h: number
  readonly inner: Grid | undefined
}
/** Parts placed in columns and rows of these widths and heights, and the size those come to. */
interface Grid {
  readonly cells: ReadonlyArray<Cell>
  readonly widths: ReadonlyArray<number>
  readonly heights: ReadonlyArray<number>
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
  for (const { col, span, w } of items) if (span === 1) widths[col] = Math.max(widths[col] ?? 0, w)
  const spanning = Array.filter(items, (it) => it.span > 1)
  for (let pass = 1;; pass++) {
    let short = false
    for (const { col, span, w } of spanning) {
      const have = Number.sumAll(widths.slice(col, col + span))
      const need = w - (span - 1) * gap - have
      if (!(need > 1e-9)) continue
      short = true
      const even = have === 0 || pass > PASSES
      for (let c = col; c < col + span; c++) {
        const own = widths[c] ?? 0
        widths[c] = own + (even ? need / span : (need * own) / have)
      }
    }
    if (!short || pass > PASSES) return { widths, passes: pass }
  }
}

/** Where each of these starts, one after another from `from` with `gap` between, and where one more would. */
const starts = (from: number, lengths: ReadonlyArray<number>, gap: number) =>
  Array.scan(lengths, from, (at, length) => at + length + gap)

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
  /** A group's padding, and the height its caption takes. */
  const room = (key: string) => {
    const { label, padding = 0 } = box.get(key) ?? {}
    return [padding, label === undefined ? 0 : label.height + 4] as const
  }
  const natural = (key: string, seen: ReadonlySet<string>): Grid => {
    const items = kids.get(key) ?? []
    const C = Math.max(1, columns.get(key) ?? Number.sumAll(Array.map(items, (it) => it.span)))
    let col = 0
    let row = 0
    const cells = Array.map(items, (it): Cell => {
      const span = Math.min(it.span, C)
      if (col + span > C) {
        col = 0
        row++
      }
      const at = { ...it, span, col, row }
      col += span
      if (!it.grid || seen.has(it.key)) {
        const [w, h] = size.get(it.key) ?? [0, 0]
        return { ...at, w, h, inner: undefined }
      }
      const inner = natural(it.key, new Set(seen).add(it.key))
      const [pad, cap] = room(it.key)
      const w = Math.max(inner.w, box.get(it.key)?.label?.width ?? 0) + 2 * pad
      return { ...at, w, h: inner.h + 2 * pad + cap, inner }
    })
    const share = Math.max(0, ...Array.map(cells, (it) => (it.w - (it.span - 1) * gap) / it.span))
    const widths = tracks === "fit" ? fitTracks(C, cells, gap).widths : Array.replicate(share, C)
    const heights: Array<number> = []
    for (const it of cells) heights[it.row] = Math.max(heights[it.row] ?? 0, it.h)
    const w = Number.sumAll(widths) + (C - 1) * gap
    return { cells, widths, heights, w, h: Number.sumAll(heights) + Math.max(0, heights.length - 1) * down }
  }
  const sizes = new Map<string, readonly [number, number]>()
  const rules: Array<Layout.Asked> = []
  const place = (g: Grid, x0: number, y0: number, W: number, H: number) => {
    /** Stretched, tracks each take an even share of the room past the grid's own. */
    const grown = (lengths: ReadonlyArray<number>, spare: number) =>
      stretch ? Array.map(lengths, (length) => length + Math.max(0, spare) / lengths.length) : lengths
    const lefts = starts(x0, grown(g.widths, W - g.w), gap)
    const tops = starts(y0, grown(g.heights, H - g.h), down)
    for (const { col, fill, inner, key, row, span } of g.cells) {
      const x = lefts[col] ?? x0
      const y = tops[row] ?? y0
      const w = (lefts[col + span] ?? x) - gap - x
      const h = (tops[row + 1] ?? y) - down - y
      if (inner !== undefined) {
        const [pad, cap] = room(key)
        place(inner, x + pad, y + pad + cap, w - 2 * pad, h - 2 * pad - cap)
      } else if (size.has(key)) {
        if (fill) sizes.set(key, [w, h])
        rules.push({ _tag: "Pin", part: key, x: x + w / 2, y: y + h / 2, pointer: Layout.OWN })
      }
    }
  }
  const top = natural("", new Set())
  place(top, 0, 0, top.w, top.h)
  return { sizes, rules }
}
