/**
 * The toy type's drawing, apart from its Schema so a draw-only page loads none: nodes as boxes with their labels, edges
 * as routed lines with their labels on a backing, groups as frames with captions, and notes listed under the drawing.
 * Laid out by the type's engines in three forms: wide (left to right), tall (top to bottom) and the rail. Labels wrap
 * to a quarter of the room. An edge whose end names nothing, and a part the engine gave no place, is left out and
 * reported `omitted`; its lint warns about a node no edge touches.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isPath } from "./fixtures.ts"
import type { Model } from "./toy-model.ts"

/** Each edge's key as the catalog keys it: its id, else `from->to` (`#2` for a repeat). */
export const edgeKeys = (edges: Model["edges"]): Array<string> => {
  const seen = new Map<string, number>()
  return Array.map(edges, (e) => {
    if (e.id !== undefined) return e.id
    const base = `${e.from}->${e.to}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}#${n}`
  })
}

const omitted = (part: string, message: string): Problem.Problem => ({
  code: "omitted",
  severity: "warning",
  at: `/${part}`,
  message
})

const MARGIN = 8

/** A label's text mark, its first baseline placed from the top of its box. */
const label = (
  id: string,
  role: Scene.Role,
  box: Text.Box,
  font: Text.Font,
  at: { readonly x: number; readonly top: number; readonly anchor: Scene.Text["anchor"] }
): Scene.Text => ({
  _tag: "Text",
  id,
  role,
  part: String.split(id, "#")[0],
  x: at.x,
  y: at.top + box.ascent,
  lines: box.lines,
  widths: box.widths,
  font,
  anchor: at.anchor
})

/** A route's middle: the halfway point of its middle cubic. */
const middle = (r: Float64Array): readonly [number, number] => {
  const i = 6 * Math.floor((r.length - 2) / 12)
  const at = (k: number) =>
    ((r[i + k] ?? 0) + 3 * (r[i + k + 2] ?? 0) + 3 * (r[i + k + 4] ?? 0) + (r[i + k + 6] ?? 0)) / 8
  return [at(0), at(1)]
}

