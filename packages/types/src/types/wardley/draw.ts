/**
 * Wardley map, part 2 of 4: the drawing, Schema-free. The plot is the map's size less its margins (`WIDTH` by
 * `HEIGHT` when absent): evolution runs right across the stages (the usual four, or the model's, at its boundaries
 * when every stage has one), visibility up. A component is a dot, an anchor its words in bold, a pipeline's component a square
 * on the top edge of the box round its parts; a ring says how a component is sourced (a triangle for the market), a
 * bar beside it that it resists change. Links run between their dots, with arrowheads for their flow; a component
 * heading somewhere has a dashed arrow in the accent to a ring where it goes. A label sits up and right of its dot,
 * or in the next corner or side where it covers no line, mark or words and stays inside the axes, or where
 * `labelOffset` puts it; a link's beside its middle, on either side, or a third of the way along. Where none is
 * clear it takes the spot that covers least and the drawing says `overlap`. Notes, numbered annotations (listed under
 * the map, or where `annotationsAt` says) and the arrows of forces that speed or slow evolution sit at their places.
 * One form: where the room is narrower than the map, the plot gives up the width and its words wrap. Rules: `Nudge`
 * moves a component, a note, an annotation or a force with its words, a link's line, heads and words following its
 * ends, a pipeline's box staying round its parts; every other rule is `unhonored`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { HEIGHT, type Wardley, WIDTH } from "./model.ts"

type Node = Wardley["nodes"][number]
type Pt = { x: number; y: number }
type Spot = { readonly x: number; readonly top: number; readonly anchor: Scene.Text["anchor"] }
const BY_EVOLUTION: Order.Order<Node> = /*#__PURE__*/ Order.mapInput(Order.Number, (n) => n.evolution)
const BY_NUMBER: Order.Order<{ readonly number: number }> = /*#__PURE__*/ Order.mapInput(Order.Number, (a) => a.number)

/** How links are keyed, as the catalog keys them: an id, else `from->to`. */
export const LINKS: Part.Keying = { key: "links", ends: ["from", "to"] }
const R = 6
const SQUARE = 10
const PRESS = 24
const PAD = 15
const FORCE = 60
const HEAD = 20
const ARROW = 7
const STAGES = ["Genesis", "Custom Built", "Product", "Commodity"]
const RING = { build: "subtle", buy: "accentTint", outsource: "muted", market: "canvas" } as const
const DASH = [5, 4]
const nameOf = (n: Node) => n.label ?? n.id
/** The words' own box inside their halo's. */
const bare = (b: D.Box): D.Box => [b[0] + 3, b[1] + 1, b[2] - 6, b[3] - 2]

/** Alt text: the title, the count, the anchors, then each component with where it sits. */
export const describe = (model: Wardley): string => {
  const anchors = Array.map(Array.filter(model.nodes, (n) => n.kind === "anchor"), nameOf)
  const rest = Array.filter(model.nodes, (n) => n.kind !== "anchor")
  const to = (n: Node) => (n.evolve === undefined ? "" : `, heading to ${Math.round(n.evolve)}`)
  const at = (n: Node) =>
    `${nameOf(n)} (visibility ${Math.round(n.visibility)}, evolution ${Math.round(n.evolution)}${to(n)})`
  return D.says({
    title: model.title,
    kind: "Wardley map",
    counts: [[rest.length, "component", "components"], [model.links.length, "link", "links"]],
    detail: anchors.length === 0 ? "" : `, anchored by ${D.listed(anchors)}`,
    lines: Array.map(rest, (n) => `- ${at(n)}`)
  })
}

