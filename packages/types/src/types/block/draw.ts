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
 * instead, each at its own size. Forms: `cells`, then `narrow` with line labels as numbered notes, then `halved` and
 * `stacked`, where each grid takes half its columns, then one (reported `form-changed` at each grid's `columns`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Cells from "@effect-diagram/core/kit/Grid"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import type { BlockDiagram } from "./model.ts"

const BLOCKS = { key: "blocks", id: "id" }

/** A space is empty cells: nothing to draw. */
export const unmarked: Diagram.Unmarked<BlockDiagram> = (model, part) =>
  part.collection === "blocks" &&
  Array.some(
    Array.zip(Part.keysOf(model.blocks, BLOCKS), model.blocks),
    ([key, b]) => key === part.id && b.kind === "space"
  )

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
    return `M${Array.join(globalThis.Array.from({ length: pts.length / 2 }, (_, k) => at(k * 2)), "L")}Z`
  }
  const left = has("left", "x")
  const right = has("right", "x")
  const up = has("up", "y")
  const down = has("down", "y")
  const across = left || right || !(up || down)
  return `${across ? bar(left, right || !left, false) : ""}${up || down ? bar(up, down, true) : ""}`
}

/** Each grid's blocks as its cells, in order: the top's, and each group's. */
const cells = (model: BlockDiagram, p: Kit.Prepared): Kit.Arranged => {
  const boxes = new Map(Array.map(p.groups, (g) => [g.id, g.key] as const))
  const around = new Map(Array.map(p.groups, (g) => [g.key, g.parent] as const))
  const keyed = Array.zip(Part.keysOf(model.blocks, BLOCKS), model.blocks)
  const kids = Array.groupBy(
    Array.map(keyed, ([key, { kind, parent = "", points, shape, span = 1 }]) => {
      const fill = points === undefined && !KEEP.includes(shape)
      const across = Number.clamp(span, { minimum: 1, maximum: 1000 })
      const at = `blocks/${key}`
      // A group is in the one the kit has it in, which is never itself or one inside it.
      const into = around.has(at) ? around.get(at) : boxes.get(parent)
      return { into: into ?? "", ...Cells.item(at, kind === "group", fill, across) }
    }),
    (cell) => cell.into
  )
  const columns = Array.map(keyed, ([key, b]) => [`blocks/${key}`, b.columns] as const)
  return Cells.arrange(new Map(Record.toEntries(kids)), new Map([["", model.columns], ...columns]), true, p)
}
const arrowed = (points: ReadonlyArray<string>) => `arrow-${Array.join([...points].sort(), "-")}`

/**
 * Each grid's columns cut to `to` of what they are (all its blocks' spans, when unset), as a restatement: a patch of
 * `columns` per grid that changes, which fitting reports as `form-changed`. Blocks keep their order, row by row.
 */
const fewer = (to: (columns: number) => number) => (model: BlockDiagram): Patch.Patch => {
  const spans = new Map<string, number>()
  for (const b of model.blocks) spans.set(b.parent ?? "", (spans.get(b.parent ?? "") ?? 0) + (b.span ?? 1))
  const cut = (path: string, set: number | undefined, grid: string): Patch.Patch => {
    const was = set ?? spans.get(grid) ?? 1
    const now = to(set ?? spans.get(grid) ?? 1)
    return now < was ? [{ op: set === undefined ? "add" : "replace", path, value: now }] : []
  }
  return [
    ...cut("/columns", model.columns, ""),
    ...Array.flatMap(model.blocks, (b) =>
      b.kind === "group" && b.id !== undefined
        ? cut(`/blocks/${JsonPointer.escapeToken(b.id)}/columns`, b.columns, b.id)
        : [])
  ]
}

/** `cells`, `narrow` (line labels as numbered notes), then each grid at half its columns, then at one. */
export const forms: ReadonlyArray<Fit.Form<BlockDiagram>> = [
  { name: "cells", settings: () => ({ engine: "manual" }) },
  { name: "narrow", settings: () => ({ engine: "manual", edgeLabels: "notes" }) },
  {
    name: "halved",
    settings: () => ({ engine: "manual", edgeLabels: "notes" }),
    restate: /*#__PURE__*/ fewer((c) => Math.ceil(c / 2))
  },
  {
    name: "stacked",
    settings: () => ({ engine: "manual", edgeLabels: "notes" }),
    restate: /*#__PURE__*/ fewer(() => 1)
  }
]

export const drawable: Diagram.Drawable<BlockDiagram> = /*#__PURE__*/ graph<BlockDiagram>({
  name: "block",
  kind: "block diagram",
  draws: (m) => ({
    blocks: parts(
      ["block", "blocks"],
      m.blocks,
      ({ id, kind = "block", label, points, shape = "box" }) => {
        if (kind === "space") return undefined
        if (id === undefined) return { undrawn: `a ${kind} without an id is not drawn` }
        return kind === "group" ? { holds: true, label } : { shape: points === undefined ? shape : arrowed(points) }
      },
      Array.filter(m.blocks, (b) => b.kind !== "space")
    ),
    edges: lines(
      ["edge", "edges"],
      m.edges,
      ({ head = "arrow", line = "solid", tail = "none" }) => ({ head, line, tail })
    )
  }),
  shapes: (m) =>
    Record.fromEntries(
      Array.flatMap(m.blocks, ({ points }) =>
        points === undefined ? [] : [[arrowed(points), { path: arrow(points) }] as const])
    ),
  arrange: cells,
  forms,
  engines: [Layout.manual, Layout.layered, Layout.grid]
})