/** The toy's drawing: its scene (the toy gives no visual), so a test can change it. */
export const drawing = (
  model: Model,
  context: Diagram.DrawAttempt
): Effect.Effect<Scene.Scene, Solver.LayoutError | Kernel.BudgetExceeded> => {
  const font = context.look.metrics.font
  const small = { ...font, size: 12 }
  const wrap = context.width === undefined ? undefined : Math.max(96, context.width / 4)
  const measure = (text: string, f: Text.Font, maxWidth = wrap) => context.measure({ text, font: f, maxWidth })
  const groups = model.groups ?? []
  const gids = new Set(Array.map(groups, (g) => g.id))
  const ends = new Set([...Array.map(model.nodes, (n) => n.id), ...gids])
  const keys = edgeKeys(model.edges)
  const lost: Array<Problem.Problem> = []
  const nodes = Array.map(model.nodes, (n) => ({ n, box: measure(n.label ?? n.id, font) }))
  const edges = Array.flatMap(model.edges, (e, i) => {
    const key = keys[i] ?? ""
    if (ends.has(e.from) && ends.has(e.to)) {
      return [{ e, key, box: e.label === undefined ? undefined : measure(e.label, small) }]
    }
    lost.push(omitted(`edges/${key}`, `edge ${key} names no part at one end`))
    return []
  })
  const captions = Array.map(groups, (g) => (g.label === undefined ? undefined : measure(g.label, small)))
  const sized = (box: Text.Box | undefined) => box && { width: box.width + 8, height: box.height + 4 }
  const inGroup = (id: string | undefined) => (id !== undefined && gids.has(id) ? id : undefined)
  const graph: Layout.Graph = {
    direction: context.settings.direction ?? "LR",
    nodes: Array.map(nodes, ({ box, n }) => ({
      id: n.id,
      width: box.width + 24,
      height: box.height + 16,
      group: inGroup(n.group)
    })),
    edges: Array.map(edges, ({ box, e, key }) => ({ id: key, from: e.from, to: e.to, label: sized(box) })),
    groups: Array.map(
      groups,
      (g, i) => ({ id: g.id, parent: inGroup(g.parent), padding: 12, label: sized(captions[i]) })
    ),
    rules: []
  }
  const picked = Layout.pick(context.engines, context.settings, context.engines[0] ?? Layout.layered)
  const spacing = context.settings.spacing
  const run = picked.engine.run(graph, { node: spacing?.node ?? 24, rank: spacing?.rank ?? 48, edge: 12 })
  return Effect.map(run, (placed) => {
    const o = MARGIN
    const { radius, stroke } = context.look.metrics
    const marks: Array<Scene.Mark> = []
    const frames: Array<
      {
        readonly id: string
        readonly caption: Text.Box
        readonly x: number
        readonly y: number
        readonly width: number
      }
    > = []
    Array.forEach(groups, (g, i) => {
      const [x = NaN, y = NaN, width = NaN, height = NaN] = placed.groups.subarray(4 * i, 4 * i + 4)
      if (!Array.every([x, y, width, height], Number.isFinite)) {
        return lost.push(omitted(`groups/${g.id}`, `group ${g.id} has no place`))
      }
      const id = `groups/${g.id}`
      const paint = { fill: "subtle", stroke: "border", strokeWidth: stroke.border }
      marks.push({
        _tag: "Rect",
        id,
        role: "group",
        part: id,
        x: x + o,
        y: y + o,
        width,
        height,
        radius: radius.group,
        paint
      })
      const caption = captions[i]
      if (caption !== undefined) frames.push({ id, caption, x: x + o, y: y + o, width })
    })
    const texts: Array<Scene.Mark> = []
    Array.forEach(edges, ({ box, key }, i) => {
      const route = placed.routes[i] ?? new Float64Array(0)
      const id = `edges/${key}`
      if (route.length < 8 || !route.every(Number.isFinite)) return lost.push(omitted(id, `edge ${key} has no route`))
      const points = globalThis.Array.from(route, (v) => v + o)
      const paint = { fill: "none", stroke: "edge", strokeWidth: stroke.edge }
      marks.push({
        _tag: "Path",
        id,
        role: "edge",
        part: id,
        outline: Scene.cubicOutline([{ points, closed: false }]),
        paint
      })
      if (box === undefined) return
      const [mx, my] = middle(route)
      const cx = (Number.isFinite(placed.labels?.[2 * i]) ? placed.labels?.[2 * i] ?? mx : mx) + o
      const cy = (Number.isFinite(placed.labels?.[2 * i + 1]) ? placed.labels?.[2 * i + 1] ?? my : my) + o
      const w = box.width + 8
      const h = box.height + 4
      const back = {
        _tag: "Rect",
        id: `${id}#back`,
        role: "label",
        part: id,
        x: cx - w / 2,
        y: cy - h / 2,
        width: w,
        height: h,
        radius: 4,
        paint: { fill: "canvas" }
      } as const
      texts.push(back, label(`${id}#label`, "label", box, small, { x: cx, top: cy - box.height / 2, anchor: "middle" }))
    })
    Array.forEach(nodes, ({ box, n }, i) => {
      const x = (placed.x[i] ?? NaN) + o
      const y = (placed.y[i] ?? NaN) + o
      const id = `nodes/${n.id}`
      if (!Number.isFinite(x) || !Number.isFinite(y)) return lost.push(omitted(id, `node ${n.id} has no place`))
      const w = box.width + 24
      const h = box.height + 16
      const paint = { fill: "surface", stroke: "border", strokeWidth: stroke.border }
      marks.push({
        _tag: "Rect",
        id,
        role: "node",
        part: id,
        x: x - w / 2,
        y: y - h / 2,
        width: w,
        height: h,
        radius: radius.node,
        paint
      })
      texts.push(label(`${id}#label`, "label", box, font, { x, top: y - box.height / 2, anchor: "middle" }))
    })
    // A caption sits at its frame's start, or its end when a line crosses the start (s0-16); else it stays, reported.
    const lines = Array.filter(marks, isPath)
    for (const f of frames) {
      const at = (anchor: "start" | "end") =>
        label(`${f.id}#label`, "label", f.caption, small, {
          x: anchor === "start" ? f.x + 8 : f.x + f.width - 8,
          top: f.y + 4,
          anchor
        })
      const crossed = (mark: Scene.Text) =>
        Array.some(
          Scene.lint(Scene.overlay(Scene.empty(Infinity, Infinity), [...lines, mark])),
          (p) => p.code === "overlap"
        )
      const start = at("start")
      texts.unshift(crossed(start) && !crossed(at("end")) ? at("end") : start)
    }
    let bottom = placed.height + 2 * o
    let right = placed.width + 2 * o
    for (const note of model.notes ?? []) {
      const box = measure(note.type === "text" ? note.text : note.href, small, Math.max(160, placed.width))
      const mark = label(`notes/${note.id}`, "note", box, small, { x: o, top: bottom, anchor: "start" })
      texts.push(note.type === "link" ? { ...mark, link: note.href } : mark)
      bottom += box.height + 4
      right = Math.max(right, box.width + 2 * o)
    }
    const base = Scene.empty(right, bottom + o)
    return {
      ...base,
      type: "toy",
      title: model.title ?? "",
      description: `${model.nodes.length} nodes and ${edges.length} edges`,
      marks: [...marks, ...texts],
      engine: picked.engine.name,
      // The toy hands its engine no rules: each comes back unhonoured, once.
      layout: [
        ...picked.problems,
        ...Array.flatMap(context.settings.rules ?? [], (r, i): Array<Problem.Problem> => {
          const at = `/layout/rules/${i}`
          const said = Array.some(picked.problems, (p) => p.at === at)
          return said
            ? []
            : [{ code: "unhonored", severity: "warning", at, message: `the toy lays out no ${r._tag} rule` }]
        })
      ],
      fit: { ...base.fit, problems: lost }
    }
  })
}

/** A node no edge touches. */
export const unconnected: Diagram.Lint<Model> = (model) => {
  const touched = new Set(Array.flatMap(model.edges, (e) => [e.from, e.to]))
  return Array.flatMap(model.nodes, (n): Array<Problem.Problem> =>
    touched.has(n.id)
      ? []
      : [{ code: "toy/unconnected", severity: "warning", at: `/nodes/${n.id}`, message: `${n.id} has no edge` }])
}

/** Widest first, ending in the rail. */
export const forms: ReadonlyArray<Fit.Form<Model>> = [
  { name: "wide", settings: () => ({ direction: "LR" }) },
  { name: "tall", settings: () => ({ direction: "TB" }) },
  { name: "rail", settings: () => ({ engine: "rail" }) }
]

export const engines: ReadonlyArray<Layout.Engine> = [Layout.layered, Layout.rail]

/** What both doors take: the toy's drawing, forms, engines and lint, with no Schema. */
export const drawable: Diagram.Drawable<Model> = { name: "toy", drawing, forms, engines, lint: [unconnected] }
