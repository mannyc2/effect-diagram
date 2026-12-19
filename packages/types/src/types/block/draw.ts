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
import { says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Cells from "@effect-diagram/core/kit/Grid"
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import type { BlockDiagram } from "./model.ts"

type Block = BlockDiagram["blocks"][number]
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

/** Alt text: the title, the counts, and the first blocks. */
export const describe = (model: BlockDiagram): string => {
  const shown = Array.filter(model.blocks, (b) => b.kind !== "space")
  return says({
    title: model.title,
    kind: "block diagram",
    counts: [[shown.length, "block", "blocks"], [model.edges.length, "edge", "edges"]],
    items: Array.flatMap(shown, (b) => {
      const name = b.label ?? b.id
      return name === undefined || name === "" ? [] : [name]
    })
  })
}

export const drawing: Diagram.Drawing<BlockDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const keys = Part.keysOf(model.blocks, BLOCKS)
  const keyOf = new Map<string, string>()
  Array.forEach(
    model.blocks,
    (b, i) => b.id !== undefined && b.kind !== "space" && keyOf.set(b.id, `blocks/${keys[i] ?? ""}`)
  )
  const groups = new Set(Array.flatMap(model.blocks, (b, i) => (b.kind === "group" ? [`blocks/${keys[i] ?? ""}`] : [])))
  const inside = (b: Block, key: string) => {
    const at = b.parent === undefined ? undefined : keyOf.get(b.parent)
    return at !== undefined && at !== key && groups.has(at) ? at : undefined
  }
  const shapes: Record<string, Look.ShapeDef> = {}
  const nodes: Array<Kit.NodeSpec> = []
  const boxes: Array<Kit.GroupSpec> = []
  const kids = new Map<string, Array<Cells.Item>>([["", []]])
  const columns = new Map<string, number | undefined>([["", model.columns]])
  Array.forEach(model.blocks, (b, i) => {
    const key = `blocks/${keys[i] ?? ""}`
    const group = inside(b, key)
    const list = kids.get(group ?? "") ?? kids.set(group ?? "", []).get(group ?? "")
    const fill = b.points === undefined && !KEEP.includes(b.shape)
    list?.push(Cells.item(key, b.kind === "group", fill, Number.clamp(b.span ?? 1, { minimum: 1, maximum: 1000 })))
    if (b.kind === "space") return
    if (b.id === undefined) return Kit.omit(problems, `/${key}`, `a ${b.kind ?? "block"} without an id is not drawn`)
    const part = { key, id: b.id, element: b }
    if (b.kind === "group") {
      columns.set(key, b.columns)
      return void boxes.push({ ...part, label: b.label, parent: group })
    }
    let shape: string = b.shape ?? "box"
    if (b.points !== undefined) {
      shape = `arrow-${Array.join([...b.points].sort(), "-")}`
      shapes[shape] ??= { path: arrow(b.points) }
    }
    nodes.push({ ...part, label: b.label ?? b.id, shape, group })
  })
  const edgeKeys = Part.keysOf(model.edges, Kit.EDGES)
  const edges = Array.flatMap(model.edges, (e, i): Array<Kit.EdgeSpec> => {
    const key = `edges/${edgeKeys[i] ?? ""}`
    const from = keyOf.get(e.from)
    const to = keyOf.get(e.to)
    if (from === undefined || to === undefined) {
      return (Kit.omit(problems, `/${key}`, `the edge's end ${from === undefined ? e.from : e.to} is no block`), [])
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
  return Kit.draw(spec, context, (p) => Cells.arrange(kids, columns, true, p))
}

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

/** The manual engine first (each block at its cell), then layered and grid. */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.manual, Layout.layered, Layout.grid]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<BlockDiagram> = {
  name: "block",
  describe,
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS
}
