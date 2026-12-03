/**
 * Block diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Blocks fill their grid in order, row by row, as Mermaid fills it: so many columns (all in one row when unset), a
 * block across as many as it spans (wrapping to the next row when the row has too few left), a space as empty
 * cells, and a group as a block holding a grid of its own. Columns are as wide as the widest block's share and rows
 * as tall as their tallest; a block grows to fill its cells, but circles, diamonds and arrows keep their size in the
 * middle of theirs. An arrow block is a broad arrow pointing its ways (x both ways across, y both ways up and down).
 * Edges run between blocks and groups.
 *
 * The manual engine (the default) puts each block at its cell; layered and grid lay the blocks out as a graph
 * instead, each at its own size. Forms: `cells`, then `narrow` with line labels as numbered notes.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import { keysOf } from "../../internal/keys.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type { BlockDiagram } from "./model.ts"

type Block = BlockDiagram["blocks"][number]
const BLOCKS = { key: "blocks", id: "id" }
const EDGES = { key: "edges", id: "id", ends: ["from", "to"] as const }
/** Shapes that keep their own size in the middle of their cells. */
const KEEP: ReadonlyArray<string | undefined> = ["circle", "dbl-circ", "diamond"]

/**
 * A broad arrow in a unit box: a bar along each axis it points on, a head at each end it points to; an upright bar is
 * broader, so its words fit without the arrow growing flat.
 */
const arrow = (points: ReadonlyArray<string>): string => {
  const has = (w: string, both: string) => points.includes(w) || points.includes(both)
  const bar = (start: boolean, end: boolean, flip: boolean) => {
    const [t, k] = flip ? [0.15, 0.3] : [0.25, 0.35]
    const pts = [
      ...(start ? [0, 0.5, k, 0, k, t] : [0, t]),
      ...(end ? [1 - k, t, 1 - k, 0, 1, 0.5, 1 - k, 1, 1 - k, 1 - t] : [1, t, 1, 1 - t]),
      ...(start ? [k, 1 - t, k, 1] : [0, 1 - t])
    ]
    const at = (k: number) => `${pts[k + (flip ? 1 : 0)] ?? 0} ${pts[k + (flip ? 0 : 1)] ?? 0}`
    return `M${Array.from({ length: pts.length / 2 }, (_, k) => at(k * 2)).join("L")}Z`
  }
  const [left, right, up, down] = [has("left", "x"), has("right", "x"), has("up", "y"), has("down", "y")]
  const across = left || right || !(up || down)
  return `${across ? bar(left, right || !left, false) : ""}${up || down ? bar(up, down, true) : ""}`
}

/** Alt text: the title, the counts, and the first blocks. */
const describe = (model: BlockDiagram): string => {
  const shown = model.blocks.filter((b) => b.kind !== "space")
  const head = model.title === undefined ? "A block diagram" : `${model.title}: a block diagram`
  const first = shown.slice(0, 4).map((b) => b.label ?? b.id).join("; ")
  return `${head} of ${shown.length} blocks and ${model.edges.length} edges${first === "" ? "" : `: ${first}`}.`
}

interface Item {
  readonly key: string
  readonly b: Block
  span: number
  col: number
  row: number
  w: number
  h: number
}
interface Grid {
  readonly C: number
  readonly colW: number
  readonly rowH: ReadonlyArray<number>
  readonly w: number
  readonly h: number
}

/** Each block's cell as a pin at its middle, and its size when it fills the cell: for the manual engine only. */
const cells = (
  columns: ReadonlyMap<string, number | undefined>,
  kids: ReadonlyMap<string, Array<Item>>,
  p: Kit.Prepared
): Kit.Arranged => {
  if (p.picked.engine.name !== "manual") return {}
  const gap = p.spacing.node
  const size = new Map(p.nodes.map((n) => [n.key, [n.w, n.h] as const]))
  const box = new Map(p.graph.groups.map((g) => [g.id, g] as const))
  const room = (key: string) => {
    const g = box.get(key)
    return [g?.padding ?? 0, g?.label === undefined ? 0 : g.label.height + 4, g?.label?.width ?? 0] as const
  }
  const grids = new Map<string, Grid>()
  const natural = (c: string, seen: ReadonlySet<string>): Grid => {
    const items = kids.get(c) ?? []
    for (const it of items) {
      if (it.b.kind === "group" && !seen.has(it.key)) {
        const inner = natural(it.key, new Set(seen).add(it.key))
        const [pad, cap, wide] = room(it.key)
        ;[it.w, it.h] = [Math.max(inner.w, wide) + 2 * pad, inner.h + 2 * pad + cap]
      } else [it.w, it.h] = size.get(it.key) ?? [0, 0]
    }
    const C = Math.max(1, columns.get(c) ?? items.reduce((n, it) => n + it.span, 0))
    let [col, row] = [0, 0]
    for (const it of items) {
      it.span = Math.min(it.span, C)
      if (col + it.span > C) [col, row] = [0, row + 1]
      ;[it.col, it.row, col] = [col, row, col + it.span]
    }
    const colW = Math.max(0, ...items.map((it) => (it.w - (it.span - 1) * gap) / it.span))
    const rowH = items.length === 0 ? [] : Array.from({ length: row + 1 }, () => 0)
    for (const it of items) rowH[it.row] = Math.max(rowH[it.row] ?? 0, it.h)
    const h = rowH.reduce((a, b) => a + b, 0) + Math.max(0, rowH.length - 1) * gap
    const grid = { C, colW, rowH, w: C * colW + (C - 1) * gap, h }
    grids.set(c, grid)
    return grid
  }
  const sizes = new Map<string, readonly [number, number]>()
  const rules: Array<Layout.Rule> = []
  const place = (c: string, x0: number, y0: number, W: number, H: number) => {
    const g = grids.get(c)
    if (g === undefined) return
    const colW = Math.max(g.colW, (W - (g.C - 1) * gap) / g.C)
    const extra = g.rowH.length === 0 ? 0 : Math.max(0, H - g.h) / g.rowH.length
    const tops = g.rowH.map((_, r) => y0 + g.rowH.slice(0, r).reduce((a, b) => a + b + extra + gap, 0))
    for (const it of kids.get(c) ?? []) {
      const [x, y] = [x0 + it.col * (colW + gap), tops[it.row] ?? y0]
      const [w, h] = [it.span * colW + (it.span - 1) * gap, (g.rowH[it.row] ?? 0) + extra]
      if (it.b.kind === "group") {
        const [pad, cap] = room(it.key)
        if (grids.has(it.key)) place(it.key, x + pad, y + pad + cap, w - 2 * pad, h - 2 * pad - cap)
        grids.delete(it.key)
      } else if (size.has(it.key)) {
        if (it.b.points === undefined && !KEEP.includes(it.b.shape)) sizes.set(it.key, [w, h])
        rules.push({ _tag: "Pin", part: it.key, x: x + w / 2, y: y + h / 2 })
      }
    }
  }
  const top = natural("", new Set())
  place("", 0, 0, top.w, top.h)
  return { sizes, rules }
}

