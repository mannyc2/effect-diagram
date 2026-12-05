/**
 * Wardley map, part 2 of 4: the drawing, Schema-free. The plot is the map's size less its margins (900 by 600 when
 * absent): evolution runs right across the stages (the usual four, or the model's, at its boundaries when every
 * stage has one), visibility up. A component is a dot, an anchor its words in bold, a pipeline's component a square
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
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted, escape, keysOf } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import { type Keyed, styled } from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { nudge } from "../../internal/unhonored.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Wardley } from "./model.ts"

type Node = Wardley["nodes"][number]
type Pt = { x: number; y: number }
/** A box as x, y, width and height; a line from x0, y0 to x1, y1. */
type Box = readonly [number, number, number, number]
type Line = readonly [number, number, number, number]
type Spot = { readonly x: number; readonly top: number; readonly anchor: Scene.Text["anchor"] }

const LINKS = { key: "links", id: "id", ends: ["from", "to"] as const }
const [R, SQUARE, PRESS, PAD, FORCE, HEAD, ARROW] = [6, 10, 24, 15, 60, 20, 7]
const STAGES = ["Genesis", "Custom Built", "Product", "Commodity"]
const RING = { build: "subtle", buy: "accentTint", outsource: "muted", market: "canvas" } as const
const DASH = [5, 4]

/** A polyline as straight cubic segments; closed for a shape. */
const poly = (pts: ReadonlyArray<number>, closed = false): Scene.Outline => {
  const out = [pts[0] ?? 0, pts[1] ?? 0]
  for (let i = 2; i + 1 < pts.length; i += 2) Scenes.line(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  if (closed) Scenes.line(out, pts[0] ?? 0, pts[1] ?? 0)
  return { points: out, closed }
}

const nameOf = (n: Node) => n.label ?? n.id

/** The words' own box inside their halo's. */
const bare = (b: Box): Box => [b[0] + 3, b[1] + 1, b[2] - 6, b[3] - 2]

const meets = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]

/** Whether a line passes through a box (Liang-Barsky). */
const crosses = ([x0, y0, x1, y1]: Line, [l, t, w, h]: Box): boolean => {
  const [dx, dy] = [x1 - x0, y1 - y0]
  let [lo, hi] = [0, 1]
  for (const [d, q] of [[-dx, x0 - l], [dx, l + w - x0], [-dy, y0 - t], [dy, t + h - y0]] as const) {
    if (d === 0) {
      if (q < 0) return false
    } else if (d < 0) lo = Math.max(lo, q / d)
    else hi = Math.min(hi, q / d)
    if (lo > hi) return false
  }
  return true
}

/** Alt text: the title, the count, the anchors, then each component with where it sits. */
export const describe = (model: Wardley): string => {
  const anchors = model.nodes.filter((n) => n.kind === "anchor").map(nameOf)
  const rest = model.nodes.filter((n) => n.kind !== "anchor")
  const to = (n: Node) => (n.evolve === undefined ? "" : `, heading to ${Math.round(n.evolve)}`)
  const at = (n: Node) =>
    `${nameOf(n)} (visibility ${Math.round(n.visibility)}, evolution ${Math.round(n.evolution)}${to(n)})`
  const counts = `${counted(rest.length, "component", "components")} and ${
    counted(model.links.length, "link", "links")
  }`
  return [
    `${model.title ?? "A Wardley map"}: ${counts}.`,
    ...(anchors.length === 0 ? [] : [`Anchors: ${anchors.join(", ")}.`]),
    ...rest.map((n) => `- ${at(n)}`)
  ].join("\n")
}