/** What one plot draws with: its marks so far, measuring, its fonts and its scale. */
const canvas = (model: Wardley, context: Diagram.DrawEnv, plotW: number, naturalW: number) => {
  const m = context.look.metrics
  const wrap = plotW < naturalW ? Number.clamp(plotW / 2, { minimum: 64, maximum: 120 }) : undefined
  const plotH = ((model.size?.height ?? HEIGHT) - 96) * Math.max(0.75, plotW / naturalW)
  const marks: Array<Scene.Mark> = []
  const late: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  const blocked: Array<D.Box> = []
  const lines: Array<D.Seg> = []
  const solid: Array<{ readonly owner?: string; readonly box: D.Box }> = []
  const points: Record<string, Scene.Point> = {}
  const add = (mark: Scene.Mark) => void marks.push(mark)
  const box = (text: string, f: Text.Font, maxWidth = wrap) => D.wrapWhole(context.measure, text, f, maxWidth)
  const put = (
    id: string,
    part: string | undefined,
    role: Scene.Role,
    b: Text.Box,
    f: Text.Font,
    x: number,
    top: number,
    anchor: Scene.Text["anchor"],
    fill = "text"
  ) => add(D.text(id, part, role, b, f, [x, top], fill, anchor))
  return {
    model,
    marks,
    late,
    blocked,
    lines,
    solid,
    back: D.textBox,
    clash: (b: D.Box, own?: string) =>
      (b[0] < 0 || b[1] + b[3] > plotH ? 1 : 0) + Array.filter(lines, (l) => D.crosses(l, b)).length +
      Array.filter(solid, (o) => o.owner !== own && D.meets(o.box, b)).length +
      Array.filter(blocked, (o) => D.meets(bare(o), bare(b))).length,
    points,
    problems,
    add,
    plotW,
    plotH,
    wrap,
    fonts: {
      cap: D.fontOf(m, "caption"),
      body: D.fontOf(m, "body"),
      bold: D.fontOf(m, "caption", { weight: 600 }),
      strong: D.fontOf(m, "label", { weight: 600 })
    },
    edge: { stroke: "edge", strokeWidth: m.stroke.border },
    X: (e: number) => (e / 100) * plotW,
    Y: (v: number) => plotH - (v / 100) * plotH,
    box,
    put,
    halo: (
      id: string,
      part: string | undefined,
      role: Scene.Role,
      b: Text.Box,
      f: Text.Font,
      x: number,
      top: number,
      anchor: Scene.Text["anchor"],
      fill = "text"
    ) => {
      blocked.push(D.textBox(b, x, top, anchor))
      late.push(...D.halo(id, part, b, f, [x, top], { role, fill, anchor }))
    },
    path: (id: string, part: string | undefined, role: Scene.Role, pts: ReadonlyArray<number>, paint: Scene.Paint) =>
      add(D.path(id, role, part, D.poly(pts), paint)),
    ring: (id: string, part: string, role: Scene.Role, x: number, y: number, r: number, paint: Scene.Paint) =>
      add(D.circle(id, role, part, x, y, r, paint)),
    rect: (id: string, part: string | undefined, role: Scene.Role, b: D.Box, paint: Scene.Paint, radius = 0) =>
      add(D.rect(id, role, part, b, paint, radius))
  }
}
type Canvas = ReturnType<typeof canvas>

/** The stages across the bottom (a dashed line where each but the first starts), the grid, the axes; the y below. */
const frame = (c: Canvas): number => {
  const { box, fonts, model, path, plotH, plotW, put } = c
  const named = model.stages !== undefined && model.stages.length > 0
  const stages: NonNullable<Wardley["stages"]> = named ? model.stages ?? [] : Array.map(STAGES, (name) => ({ name }))
  const custom = Array.every(stages, (s) => s.boundary !== undefined)
  let from = 0
  let bottom = plotH
  Array.forEach(stages, (s, i) => {
    const to = custom ? Number.clamp(s.boundary ?? 0, { minimum: from, maximum: 1 }) : (i + 1) / stages.length
    const start = custom ? from : i / stages.length
    from = to
    if (i > 0) {
      path(`stage-${i}`, undefined, "grid", [start * plotW, 0, start * plotW, plotH], { stroke: "grid", dash: [4, 4] })
    }
    const b = box(s.name, fonts.cap, Math.max(48, (to - start) * plotW - 12))
    put(`stage-${i}#label`, undefined, "axis", b, fonts.cap, ((start + to) / 2) * plotW, plotH + 8, "middle", "text2")
    bottom = Math.max(bottom, plotH + 8 + b.height)
  })
  for (let i = 1; i < 4 && model.showGrid === true; i++) {
    const gx = (plotW * i) / 4
    const gy = (plotH * i) / 4
    path(`grid-x${i}`, undefined, "grid", [gx, 0, gx, plotH], { stroke: "grid", dash: [1, 3] })
    path(`grid-y${i}`, undefined, "grid", [0, gy, plotW, gy], { stroke: "grid", dash: [1, 3] })
  }
  path("axis", undefined, "axis", [0, 0, 0, plotH, plotW, plotH], { ...c.edge, strokeWidth: 1.5 })
  const xt = box("Evolution", fonts.bold, undefined)
  const yt = box("Visibility", fonts.bold, undefined)
  put("axis#evolution", undefined, "axis", xt, fonts.bold, plotW / 2, bottom + 6, "middle")
  put("axis#visibility", undefined, "axis", yt, fonts.bold, 0, -yt.height - 6, "start")
  c.blocked.push(c.back(yt, 0, -yt.height - 6, "start"))
  return bottom + 6 + xt.height + 12
}