export const drawing: Diagram.Drawing<BlockDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const keys = keysOf(model.blocks, BLOCKS)
  const keyOf = new Map<string, string>()
  model.blocks.forEach((b, i) => b.id !== undefined && b.kind !== "space" && keyOf.set(b.id, `blocks/${keys[i] ?? ""}`))
  const groups = new Set(model.blocks.flatMap((b, i) => (b.kind === "group" ? [`blocks/${keys[i] ?? ""}`] : [])))
  const inside = (b: Block, key: string) => {
    const at = b.parent === undefined ? undefined : keyOf.get(b.parent)
    return at !== undefined && at !== key && groups.has(at) ? at : undefined
  }
  const shapes: Record<string, Look.ShapeDef> = {}
  const nodes: Array<Kit.NodeSpec> = []
  const boxes: Array<Kit.GroupSpec> = []
  const kids = new Map<string, Array<Item>>([["", []]])
  const columns = new Map<string, number | undefined>([["", model.columns]])
  model.blocks.forEach((b, i) => {
    const key = `blocks/${keys[i] ?? ""}`
    const group = inside(b, key)
    const list = kids.get(group ?? "") ?? kids.set(group ?? "", []).get(group ?? "")
    list?.push({ key, b, span: Math.max(1, Math.min(b.span ?? 1, 1000)), col: 0, row: 0, w: 0, h: 0 })
    if (b.kind === "space") return
    if (b.id === undefined) {
      const message = `a ${b.kind ?? "block"} without an id is not drawn`
      return void problems.push({ code: "omitted", severity: "warning", at: `/${key}`, message })
    }
    const part = { key, id: b.id, element: b }
    if (b.kind === "group") {
      columns.set(key, b.columns)
      return void boxes.push({ ...part, label: b.label, parent: group })
    }
    let shape: string = b.shape ?? "box"
    if (b.points !== undefined) {
      shape = `arrow-${[...b.points].sort().join("-")}`
      shapes[shape] ??= { path: arrow(b.points) }
    }
    nodes.push({ ...part, label: b.label ?? b.id, shape, group })
  })
  const edgeKeys = keysOf(model.edges, EDGES)
  const edges = model.edges.flatMap((e, i): Array<Kit.EdgeSpec> => {
    const key = `edges/${edgeKeys[i] ?? ""}`
    const [from, to] = [keyOf.get(e.from), keyOf.get(e.to)]
    if (from === undefined || to === undefined) {
      const end = from === undefined ? e.from : e.to
      problems.push({
        code: "omitted",
        severity: "warning",
        at: `/${key}`,
        message: `the edge's end ${end} is no block`
      })
      return []
    }
    const { label, line = "solid", head = "arrow", tail = "none" } = e
    return [{ key, id: edgeKeys[i] ?? "", element: e, from, to, label, line, head, tail }]
  })
  const spec: Kit.Spec = {
    type: "block",
    title: model.title,
    description: model.description ?? describe(model),
    nodes,
    edges,
    groups: boxes,
    shapes,
    problems
  }
  return Kit.draw(spec, context, (p) => cells(columns, kids, p))
}

export const forms: ReadonlyArray<Fit.Form<BlockDiagram>> = [
  { name: "cells", settings: () => ({ engine: "manual" }) },
  { name: "narrow", settings: () => ({ engine: "manual", edgeLabels: "notes" }) }
]

/** The manual engine first (each block at its cell), then layered and grid. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.manual, Compose.layered, Compose.grid]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<BlockDiagram> = { name: "block", drawing, forms, engines }