/** What one plot draws with: its marks so far, measuring, its fonts and its scale. */
const canvas = (model: Wardley, context: Diagram.Context, plotW: number, naturalW: number) => {
  const m = context.look.metrics
  const font = (step: keyof Look.Metrics["type"], weight?: number): Text.Font => {
    const t = m.type[step]
    return { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: weight ?? t.weight }
  }
  const wrap = plotW < naturalW ? Math.max(64, Math.min(120, plotW / 2)) : undefined
  const plotH = ((model.size?.height ?? 600) - 96) * Math.max(0.75, plotW / naturalW)
  const marks: Array<Scene.Mark> = []
  const points: Record<string, Scene.Point> = {}
  const problems: Array<Problem.Problem> = []
  const late: Array<Scene.Mark> = []
  // What words keep clear of: the halos of words already placed, the lines, and the marks (with the node they draw).
  const blocked: Array<Box> = []
  const lines: Array<Line> = []
  const solid: Array<{ readonly owner?: string; readonly box: Box }> = []
  const add = (mark: Scene.Mark) => void marks.push(mark)
  /** Words whose box's top is at `top`. */
  const text = (
    id: string,
    part: string | undefined,
    role: Scene.Role,
    b: Text.Box,
    f: Text.Font,
    x: number,
    top: number,
    anchor: Scene.Text["anchor"],
    fill = "text"
  ): Scene.Text => ({
    _tag: "Text",
    id,
    role,
    part,
    x,
    y: top + b.ascent,
    lines: b.lines,
    widths: b.widths,
    font: f,
    anchor,
    paint: { fill }
  })
  /** Words measured, wrapped at `maxWidth` but never cut: the widest word sets the least width. */
  const box = (text: string, f: Text.Font, maxWidth = wrap): Text.Box => {
    const t = context.measure({ text, font: f, maxWidth })
    if (maxWidth === undefined || t.lines.length < 2) return t
    const most = Math.max(...text.split(/\s+/).map((w) => context.measure({ text: w, font: f }).width))
    return most <= maxWidth ? t : context.measure({ text, font: f, maxWidth: most })
  }
  /** The canvas halo's box round words at `x` (by `anchor`) whose top is at `top`. */
  const back = (b: Text.Box, x: number, top: number, anchor: Scene.Text["anchor"]): Box => {
    const left = anchor === "middle" ? x - b.width / 2 : anchor === "end" ? x - b.width : x
    return [left - 3, top - 1, b.width + 6, b.height + 2]
  }
  return {
    model,
    marks,
    late,
    blocked,
    lines,
    solid,
    back,
    /**
     * What words whose halo is the box `b` cover: past the axes, a line or a mark not `own`'s under the halo, other
     * words under the words themselves; 0 where they are clear.
     */
    clash: (b: Box, own?: string) =>
      (b[0] < 0 || b[1] + b[3] > plotH ? 1 : 0) + lines.filter((l) => crosses(l, b)).length +
      solid.filter((o) => o.owner !== own && meets(o.box, b)).length +
      blocked.filter((o) => meets(bare(o), bare(b))).length,
    points,
    problems,
    add,
    plotW,
    plotH,
    wrap,
    fonts: { cap: font("caption"), body: font("body"), bold: font("caption", 600), strong: font("label", 600) },
    edge: { stroke: "edge", strokeWidth: m.stroke.border },
    X: (e: number) => (e / 100) * plotW,
    Y: (v: number) => plotH - (v / 100) * plotH,
    box,
    put: (...args: Parameters<typeof text>) => add(text(...args)),
    /** Words on a canvas halo, painted after every line so that a line under them is hidden there. */
    halo: (...args: Parameters<typeof text>) => {
      const t = text(...args)
      const box = back(args[3], args[5], args[6], t.anchor)
      blocked.push(box)
      late.push({
        _tag: "Rect",
        id: `${t.id}#back`,
        role: "label",
        part: t.part,
        x: box[0],
        y: box[1],
        width: box[2],
        height: box[3],
        radius: 3,
        paint: { fill: "canvas" }
      }, t)
    },
    path: (id: string, part: string | undefined, role: Scene.Role, pts: Array<number>, paint: Scene.Paint) =>
      add({ _tag: "Path", id, role, part, outline: poly(pts), paint }),
    ring: (id: string, part: string, role: Scene.Role, x: number, y: number, r: number, paint: Scene.Paint) =>
      add({ _tag: "Ellipse", id, role, part, cx: x, cy: y, rx: r, ry: r, paint }),
    rect: (
      id: string,
      part: string | undefined,
      role: Scene.Role,
      b: readonly [number, number, number, number],
      paint: Scene.Paint,
      radius?: number
    ) => add({ _tag: "Rect", id, role, part, x: b[0], y: b[1], width: b[2], height: b[3], radius, paint })
  }
}
type Canvas = ReturnType<typeof canvas>