/** Where each node is (a pipeline's component on the top edge of the box round its parts), and how lines meet it. */
const places = (c: Canvas) => {
  const { X, Y, model } = c
  const pos = new Map<string, Pt>(Array.map(model.nodes, (n) => [n.id, { x: X(n.evolution), y: Y(n.visibility) }]))
  const parts = new Map<string, Array<Node>>()
  for (const n of model.nodes) {
    if (n.pipeline !== undefined && n.pipeline !== n.id && pos.has(n.pipeline)) {
      const members = parts.get(n.pipeline)
      if (members === undefined) parts.set(n.pipeline, [n])
      else members.push(n)
    }
  }
  for (const [id, list] of parts) {
    const xs = Array.map(list, (n) => X(n.evolution)).sort(Number.Order)
    const left = xs[0] ?? 0
    const right = xs.at(-1) ?? 0
    const y = Y(Array.sort(list, BY_EVOLUTION)[0]?.visibility ?? 0)
    const top = y - 2 * R
    const part = `nodes/${id}`
    pos.set(id, { x: (left + right) / 2, y: top - SQUARE / 6 })
    const bx = left - PAD
    const bw = right - left + 2 * PAD
    c.rect(`${part}#pipeline`, part, "group", [bx, top, bw, 4 * R], { fill: "subtle", stroke: "border" }, 6)
    c.lines.push(
      [bx, top, bx + bw, top],
      [bx + bw, top, bx + bw, top + 4 * R],
      [bx, top + 4 * R, bx + bw, top + 4 * R],
      [
        bx,
        top,
        bx,
        top + 4 * R
      ]
    )
    if (list.length > 1) c.path(`${part}#through`, part, "decoration", [left, y, right, y], { ...c.edge, dash: DASH })
    if (list.length > 1) c.lines.push([left, y, right, y])
  }
  const byId = new Map(Array.map(model.nodes, (n) => [n.id, n]))
  const anchors = new Map<string, Text.Box>()
  for (const n of model.nodes) if (n.kind === "anchor") anchors.set(n.id, c.box(nameOf(n), c.fonts.strong))
  /** How far from a node's centre a line to it stops. */
  const reach = (id: string, ux: number, uy: number): number => {
    const a = anchors.get(id)
    if (a !== undefined) return 1 / Math.hypot(ux / (a.width / 2 + 5), uy / (a.height / 2 + 2))
    if (parts.has(id)) return SQUARE / Math.SQRT2
    return byId.get(id)?.sourcing === undefined ? R : 2 * R
  }
  return { pos, parts, byId, anchors, reach }
}
type Places = ReturnType<typeof places>

/** The first spot where words `t` cover nothing, else the one that covers least, and whether that one covers aught. */
const settle = (c: Canvas, t: Text.Box, spots: ReadonlyArray<Spot>, own?: string): readonly [Spot, boolean] => {
  const [best, least] = D.cheapest(
    spots,
    (spot) => c.clash(c.back(t, spot.x, spot.top, spot.anchor), own),
    { x: 0, top: 0, anchor: "start" as const }
  )
  return [best, least > 0]
}

/** Words that cover something, said: where they had no clear spot, or where they were put (`where`). */
const said = (c: Canvas, at: string, part: string, where?: string) =>
  c.problems.push(Problem.make(
    "overlap",
    at,
    where === undefined
      ? `${part}'s label has no spot clear of the lines, the marks, the other words and the axes`
      : `${part}'s label lies over a line, a mark, other words or an axis, ${where}`
  ))