/** The stages across the bottom (a dashed line where each but the first starts), the grid, the axes; the y below. */
const frame = (c: Canvas): number => {
  const { box, fonts, model, path, plotH, plotW, put } = c
  const named = model.stages !== undefined && model.stages.length > 0
  const stages = named ? model.stages ?? [] : STAGES.map((name) => ({ name, boundary: undefined }))
  const custom = stages.every((s) => s.boundary !== undefined)
  let [from, bottom] = [0, plotH]
  stages.forEach((s, i) => {
    const to = custom ? Math.min(1, Math.max(from, s.boundary ?? 0)) : (i + 1) / stages.length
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
    const [gx, gy] = [(plotW * i) / 4, (plotH * i) / 4]
    path(`grid-x${i}`, undefined, "grid", [gx, 0, gx, plotH], { stroke: "grid", dash: [1, 3] })
    path(`grid-y${i}`, undefined, "grid", [0, gy, plotW, gy], { stroke: "grid", dash: [1, 3] })
  }
  path("axis", undefined, "axis", [0, 0, 0, plotH, plotW, plotH], { ...c.edge, strokeWidth: 1.5 })
  const [xt, yt] = [box("Evolution", fonts.bold, undefined), box("Visibility", fonts.bold, undefined)]
  put("axis#evolution", undefined, "axis", xt, fonts.bold, plotW / 2, bottom + 6, "middle")
  put("axis#visibility", undefined, "axis", yt, fonts.bold, 0, -yt.height - 6, "start")
  c.blocked.push(c.back(yt, 0, -yt.height - 6, "start"))
  return bottom + 6 + xt.height + 12
}

/** Where each node is (a pipeline's component on the top edge of the box round its parts), and how lines meet it. */
const places = (c: Canvas) => {
  const { X, Y, model } = c
  const pos = new Map<string, Pt>(model.nodes.map((n) => [n.id, { x: X(n.evolution), y: Y(n.visibility) }]))
  const parts = new Map<string, Array<Node>>()
  for (const n of model.nodes) {
    if (n.pipeline !== undefined && n.pipeline !== n.id && pos.has(n.pipeline)) {
      parts.set(n.pipeline, [...(parts.get(n.pipeline) ?? []), n])
    }
  }
  for (const [id, list] of parts) {
    const xs = list.map((n) => X(n.evolution)).sort((a, b) => a - b)
    const [left, right] = [xs[0] ?? 0, xs.at(-1) ?? 0]
    const y = Y(list.toSorted((a, b) => a.evolution - b.evolution)[0]?.visibility ?? 0)
    const [top, part] = [y - 2 * R, `nodes/${id}`]
    pos.set(id, { x: (left + right) / 2, y: top - SQUARE / 6 })
    const [bx, bw] = [left - PAD, right - left + 2 * PAD]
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
  const byId = new Map(model.nodes.map((n) => [n.id, n]))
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
  let [best, least] = [spots[0] ?? { x: 0, top: 0, anchor: "start" as const }, Infinity]
  for (const spot of spots) {
    const n = c.clash(c.back(t, spot.x, spot.top, spot.anchor), own)
    if (n < least) [best, least] = [spot, n]
    if (n === 0) break
  }
  return [best, least > 0]
}

/** Words that cover something, said: where they had no clear spot, or where they were put (`where`). */
const said = (c: Canvas, at: string, part: string, where?: string) =>
  c.problems.push({
    code: "overlap",
    severity: "warning",
    at,
    message: where === undefined
      ? `${part}'s label has no spot clear of the lines, the marks, the other words and the axes`
      : `${part}'s label lies over a line, a mark, other words or an axis, ${where}`
  })

/** The links' lines and arrowheads, and their words to place once every line and mark is down. */
const links = (c: Canvas, p: Places): Array<() => void> => {
  const { box, fonts, model } = c
  const keys = keysOf(model.links, LINKS)
  const named: Array<() => void> = []
  const omitted = (part: string, message: string) =>
    c.problems.push({ code: "omitted", severity: "warning", at: `/${part}`, message })
  model.links.forEach((l, k) => {
    const [a, b, part] = [p.pos.get(l.from), p.pos.get(l.to), `links/${keys[k]}`]
    if (a === undefined || b === undefined) return
    // A part's link to its own pipeline is the box.
    if (p.byId.get(l.from)?.pipeline === l.to) return omitted(part, `${keys[k]} is drawn as its pipeline's box`)
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    const [ux, uy] = d > 0 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [0, 0]
    const [s, e] = [p.reach(l.from, ux, uy), p.reach(l.to, -ux, -uy)]
    if (l.from === l.to || s + e >= d) return omitted(part, `${keys[k]} is not drawn: its ends touch`)
    const [fw, bw] = [
      l.flow === "forward" || l.flow === "bidirectional",
      l.flow === "backward" || l.flow === "bidirectional"
    ]
    const [x0, y0, x1, y1, cut] = [a.x + ux * s, a.y + uy * s, b.x - ux * e, b.y - uy * e, ARROW * 0.8]
    const [h, t0] = [fw ? cut : 0, bw ? cut : 0]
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
      const spots = along.map(([f, o]): Spot => {
        const [px, py] = [uy * side * o, -ux * side * o]
        const away = 5 + (Math.abs(px) * t.width) / 2 + (Math.abs(py) * t.height) / 2
        const [cx, cy] = [a.x + (b.x - a.x) * f + px * away, a.y + (b.y - a.y) * f + py * away]
        return { x: cx, top: cy - t.height / 2, anchor: "middle" }
      })
      const [at, covered] = settle(c, t, spots)
      c.halo(`${part}#label`, part, "label", t, fonts.cap, at.x, at.top, "middle", "text2")
      if (covered) said(c, `/links/${escape(keys[k] ?? "")}`, part)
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
) => {
  const [bx, by, nx, ny] = [x - ux * ARROW, y - uy * ARROW, (-uy * ARROW) / 2, (ux * ARROW) / 2]
  const outline = poly([x, y, bx + nx, by + ny, bx - nx, by - ny], true)
  c.add({ _tag: "Path", id, role, part, outline, paint: { fill } })
}

/** Where it is heading: a dashed arrow in the accent to a ring there. */
const heading = (c: Canvas, p: Places, n: Node, x: number, y: number, part: string, evolve: number) => {
  const [tx, ty] = [c.X(evolve), c.Y(n.visibility)]
  const d = Math.hypot(tx - x, ty - y)
  const [ux, uy] = d > 0 ? [(tx - x) / d, (ty - y) / d] : [0, 0]
  const s = p.reach(n.id, ux, uy)
  const accent = { stroke: "accent", strokeWidth: c.edge.strokeWidth }
  const [ex, ey, cut] = [tx - ux * (R + 2), ty - uy * (R + 2), ARROW * 0.8]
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
    const [t, bx] = [1.2 * R, 1.2 * R * Math.cos(Math.PI / 6)]
    const tri = [x, y - t, x - bx, y + t / 2, x + bx, y + t / 2]
    c.add({ _tag: "Path", id: `${part}#market`, role: "decoration", part, outline: poly(tri, true), paint: edge })
    for (let i = 0; i < 3; i++) {
      c.ring(`${part}#market-${i}`, part, "decoration", tri[2 * i] ?? 0, tri[2 * i + 1] ?? 0, 0.7 * R, {
        fill: "canvas",
        ...edge
      })
    }
  } else if (p.parts.has(n.id)) {
    c.rect(`${part}#dot`, part, "decoration", [x - SQUARE / 2, y - SQUARE / 2, SQUARE, SQUARE], {
      fill: "canvas",
      ...edge
    })
  } else c.ring(`${part}#dot`, part, "decoration", x, y, R, { fill: "canvas", ...edge })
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
    const [ox, oy] = [n.labelOffset?.x, n.labelOffset?.y]
    if (n.kind === "anchor") {
      // The words are the anchor, padded to the least size one can press.
      const b = p.anchors.get(n.id) ?? box(nameOf(n), fonts.strong)
      const [cx, cy] = [x + (ox ?? 0), y + (oy ?? -3)]
      const [w, h] = [Math.max(PRESS, b.width + 10), Math.max(PRESS, b.height)]
      c.rect(part, part, "node", [cx - w / 2, cy - h / 2, w, h], { fill: "none" })
      // Its words stand where it is: blocked now, so that no other words are put on them.
      c.blocked.push(c.back(b, cx, cy - b.height / 2, "middle"))
      words.push(() => c.halo(`${part}#label`, part, "label", b, fonts.strong, cx, cy - b.height / 2, "middle"))
      continue
    }
    dot(c, p, n, x, y, part)
    const b = box(nameOf(n), fonts.body)
    const lift = 8 + (n.sourcing === undefined ? 0 : 10)
    const [above, below, beside] = [y - lift - b.height, y + lift, y - b.height / 2]
    // Where its author puts it, or under its pipeline's box; else up and right, then the other corners, the sides,
    // above and below.
    const [authored, inside] = [
      ox !== undefined || oy !== undefined,
      n.pipeline !== undefined && p.parts.has(n.pipeline)
    ]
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
      if (covered) said(c, `/nodes/${escape(n.id)}`, part, where)
    })
  }
  return words
}

/** Notes, where their authors put them: first, so that a component's words keep clear of them. */
const notes = (c: Canvas, p: Places) => {
  const { X, Y, box, fonts, model, plotW } = c
  const notes = model.notes ?? []
  keysOf(notes, { key: "notes", id: "id" }).forEach((key, i) => {
    const n = notes[i]
    if (n === undefined) return
    const part = `notes/${key}`
    const t = box(n.text, fonts.bold, Math.min(360, plotW * 0.6))
    const [x, top] = [X(n.evolution), Y(n.visibility) - t.ascent]
    c.halo(part, part, "note", t, fonts.bold, x, top, "start")
    c.points[part] = { x, y: Y(n.visibility) }
    // Its halo hides what it is put over; a component there is said, not lost in silence.
    for (const [id, q] of p.pos) {
      if (q.x + R > x - 3 && q.x - R < x + t.width + 3 && q.y + R > top - 1 && q.y - R < top + t.height + 1) {
        const message = `${part} lies over nodes/${id}, where its author put it`
        c.problems.push({ code: "overlap", severity: "warning", at: `/${part}`, message })
      }
    }
  })
}

/** Annotations (numbered rings, their words listed in a box) and the arrows of forces. */
const extras = (c: Canvas, legend: number) => {
  const { X, Y, box, edge, fonts, model, plotH, plotW } = c
  const annotations = model.annotations ?? []
  keysOf(annotations, { key: "annotations", id: "id" }).forEach((key, i) => {
    const a = annotations[i]
    if (a === undefined) return
    const part = `annotations/${key}`
    const t = box(String(a.number), fonts.bold, undefined)
    const [x, y, r] = [X(a.evolution), Y(a.visibility), Math.max(PRESS / 2, t.width / 2 + 4)]
    c.ring(part, part, "note", x, y, r, { fill: "canvas", ...edge })
    c.put(`${part}#number`, part, "label", t, fonts.bold, x, y - t.height / 2, "middle")
    c.points[part] = { x, y }
  })
  const listed = annotations.filter((a) => a.text !== undefined && a.text !== "").toSorted((a, b) =>
    a.number - b.number
  )
  if (listed.length > 0) {
    const most = c.wrap === undefined ? 320 : Math.max(80, plotW - 20)
    const lines = listed.map((a) => box(`${a.number}. ${a.text}`, fonts.cap, most))
    const [w, h] = [Math.max(...lines.map((l) => l.width)) + 20, lines.reduce((s, l) => s + l.height, 0) + 14]
    const at = model.annotationsAt
    const bx = at === undefined ? 0 : Math.min(Math.max(0, X(at.evolution)), Math.max(0, plotW - w))
    const by = at === undefined ? legend : Math.min(Math.max(0, Y(at.visibility)), Math.max(0, plotH - h))
    c.rect("annotations", undefined, "legend", [bx, by, w, h], { fill: "canvas", stroke: "border" }, 6)
    let top = by + 7
    lines.forEach((l, i) => {
      c.put(`annotations#${i}`, undefined, "legend", l, fonts.cap, bx + 10, top, "start")
      top += l.height
    })
  }
  const forces = model.forces ?? []
  keysOf(forces, { key: "forces", id: "id" }).forEach((key, i) => {
    const f = forces[i]
    if (f === undefined) return
    const part = `forces/${key}`
    const [x, y, half, on] = [X(f.evolution), Y(f.visibility), 15, f.slows !== true]
    const [tip, tail, neck] = on ? [x + FORCE, x, x + FORCE - HEAD] : [x, x + FORCE, x + HEAD]
    const [a, b] = [half / 2, half]
    const shape = [tail, y - a, neck, y - a, neck, y - b, tip, y, neck, y + b, neck, y + a, tail, y + a]
    const paint = on ? { fill: "accentTint", stroke: "accentLine" } : { fill: "subtle", stroke: "border" }
    c.add({ _tag: "Path", id: part, role: "node", part, outline: poly(shape, true), paint })
    const t = box(f.name, fonts.bold, 160)
    c.halo(`${part}#label`, part, "label", t, fonts.bold, x + FORCE / 2, y + half + 4, "middle")
    c.points[part] = { x: x + FORCE / 2, y }
  })
}