/** The links' lines and arrowheads, and their words to place once every line and mark is down. */
const links = (c: Canvas, p: Places): Array<() => void> => {
  const { box, fonts, model } = c
  const keys = Part.keysOf(model.links, LINKS)
  const named: Array<() => void> = []
  const omitted = (part: string, message: string) => c.problems.push(Problem.make("omitted", `/${part}`, message))
  Array.forEach(model.links, (l, k) => {
    const a = p.pos.get(l.from)
    const b = p.pos.get(l.to)
    const part = `links/${keys[k]}`
    if (a === undefined || b === undefined) return
    // A part's link to its own pipeline is the box.
    if (p.byId.get(l.from)?.pipeline === l.to) return omitted(part, `${keys[k]} is drawn as its pipeline's box`)
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    const [ux, uy] = d > 0 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [0, 0]
    const s = p.reach(l.from, ux, uy)
    const e = p.reach(l.to, -ux, -uy)
    if (l.from === l.to || s + e >= d) return omitted(part, `${keys[k]} is not drawn: its ends touch`)
    const fw = l.flow === "forward" || l.flow === "bidirectional"
    const bw = l.flow === "backward" || l.flow === "bidirectional"
    const x0 = a.x + ux * s
    const y0 = a.y + uy * s
    const x1 = b.x - ux * e
    const y1 = b.y - uy * e
    const cut = ARROW * 0.8
    const h = fw ? cut : 0
    const t0 = bw ? cut : 0
    c.path(part, part, "edge", [x0 + ux * t0, y0 + uy * t0, x1 - ux * h, y1 - uy * h], {
      ...c.edge,
      ...(l.dashed === true ? { dash: DASH } : {})
    })
    c.lines.push([x0, y0, x1, y1])
    if (fw) arrow(c, `${part}#head`, part, "edge", x1, y1, ux, uy, "edge")
    if (bw) arrow(c, `${part}#tail`, part, "edge", x0, y0, -ux, -uy, "edge")
    if (l.label === undefined || l.label === "") return
    const t = box(l.label, fonts.cap, 200)
    named.push(() => {
      // Beside the middle of the line, on its upper side, then its lower, then a third of the way along.
      const side = ux >= 0 ? 1 : -1
      const along = [[0.5, 1], [0.5, -1], [1 / 3, 1], [2 / 3, 1], [1 / 3, -1], [2 / 3, -1]] as const
      const spots = Array.map(along, ([f, o]): Spot => {
        const px = uy * side * o
        const py = -ux * side * o
        const away = 5 + (Math.abs(px) * t.width) / 2 + (Math.abs(py) * t.height) / 2
        const cx = a.x + (b.x - a.x) * f + px * away
        const cy = a.y + (b.y - a.y) * f + py * away
        return { x: cx, top: cy - t.height / 2, anchor: "middle" }
      })
      const [at, covered] = settle(c, t, spots)
      c.halo(`${part}#label`, part, "label", t, fonts.cap, at.x, at.top, "middle", "text2")
      if (covered) said(c, `/links/${JsonPointer.escapeToken(keys[k] ?? "")}`, part)
    })
  })
  return named
}

/** A filled arrowhead, its tip at x, y, pointing along ux, uy (Look's arrow marker, drawn as a mark). */
const arrow = (
  c: Canvas,
  id: string,
  part: string,
  role: Scene.Role,
  x: number,
  y: number,
  ux: number,
  uy: number,
  fill: string
) => c.add(D.arrowHead(id, part, role, x, y, ux, uy, ARROW, fill))

/** Where it is heading: a dashed arrow in the accent to a ring there. */
const heading = (c: Canvas, p: Places, n: Node, x: number, y: number, part: string, evolve: number) => {
  const tx = c.X(evolve)
  const ty = c.Y(n.visibility)
  const d = Math.hypot(tx - x, ty - y)
  const [ux, uy] = d > 0 ? [(tx - x) / d, (ty - y) / d] : [0, 0]
  const s = p.reach(n.id, ux, uy)
  const accent = { stroke: "accent", strokeWidth: c.edge.strokeWidth }
  const ex = tx - ux * (R + 2)
  const ey = ty - uy * (R + 2)
  const cut = ARROW * 0.8
  if (d > s + R + 4 + ARROW) {
    c.path(`${part}#evolve`, part, "decoration", [x + ux * s, y + uy * s, ex - ux * cut, ey - uy * cut], {
      ...accent,
      dash: DASH
    })
    arrow(c, `${part}#evolve-head`, part, "decoration", ex, ey, ux, uy, "accent")
    c.lines.push([x + ux * s, y + uy * s, ex, ey])
  }
  c.ring(`${part}#heading`, part, "decoration", tx, ty, R, { fill: "canvas", ...accent })
  c.solid.push({ box: [tx - R, ty - R, 2 * R, 2 * R] })
}