const plot = (model: Wardley, context: Diagram.Context, plotW: number, naturalW: number) => {
  const c = canvas(model, context, plotW, naturalW)
  const legend = frame(c)
  const p = places(c)
  notes(c, p)
  const [named, words] = [links(c, p), nodes(c, p)]
  for (const place of [...named, ...words]) place()
  extras(c, legend)
  c.marks.push(...c.late)
  // The author's nudges: a part and its words move; a link's line, heads and words follow its ends; a pipeline's box
  // stays round its parts.
  const parts = (["nodes", "links", "notes", "annotations", "forces"] as const).flatMap((collection) => {
    const list: ReadonlyArray<unknown> = model[collection] ?? []
    const keys = keysOf(list, collection === "links" ? LINKS : { key: collection, id: "id" })
    return list.map((element, i) => [collection, keys[i] ?? "", element, `${collection}/${keys[i]}`] as const)
  })
  const lk = keysOf(model.links, LINKS)
  const joins = new Map(model.links.map((l, i) => [`links/${lk[i]}`, [`nodes/${l.from}`, `nodes/${l.to}`] as const]))
  const ends = (k: Scene.Mark) => {
    const j = k.part === undefined ? undefined : joins.get(k.part)
    if (j === undefined) return undefined
    return k.id.endsWith("#head") ? [j[1], j[1]] as const : k.id.endsWith("#tail") ? [j[0], j[0]] as const : j
  }
  const fixed = (k: Scene.Mark) => /#(pipeline|through)$/.test(k.id)
  const moved = nudge("wardley", context, c, { parts, ends, fixed })
  return { ...c, marks: moved.marks, points: moved.points, layout: moved.problems }
}

export const drawing: Diagram.Drawing<Wardley> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const natural = (model.size?.width ?? 900) - 96
  const t = m.type.title
  const head: Text.Font = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  const most = room === undefined ? undefined : room - 2 * margin
  const title = model.title ? context.measure({ text: model.title, font: head, maxWidth: most }) : undefined
  // Drawn at its size; where that hangs over the room, the plot gives up the width it lacks, by the share of the
  // drawing's width that moves with the plot's (the last pass's ratio).
  let [plotW, c, slope] = [natural, plot(model, context, natural, natural), 1]
  let b = Scenes.bounds(c.marks)
  for (let pass = 0; pass < 5 && room !== undefined; pass++) {
    const over = b.width + 2 * margin - room
    if (over <= 0 || plotW <= 160) break
    const next = Math.max(160, Math.floor(plotW - over / slope))
    const [nc, nb] = [plot(model, context, next, natural), b]
    b = Scenes.bounds(nc.marks)
    slope = Math.min(1, Math.max(0.25, (nb.width - b.width) / (plotW - next)))
    ;[plotW, c] = [next, nc]
  }
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const width = Math.max(b.width, title?.width ?? 0) + 2 * margin
  const empty = Scenes.empty(width, top + b.height + margin)
  const look = looked(model, context.look)
  const base = Scenes.translate({ ...empty, marks: look.paint(c.marks), points: c.points }, {
    x: margin - b.x,
    y: top - b.y
  })
  const heading: ReadonlyArray<Scene.Mark> = title === undefined ? [] : [{
    _tag: "Text",
    id: "title",
    role: "title",
    x: margin,
    y: margin + title.ascent,
    lines: title.lines,
    widths: title.widths,
    font: head,
    anchor: "start",
    paint: { fill: "text" }
  }]
  return Run.done({
    ...base,
    type: "wardley",
    title: model.title ?? "",
    description: model.description ?? describe(model),
    marks: [...heading, ...base.marks],
    layout: c.layout,
    fit: { ...base.fit, problems: [...c.problems, ...look.problems] }
  })
}