/** A component's marks: its dot or square, its sourcing, its inertia, and its press target. */
const dot = (c: Canvas, p: Places, n: Node, x: number, y: number, part: string) => {
  const edge = c.edge
  if (n.sourcing !== undefined) {
    c.ring(`${part}#sourcing`, part, "decoration", x, y, 2 * R, { fill: RING[n.sourcing], ...edge })
  }
  if (n.sourcing === "market") {
    const t = 1.2 * R
    const bx = 1.2 * R * Math.cos(Math.PI / 6)
    const tri = [x, y - t, x - bx, y + t / 2, x + bx, y + t / 2]
    c.add({ _tag: "Path", id: `${part}#market`, role: "decoration", part, outline: D.outline(tri, true), paint: edge })
    for (let i = 0; i < 3; i++) {
      c.ring(`${part}#market-${i}`, part, "decoration", tri[2 * i] ?? 0, tri[2 * i + 1] ?? 0, 0.7 * R, {
        fill: "canvas",
        ...edge
      })
    }
  } else if (p.parts.has(n.id)) {
    c.rect(`${part}#dot`, part, "node", [x - SQUARE / 2, y - SQUARE / 2, SQUARE, SQUARE], {
      fill: "canvas",
      ...edge
    })
  } else c.ring(`${part}#dot`, part, "node", x, y, R, { fill: "canvas", ...edge })
  const r = n.sourcing !== undefined ? 2 * R : p.parts.has(n.id) ? SQUARE / 2 : R
  c.solid.push({ owner: n.id, box: [x - r, y - r, 2 * r, 2 * r] })
  if (n.inertia === true) {
    const off = (p.parts.has(n.id) ? SQUARE / 2 : R) + 10 + (n.sourcing === undefined ? 0 : R + 4)
    c.rect(`${part}#inertia`, part, "decoration", [x + off, y - R, 4, 2 * R], { fill: "strong" })
    c.solid.push({ box: [x + off, y - R, 4, 2 * R] })
  }
  c.rect(part, part, "node", [x - PRESS / 2, y - PRESS / 2, PRESS, PRESS], { fill: "none" }, PRESS / 2)
}

/** The nodes' marks, and their words to place once every line and mark is down. */
const nodes = (c: Canvas, p: Places): Array<() => void> => {
  const { box, fonts } = c
  const words: Array<() => void> = []
  for (const n of c.model.nodes) {
    const at = p.pos.get(n.id)
    if (at === undefined) continue
    const { x, y } = at
    const part = `nodes/${n.id}`
    c.points[part] = { x, y }
    if (n.evolve !== undefined) heading(c, p, n, x, y, part, n.evolve)
    const ox = n.labelOffset?.x
    const oy = n.labelOffset?.y
    if (n.kind === "anchor") {
      // The words are the anchor, padded to the least size one can press.
      const b = p.anchors.get(n.id) ?? box(nameOf(n), fonts.strong)
      const cx = x + (ox ?? 0)
      const cy = y + (oy ?? -3)
      const w = Math.max(PRESS, b.width + 10)
      const h = Math.max(PRESS, b.height)
      c.rect(part, part, "node", [cx - w / 2, cy - h / 2, w, h], { fill: "none" })
      // Its words stand where it is: blocked now, so that no other words are put on them.
      c.blocked.push(c.back(b, cx, cy - b.height / 2, "middle"))
      words.push(() => c.halo(`${part}#label`, part, "label", b, fonts.strong, cx, cy - b.height / 2, "middle"))
      continue
    }
    dot(c, p, n, x, y, part)
    const b = box(nameOf(n), fonts.body)
    const lift = 8 + (n.sourcing === undefined ? 0 : 10)
    const above = y - lift - b.height
    const below = y + lift
    const beside = y - b.height / 2
    // Where its author puts it, or under its pipeline's box; else up and right, then the other corners, the sides,
    // above and below.
    const authored = ox !== undefined || oy !== undefined
    const inside = n.pipeline !== undefined && p.parts.has(n.pipeline)
    const where = authored ? "where its author put it" : inside ? "under its pipeline's box" : undefined
    const spots: ReadonlyArray<Spot> = authored
      ? [{ x: x + (ox ?? lift), top: y + (oy ?? -lift) - b.ascent, anchor: "start" }]
      : inside
      ? [{ x, top: y + 2 * R + 4, anchor: "middle" }]
      : [
        { x: x + lift, top: above, anchor: "start" },
        { x: x + lift, top: below, anchor: "start" },
        { x: x - lift, top: above, anchor: "end" },
        { x: x - lift, top: below, anchor: "end" },
        { x: x + lift + 2, top: beside, anchor: "start" },
        { x: x - lift - 2, top: beside, anchor: "end" },
        { x, top: above, anchor: "middle" },
        { x, top: below, anchor: "middle" }
      ]
    words.push(() => {
      const [at, covered] = settle(c, b, spots, n.id)
      c.halo(`${part}#label`, part, "label", b, fonts.body, at.x, at.top, at.anchor)
      if (covered) said(c, `/nodes/${JsonPointer.escapeToken(n.id)}`, part, where)
    })
  }
  return words
}