/**
 * The look's rules on each part's marks: a component's dot takes fill, stroke, strokeWidth, dash and opacity, its lines
 * (a link, the evolve arrow) all but fill and an arrowhead the stroke as its fill, its words `color`; `hidden` leaves
 * the part out but keeps its place; what else a rule sets is said `unhonored`.
 */
const looked = (model: Wardley, look: Look.Look) => {
  const at = (key: string, list: ReadonlyArray<unknown>) =>
    keysOf(list, { key, id: "id" }).map((k, i) => [key, k, list[i], `${key}/${k}`] as const)
  const keyed: Keyed = [
    ...model.nodes.map((n) => ["nodes", n.id, n, `nodes/${n.id}`] as const),
    ...keysOf(model.links, LINKS).map((k, i) => ["links", k, model.links[i], `links/${k}`] as const),
    ...at("notes", model.notes ?? []),
    ...at("annotations", model.annotations ?? []),
    ...at("forces", model.forces ?? [])
  ]
  const kit = styled(look, "wardley", () => keyed, model.look?.rules, /^#dot$/)
  const [style, parts] = [Looks.styler(look, "wardley"), new Map(keyed.map(([c, k, e, n]) => [n, [c, k, e] as const]))]
  const head = (k: Scene.Mark): Scene.Mark => {
    const at = k.part === undefined || !/#(head|tail|evolve-head)$/.test(k.id) ? undefined : parts.get(k.part)
    const stroke = at === undefined ? undefined : style(...at, k.role).stroke
    return stroke === undefined ? k : { ...k, paint: { ...k.paint, fill: stroke } }
  }
  const any = Looks.rulesOf(look, "wardley").some((r) => r.when.state === undefined)
  return {
    paint: (marks: ReadonlyArray<Scene.Mark>) => (any ? kit.paint(marks).map(head) : marks),
    problems: kit.problems
  }
}

/** One form: the plot gives up the width the room lacks, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Wardley>> = [{ name: "map", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Wardley> = { name: "wardley", drawing, forms, engines: [] }