/** Notes, where their authors put them: first, so that a component's words keep clear of them. */
const notes = (c: Canvas, p: Places) => {
  const { X, Y, box, fonts, model, plotW } = c
  const notes = model.notes ?? []
  Array.forEach(Part.keysOf(notes, { key: "notes", id: "id" }), (key, i) => {
    const n = notes[i]
    if (n === undefined) return
    const part = `notes/${key}`
    const t = box(n.text, fonts.bold, Math.min(360, plotW * 0.6))
    const x = X(n.evolution)
    const top = Y(n.visibility) - t.ascent
    c.halo(part, part, "note", t, fonts.bold, x, top, "start")
    c.points[part] = { x, y: Y(n.visibility) }
    // Its halo hides what it is put over; a component there is said, not lost in silence.
    for (const [id, q] of p.pos) {
      if (q.x + R > x - 3 && q.x - R < x + t.width + 3 && q.y + R > top - 1 && q.y - R < top + t.height + 1) {
        const message = `${part} lies over nodes/${id}, where its author put it`
        c.problems.push(Problem.make("overlap", `/${part}`, message))
      }
    }
  })
}

/** Annotations (numbered rings, their words listed in a box) and the arrows of forces. */
const extras = (c: Canvas, legend: number) => {
  const { X, Y, box, edge, fonts, model, plotH, plotW } = c
  const annotations = model.annotations ?? []
  Array.forEach(Part.keysOf(annotations, { key: "annotations", id: "id" }), (key, i) => {
    const a = annotations[i]
    if (a === undefined) return
    const part = `annotations/${key}`
    const t = box(globalThis.String(a.number), fonts.bold, undefined)
    const x = X(a.evolution)
    const y = Y(a.visibility)
    const r = Math.max(PRESS / 2, t.width / 2 + 4)
    c.ring(part, part, "note", x, y, r, { fill: "canvas", ...edge })
    c.put(`${part}#number`, part, "label", t, fonts.bold, x, y - t.height / 2, "middle")
    c.points[part] = { x, y }
  })
  const listed = Array.sort(Array.filter(annotations, (a) => a.text !== undefined && a.text !== ""), BY_NUMBER)
  if (listed.length > 0) {
    const most = c.wrap === undefined ? 320 : Math.max(80, plotW - 20)
    const lines = Array.map(listed, (a) => box(`${a.number}. ${a.text}`, fonts.cap, most))
    const w = Number.ReducerMax.combineAll(Array.map(lines, (l) => l.width)) + 20
    const h = Number.sumAll(Array.map(lines, (l) => l.height)) + 14
    const at = model.annotationsAt
    const bx = at === undefined ? 0 : Math.min(Math.max(0, X(at.evolution)), Math.max(0, plotW - w))
    const by = at === undefined ? legend : Math.min(Math.max(0, Y(at.visibility)), Math.max(0, plotH - h))
    c.rect("annotations", undefined, "legend", [bx, by, w, h], { fill: "canvas", stroke: "border" }, 6)
    let top = by + 7
    Array.forEach(lines, (l, i) => {
      c.put(`annotations#${i}`, undefined, "legend", l, fonts.cap, bx + 10, top, "start")
      top += l.height
    })
  }
  const forces = model.forces ?? []
  Array.forEach(Part.keysOf(forces, { key: "forces", id: "id" }), (key, i) => {
    const f = forces[i]
    if (f === undefined) return
    const part = `forces/${key}`
    const x = X(f.evolution)
    const y = Y(f.visibility)
    const half = 15
    const on = f.slows !== true
    const [tip, tail, neck] = on ? [x + FORCE, x, x + FORCE - HEAD] : [x, x + FORCE, x + HEAD]
    const a = half / 2
    const b = half
    const shape = [tail, y - a, neck, y - a, neck, y - b, tip, y, neck, y + b, neck, y + a, tail, y + a]
    const paint = on ? { fill: "accentTint", stroke: "accentLine" } : { fill: "subtle", stroke: "border" }
    c.add({ _tag: "Path", id: part, role: "node", part, outline: D.outline(shape, true), paint })
    const t = box(f.name, fonts.bold, 160)
    c.halo(`${part}#label`, part, "label", t, fonts.bold, x + FORCE / 2, y + half + 4, "middle")
    c.points[part] = { x: x + FORCE / 2, y }
  })
}

const plot = (model: Wardley, context: Diagram.DrawEnv, plotW: number, naturalW: number) => {
  const c = canvas(model, context, plotW, naturalW)
  const legend = frame(c)
  const p = places(c)
  notes(c, p)
  const named = links(c, p)
  const words = nodes(c, p)
  for (const place of [...named, ...words]) place()
  extras(c, legend)
  c.marks.push(...c.late)
  // The author's nudges: a part and its words move; a link's line, heads and words follow its ends; a pipeline's box
  // stays round its parts.
  const parts = Array.flatMap(["nodes", "links", "notes", "annotations", "forces"] as const, (collection) => {
    const list: ReadonlyArray<unknown> = model[collection] ?? []
    const keys = Part.keysOf(list, collection === "links" ? LINKS : { key: collection, id: "id" })
    return Array.map(list, (element, i) => [collection, keys[i] ?? "", element, `${collection}/${keys[i]}`] as const)
  })
  const lk = Part.keysOf(model.links, LINKS)
  const joins = new Map(
    Array.map(model.links, (l, i) => [`links/${lk[i]}`, [`nodes/${l.from}`, `nodes/${l.to}`] as const])
  )
  const ends = (k: Scene.Mark) => {
    const j = k.part === undefined ? undefined : joins.get(k.part)
    if (j === undefined) return undefined
    return String.endsWith(k.id, "#head")
      ? [j[1], j[1]] as const
      : String.endsWith(k.id, "#tail")
      ? [j[0], j[0]] as const
      : j
  }
  const fixed = (k: Scene.Mark) => /#(pipeline|through)$/.test(k.id)
  const moved = D.nudge("wardley", context, c, { parts, ends, fixed })
  return { ...c, parts, marks: moved.marks, points: moved.points, layout: moved.problems }
}

export const drawing: Diagram.Drawing<Wardley> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = D.marginOf(m, room)
  const natural = (model.size?.width ?? WIDTH) - 96
  let plotW = natural
  let c = plot(model, context, natural, natural)
  let slope = 1
  let b = Scene.bounds(c.marks)
  for (let pass = 0; pass < 5 && room !== undefined; pass++) {
    const over = b.width + 2 * margin - room
    if (over <= 0 || plotW <= 160) break
    const next = Math.max(160, Math.floor(plotW - over / slope))
    const nc = plot(model, context, next, natural)
    const nb = b
    b = Scene.bounds(nc.marks)
    slope = Number.clamp((nb.width - b.width) / (plotW - next), { minimum: 0.25, maximum: 1 })
    plotW = next
    c = nc
  }
  return Kernel.done(D.frameScene("wardley", m, context.measure, room, margin, b, c.marks, {
    title: model.title,
    description: model.description ?? describe(model),
    points: c.points,
    layout: c.layout,
    fitProblems: c.problems
  }))
}

/** One form: the plot gives up the width the room lacks, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Wardley>> = [{ name: "map", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Wardley> = {
  name: "wardley",
  describe,
  drawing,
  forms,
  engines: [],
  collections: [{ key: "nodes" }, LINKS, { key: "notes" }, { key: "annotations" }, { key: "forces" }]
}
