/**
 * The graph kit's painting, in the look's tokens: groups outermost first with their captions, lines and their ends,
 * nodes with their outlines, details, labels and compartments, line labels clear of nodes and of each other, and the
 * frame (the title, numbered notes, points and problems).
 */
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { type Box } from "./dodge.ts"
import * as D from "./draw.ts"
import type { Placed } from "./graphArrange.ts"
import { along, DOTS, icon, own, parse, type Pt, shorten, tangent, v } from "./graphGeometry.ts"
import type { GroupSpec, Prep } from "./graphPrepare.ts"
const strokeOf = (m: Look.Metrics, s: Look.Style, fallback: number): number => D.strokeWidth(m, s.strokeWidth, fallback)

const set = (box: Text.Box, font: Text.Font, fill = "text"): S.Words => ({
  given: true,
  box,
  font,
  fill,
  width: box.width,
  height: box.height
})

/**
 * A graph's board (kit/Draw's `Board`): lines and boxes in `marks`, labels and their backings `over` them, the boxes
 * labels keep clear of, the groups of a node drawn as one (a node with a picture), and what painting this draw found
 * (a group holding nothing, a line with no route, an end the look lacks): its own, never the preparation's, which a
 * form's `needs` and its draw share and a draw may be run on again.
 */
export type Canvas = ReturnType<typeof canvas>

/** An empty canvas, for one draw. */
export const canvas = (m: Look.Metrics) => {
  const marks: Array<Scene.Mark> = []
  const over: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  return {
    marks,
    over,
    problems,
    blocked: Array.empty<Box>(),
    groups: Array.empty<Scene.Group>(),
    pen: S.painter(m, marks),
    words: S.painter(m, over),
    say: (code: Problem.Code, at: string, message: string) => void problems.push(Problem.make(code, `/${at}`, message))
  }
}

/** Two problems that say the same thing at the same place. */
const sameProblem = (q: Problem.Problem, o: Problem.Problem): boolean =>
  q.code === o.code && q.at === o.at && q.message === o.message

type Node = Prep["nodes"][number]

/** Where a node's picture is drawn and its corners, and where its label goes when the picture moves it. */
interface Pictured {
  readonly box: Box
  readonly radius: number | undefined
  /** The label's first line's top. */
  readonly top?: number
  /** The label's middle. */
  readonly cx?: number
  /** Whether the label takes a backing: it lies on the picture. */
  readonly backed?: boolean
}

/** The box shapes a picture fills whole, with their corners: the node's box is the box its shape is drawn round. */
const BOXY: ReadonlyArray<string> = ["box", "round", "stadium", "text"]

/**
 * Where a node's picture is drawn, its corners, and where its label goes when the picture moves it. Above or before
 * the label, the two are centred together where the label would be. Filling the node, it covers the box the shape is
 * drawn round: the whole of a box, round or stadium node inside its border, with its corners. As a badge, it is centred
 * on the node box's top right corner.
 */
const placePicture = (
  n: Node,
  picture: NonNullable<Node["picture"]>,
  m: Look.Metrics,
  bx: number,
  by: number,
  border: number
): Pictured => {
  const { width, height, image } = picture
  const ox = bx + n.cx * n.w
  const oy = by + n.cy * n.h
  const [lw, lh] = n.label === "" ? [0, 0] : [n.text.width, n.text.height]
  const gap = m.space.grid
  switch (picture.at) {
    case "top": {
      const y0 = oy - (height + (lh > 0 ? gap + lh : 0)) / 2
      return { box: [ox - width / 2, y0, width, height], radius: image.radius, top: y0 + height + gap, cx: ox }
    }
    case "left": {
      const x0 = ox - (width + (lw > 0 ? 2 * gap + lw : 0)) / 2
      const box: Box = [x0, oy - height / 2, width, height]
      return { box, radius: image.radius, top: oy - lh / 2, cx: x0 + width + 2 * gap + lw / 2 }
    }
    case "fill": {
      if (!BOXY.includes(n.shape)) {
        const [w, h] = picture.content
        return { box: [ox - w / 2, oy - h / 2, w, h], radius: image.radius, backed: true }
      }
      const inset = n.shape === "text" ? 0 : border / 2
      const corner = n.shape === "stadium"
        ? n.h / 2
        : n.shape === "round"
        ? m.radius.group
        : n.shape === "box"
        ? m.radius.bar
        : 0
      const box: Box = [bx + inset, by + inset, n.w - 2 * inset, n.h - 2 * inset]
      return { box, radius: image.radius ?? Math.max(0, corner - inset), backed: true }
    }
    case "badge":
      return { box: [bx + n.w - width / 2, by - height / 2, width, height], radius: image.radius }
  }
}

/** Groups outermost first, with captions; then lines and their ends. */
export const paintGroupsAndLines = (p: Prep, at: Placed, c: Canvas) => {
  const { m, look, spec, groups, edges } = p
  const depth = (g: GroupSpec): number =>
    g.parent === undefined
      ? 0
      : 1 + Option.match(Array.findFirst(spec.groups, (q) => q.key === g.parent), { onNone: () => 0, onSome: depth })
  // The lines' points, x then y, to find those under a caption's strip (not clipped till after).
  const runs = groups.length === 0 ? [] : Array.map(at.routes, (r) => Geometry.flatten(r))
  const boxes = Array.map(runs, (points) => Geometry.boxOfFlat(points))
  for (const g of Array.sortWith(groups, depth, Number.Order)) {
    const b = at.boxOf(g.key)
    if (g.s.hidden === true) continue
    if (b === undefined || !(b[2] > 0)) {
      c.say("omitted", g.key, `the group ${g.id} holds nothing; it is not drawn`)
      continue
    }
    const tint = g.s.fill ?? (depth(g) % 2 === 0 ? "subtle" : "muted")
    const edge = g.s.stroke === undefined ? {} : { stroke: g.s.stroke, strokeWidth: strokeOf(m, g.s, m.stroke.border) }
    const said = g.text === undefined ? { label: g.id } : {}
    c.pen.rect(g.key, "", b, { fill: tint, ...edge }, { role: "group", radius: m.radius.group, ...said })
    if (g.text === undefined) continue
    const ink = g.s.color ?? "text2"
    const h = g.text.height
    const wide = g.text.width + icon(g)
    const strip = { x: b[0], y: b[1], width: b[2], height: h + 8 }
    const passing = Array.flatMap(runs, (points, k) => {
      const box = boxes[k]
      return box === undefined || !Geometry.overlaps(box, strip)
        ? []
        : Array.filter(points, (x, i) => {
          const y = v(points, i + 1)
          return i % 2 === 0 && x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + h + 8
        })
    }).sort(Number.Order)
    let start = b[0] + 8
    for (const q of [...passing, b[0] + b[2] - 4]) {
      if (q - 6 - start >= wide) break
      start = Math.max(start, q + 6)
    }
    if (start + wide > b[0] + b[2] - 4) start = b[0] + 8
    const cap: Box = [start + icon(g), b[1] + 4, g.text.width, h]
    c.blocked.push([start, cap[1], wide, h])
    for (const [j, sub] of (g.icon === undefined ? [] : p.unit(g.icon)).entries()) {
      const points = Array.map(sub.points, (q, k) => (k % 2 === 0 ? start + q * h : cap[1] + q * h))
      c.words.path(g.key, `icon${j}`, points, { stroke: ink, fill: "none" }, { role: "decoration" })
    }
    c.words.rect(g.key, "back", [cap[0] - 2, cap[1], cap[2] + 4, cap[3]], { fill: tint }, { role: "label" })
    c.words.text(g.key, "label", set(g.text, g.font, ink), [cap[0], cap[1]])
  }
  Array.forEach(edges, (e, k) => {
    const r = at.routes[k] ?? []
    if (e.line === "invisible" || e.s.hidden === true) return
    if (r.length < 4) {
      c.say("omitted", e.key, `the engine gave the line ${e.id} no route; it is not drawn`)
      return
    }
    at.clip(r, true, e.to)
    at.clip(r, false, e.from)
    const w = strokeOf(m, e.s, e.line === "thick" ? m.stroke.emphasis * 1.5 : m.stroke.edge)
    const color = e.s.stroke ?? "edge"
    const of = { part: e.part, id: e.key }
    const ends: Array<Scene.Mark> = []
    const tip = S.painter(m, ends)
    const addEnd = (end: boolean, name: string) => {
      const def = name === "none" ? undefined : own(look.markers, name) ?? look.markers["arrow"]
      if (def === undefined) return
      if (own(look.markers, name) === undefined) {
        c.say("unknown-marker", e.key, `the line end ${name} is not in the look; drawn as an arrow`)
      }
      const len = Geometry.markerLength(def.size, w)
      const [tx, ty] = tangent(r, end)
      const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
      for (const [j, sub] of parse(def.path).entries()) {
        const points = Geometry.placeMarker(sub.points, ex, ey, tx, ty, len)
        // An unfilled closed end (a hollow triangle or diamond) is backed by the canvas, so the line stops at it.
        const filled = def.filled !== false && sub.closed
        const ink = filled ? { fill: color } : { fill: sub.closed ? "canvas" : "none", stroke: color, strokeWidth: w }
        tip.path(of, `${end ? "head" : "tail"}${j}`, points, ink, { closed: sub.closed })
      }
      if (def.filled !== false) shorten(r, end, len * 0.8)
    }
    addEnd(true, e.s.head ?? e.head)
    addEnd(false, e.s.tail ?? e.tail)
    const dash = e.s.dash ?? (e.line === "dotted" ? [3 * w, 2.5 * w] : undefined)
    const ink = { fill: "none", stroke: color, strokeWidth: w, ...(dash && { dash }) }
    c.pen.path(of, "", r, ink)
    c.marks.push(...ends)
  })
}

/** A node's paint: its look rule's fill and stroke, else the look's surface and border (a diamond's stroke is strong). */
const paintOf = (n: Node, m: Look.Metrics): Scene.Paint => ({
  fill: n.s.fill ?? (n.shape === "f-circ" ? "strong" : "surface"),
  stroke: n.s.stroke ?? (n.shape === "diamond" ? "strong" : "border"),
  strokeWidth: strokeOf(m, n.s, n.shape === "diamond" ? m.stroke.edge : m.stroke.border)
})

/**
 * A node's words' colour. `ink` on a fill the author chose: the paint picks the look's text that reads on it, in each
 * scheme. The rail form draws no fill behind the label.
 */
const inkOf = (n: Node, rail: boolean): string =>
  rail && n.s.fill !== undefined ? "text" : n.s.color ?? (n.s.fill === undefined ? "text" : "ink")

/** A node's label's first line's top: where its picture puts it, else by its shape. */
const labelTop = (n: Node, rail: boolean, by: number, pic: Pictured | undefined): number =>
  pic?.top ??
    (rail
      ? by + (n.h - n.text.height) / 2
      : by + (DOTS.includes(n.shape) ? 24 : n.figure === undefined ? n.cy * n.h - n.text.height / 2 : n.figure[1] + 4))

/** A node's label's middle: where its picture puts it, else by its shape. */
const labelMiddle = (n: Node, rail: boolean, bx: number, pic: Pictured | undefined): number =>
  pic?.cx ?? (rail ? bx + 24 + n.text.width / 2 : bx + n.cx * n.w)

/** A node's picture among its marks, where `placePicture` puts it; line labels keep clear of a badge. */
const paintPicture = (
  n: Node,
  picture: NonNullable<Node["picture"]>,
  m: Look.Metrics,
  [bx, by, border]: readonly [number, number, number],
  marks: Array<Scene.Mark>,
  blocked: Array<Box>
): Pictured => {
  const pic = placePicture(n, picture, m, bx, by, border)
  const { href, fit, alt } = picture.image
  const [x, y, width, height] = pic.box
  marks.push({
    _tag: "Image",
    id: `${n.key}#image`,
    role: "decoration",
    part: n.key,
    ...{ x, y, width, height, href, fit, radius: pic.radius, alt },
    ...(n.link === undefined ? {} : { link: n.link })
  })
  if (picture.at === "badge") blocked.push(pic.box)
  return pic
}

/** Nodes: outline, details and label. */
export const paintNodes = (p: Prep, at: Placed, c: Canvas) => {
  const { m, look, unit, rail } = p
  const { x, y } = at
  Array.forEach(p.nodes, (n, i) => {
    const bx = v(x, i) - n.w / 2
    const by = v(y, i) - n.h / 2
    c.blocked.push([bx, by, n.w, n.h])
    if (n.s.hidden === true) return
    // A node with a picture is one group: its marks in one run, its labels among them rather than `over` them.
    const card: Array<Scene.Mark> | undefined = n.picture === undefined ? undefined : []
    const pen = card === undefined ? c.pen : S.painter(m, card)
    const words = card === undefined ? c.words : pen
    const paint = paintOf(n, m)
    const detail = { fill: "none", stroke: paint.stroke, strokeWidth: paint.strokeWidth }
    const of = { part: n.key, ...(n.link === undefined ? {} : { link: n.link }) }
    const role = (name: string) => (name === "" ? "node" as const : "decoration" as const)
    const ring = (name: string, cx: number, cy: number, r: number, over: Partial<Scene.Paint> = {}) =>
      pen.circle(of, name, [cx, cy, r], { ...paint, ...over }, { role: role(name) })
    // The look's outline for the shape in a box; later subpaths are stroked details.
    const outline = ([ox, oy, ow, oh]: Box) => {
      const open = String.startsWith(own(look.shapes, n.shape)?.path ?? "", "!")
      Array.forEach(unit(n.shape), (sub, j) => {
        const points = Array.map(sub.points, (q, k) => (k % 2 === 0 ? ox + q * ow : oy + q * oh))
        const closed = j === 0 && !open && sub.closed
        const name = j === 0 ? "" : `${j}`
        pen.path(of, name, points, closed ? paint : detail, { role: role(name), closed })
      })
    }
    const paintShape = () => {
      if (n.shape === "rail") {
        ring("", bx + 10, by + 10, 5, { fill: n.s.fill ?? "edge", stroke: "canvas" })
      } else if (n.figure !== undefined) outline([v(x, i) - n.figure[0] / 2, by, n.figure[0], n.figure[1]])
      else if (DOTS.includes(n.shape)) {
        if (!Look.NATIVE_SHAPES.includes(n.shape)) outline([v(x, i) - 9, by + 1, 18, 18])
        else ring("", v(x, i), by + 10, 9, n.shape === "sm-circ" ? { fill: n.s.fill ?? "strong" } : {})
        if (n.shape === "fr-circ") {
          ring("inner", v(x, i), by + 10, 5, { fill: n.s.stroke ?? "strong", stroke: "none" })
        }
      } else if (n.shape === "circle" || n.shape === "dbl-circ") {
        const r = Math.min(n.w, n.h) / 2
        ring("", v(x, i), v(y, i), r)
        if (n.shape === "dbl-circ") ring("inner", v(x, i), v(y, i), r - 4, { fill: "none" })
      } else if (n.shape === "text") pen.rect(of, "", [bx, by, n.w, n.h], { fill: "canvas", stroke: "none" })
      else if (Look.NATIVE_SHAPES.includes(n.shape)) {
        const radius = n.shape === "stadium" ? n.h / 2 : n.shape === "round" ? m.radius.group : m.radius.bar
        pen.rect(of, "", [bx, by, n.w, n.h], paint, { radius })
      } else outline([bx, by, n.w, n.h])
    }
    paintShape()
    const pic = n.picture === undefined
      ? undefined
      : paintPicture(n, n.picture, m, [bx, by, paint.strokeWidth ?? 0], card ?? [], c.blocked)
    const ink = inkOf(n, rail)
    const top = labelTop(n, rail, by, pic)
    const cx = labelMiddle(n, rail, bx, pic)
    if (n.label !== "") {
      if (pic?.backed === true) {
        const w = n.text.width + 8
        const h = n.text.height + 4
        const back = { fill: paint.fill ?? "surface" }
        words.rect(n.key, "back", [cx - w / 2, top - 2, w, h], back, { role: "label", radius: 3 })
      }
      words.text(n.key, "label", set(n.text, n.font, ink), [cx, top], { anchor: "middle" })
    }
    // Compartments: a rule above each, its rows' cells in columns from the left padding.
    let y0 = by + n.head
    Array.forEach(n.rows ?? [], (sec, k) => {
      pen.path(n.key, `rule${k}`, D.poly([bx, y0, bx + n.w, y0]), detail, { role: "decoration" })
      let ry = y0 + 4
      Array.forEach(sec, (row, j) => {
        let rx = bx + m.space.nodePadding[1]
        Array.forEach(row, (t, q) => {
          words.text(n.key, `${k}.${j}.${q}`, set(t, n.rowFont, ink), [rx, ry])
          rx += (n.cols[q] ?? 0) + m.font.size
        })
        ry += Math.max(0, Number.ReducerMax.combineAll(Array.map(row, (t) => t.height)))
      })
      y0 += n.bands[k] ?? 0
    })
    if (card !== undefined) {
      c.groups.push({ id: n.key })
      c.marks.push(...Array.map(card, (mark) => ({ ...mark, group: n.key })))
    }
  })
}

const ANYWHERE: Box = [-1e6, -1e6, 2e6, 2e6]

/** Edge labels: the engine's place first, then along the line and beside it, clear of nodes and each other. */
export const placeLabels = (p: Prep, at: Placed, c: Canvas) => {
  // End labels first, beside the line and its end mark, on whichever side is clear; the line's label then keeps
  // clear of them.
  const ends = Array.flatMap(p.edges, (e, k) => {
    const r = at.routes[k] ?? []
    return Array.flatMap([[false, e.fromText], [true, e.toText]] as const, ([end, t]) => {
      if (t === undefined || e.s.hidden === true || r.length < 4) return []
      const w = t.width + 6
      const h = t.height + 2
      const [tx, ty] = tangent(r, end)
      const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
      const flat = Math.abs(tx) > Math.abs(ty)
      const boxes = Array.flatMap([4, 16, 30], (d) =>
        Array.map([1, -1], (side): Box => {
          const along = d + (flat ? w : h) / 2
          const off = side * ((flat ? h : w) / 2 + 8)
          return [ex - tx * along - ty * off - w / 2, ey - ty * along + tx * off - h / 2, w, h]
        }))
      const name = end ? "to" : "from"
      return [{ e, name, back: `${name}-back`, words: set(t, e.font), boxes, down: 1 }]
    })
  })
  const middles = Array.flatMap(p.edges, (e, k) => {
    const r = at.routes[k] ?? []
    if (e.text === undefined || e.s.hidden === true || r.length < 4) return []
    const w = e.text.width + 8
    const h = e.text.height + 4
    const tries: Array<Pt> = globalThis.Number.isNaN(v(at.labels, k * 2)) || at.labels.length <= k * 2
      ? []
      : [[v(at.labels, k * 2), v(at.labels, k * 2 + 1)]]
    const loop = e.from === e.to
    for (const t of loop ? [0.5] : [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const [px, py] = along(r, t)
      // A loop's normal points out of it, from the middle of its ends through its own middle: the label beside it.
      const [ox, oy] = tangent([(v(r, 0) + v(r, r.length - 2)) / 2, (v(r, 1) + v(r, r.length - 1)) / 2, px, py], true)
      const [tx, ty] = loop ? [oy, -ox] : tangent(r, true)
      const side = Math.abs(tx) > Math.abs(ty) ? h / 2 + 4 : w / 2 + 6
      tries.push([px, py], [px - ty * side, py + tx * side], [px + ty * side, py - tx * side])
    }
    // Crowded (a rail's short segment, a bundle of lines): side by side from the first place, then below it.
    const [fx, fy] = tries[0] ?? [0, 0]
    for (let s = 1; s <= 8; s++) tries.push([fx + s * (w + 4), fy], [fx, fy + s * (h + 2)])
    const boxes = Array.map(tries, ([x, y]): Box => [x - w / 2, y - h / 2, w, h])
    return [{ e, name: "label", back: "back", words: set(e.text, e.font), boxes, down: 2 }]
  })
  const labels = [...ends, ...middles]
  Array.forEach(S.dodge(Array.map(labels, (l) => l.boxes), ANYWHERE, { marks: c.blocked }), ([box], i) => {
    const { back, down, e, name, words } = labels[i] ?? {}
    if (e === undefined || words === undefined) return
    const of = { part: e.part, id: e.key }
    c.words.rect(of, back ?? "", box, { fill: "canvas" }, { role: "label", radius: 3 })
    c.words.text(of, name ?? "", words, [box[0] + box[2] / 2, box[1] + (down ?? 0)], { anchor: "middle" })
  })
}

/** What a drawing's margins give when it passes its room by rounding: its parts' sizes are whole pixels. */
const ROUNDING = 2

/** The frame: the title above, the notes below, points and problems; a mark past the margin shifts everything. */
export const frame = (p: Prep, at: Placed, c: Canvas): Scene.Scene => {
  const { room, spec, wrap, measure, margin, titleFont, title, top } = p
  const placed = at.placed
  const all = [...c.marks, ...c.over]
  // Painted from the margin: only a mark the engine's box does not hold (a loop, a head, a label) moves the rest.
  const bounds = all.length === 0 ? { x: margin, y: top, width: 0, height: 0 } : Scene.bounds(all)
  const dx = Math.max(0, margin - bounds.x)
  const dy = Math.max(0, top - bounds.y)
  let width = Math.max(placed.width + margin, bounds.x + bounds.width) + dx + margin
  let bottom = Math.max(placed.height + top, bounds.y + bounds.height) + dy
  const shift = (ms: ReadonlyArray<Scene.Mark>, x: number, y: number) => {
    const by = { x, y }
    return x === 0 && y === 0 ? [...ms] : Array.map(ms, (m) => Scene.move(m, by))
  }
  const out: Array<Scene.Mark> = []
  const pen = S.painter(p.m, out)
  if (title !== undefined) {
    width = Math.max(width, title.width + 2 * margin)
    pen.text(undefined, "title", set(title, titleFont), [margin, margin], { role: "title" })
  }
  out.push(...shift(all, dx, dy))
  Array.forEach(p.numbered, (e, n) => {
    const font = p.edgeFont(e)
    const box = measure(`${n + 1}  ${e.label ?? ""}`, font, Math.max(wrap, (room ?? 800) - 2 * margin))
    pen.text({ part: e.part ?? e.key, id: e.key }, "note", set(box, font), [margin, bottom + 8], { role: "note" })
    bottom += box.height + 8
    width = Math.max(width, box.width + 2 * margin)
  })
  // A drawing past its room by no more than ROUNDING (its parts' sizes rounded up to whole pixels) takes the excess
  // from its margins: rounding never passes the room, so it never scales a drawing. Past that, the ladder tightens.
  const give = room !== undefined && width > room && width - room <= ROUNDING ? (width - room) / 2 : 0
  const marks = shift(out, -give, 0)
  width -= 2 * give
  // `origin`: where the engine's 0, 0 is drawn, the frame a `Pin` rule reads (a drag's pin is written in it).
  const points: Record<string, Scene.Point> = {
    center: { x: width / 2, y: (bottom + margin) / 2 },
    origin: { x: margin + dx - give, y: top + dy }
  }
  Array.forEach(p.nodes, (n, i) => {
    points[n.key] = { x: v(at.x, i) + dx - give, y: v(at.y, i) + dy }
  })
  // A rule at its index among the author's (the type's own, `arrange`'s, and a form's have none).
  const ruleAt = (r: Layout.Rule | undefined) => {
    const i = r === undefined ? undefined : p.ruleAt.get(r)
    return i === undefined || i < 0 ? "/layout/rules" : `/layout/rules/${i}`
  }
  const form = (r: Layout.Rule | undefined) => r !== undefined && p.ruleAt.get(r) === -1
  const warn = (at: string, message: string): Problem.Problem =>
    /\/\d+$/.test(at) ? Problem.removable("unmet", at, message) : Problem.make("unmet", at, message)
  const unmet = Array.flatMap(placed.unmet, (
    r
  ) => (form(r) ? [] : [warn(ruleAt(r), `the engine could not meet a ${r._tag} rule`)]))
  // The composer's, at the graph's rules: moved to the author's.
  // pattern-exception: PAT-04 — a composed rule's index as the author's (no Effect form: String.replace takes no replacer function)
  const authored = (at: string) =>
    // oxlint-disable-next-line effecttsgo/prefer-effect-string
    at.replace(/^\/layout\/rules\/(\d+)/, (_, i) => ruleAt(p.graph.rules[globalThis.Number(i)]))
  const graphRule = (at: string) => p.graph.rules[globalThis.Number(/^\/layout\/rules\/(\d+)/.exec(at)?.[1] ?? NaN)]
  const composed = Array.map(
    Array.filter(placed.problems ?? [], (q) => !form(graphRule(q.at))),
    (q): Problem.Problem => {
      const { fix: raw, ...rest } = q
      const fix = raw === undefined ? undefined : Array.flatMap(raw, (op) => {
        const path = authored(op.path)
        return op.op === "remove" && path === "/layout/rules" ? [] : [{ ...op, path }]
      })
      return {
        ...rest,
        at: authored(q.at),
        ...(q.related && { related: Array.map(q.related, authored) }),
        ...(fix && fix.length > 0 ? { fix } : {})
      }
    }
  )
  // A nudge moves nodes and line labels: a group it names stays where it is, said.
  const still = Array.flatMap(
    p.nudges,
    ({ i, keys }) =>
      Array.some(keys, (k) => Array.some(p.groups, (g) => g.key === k))
        ? [warn(`/layout/rules/${i}`, "a nudge moves no group")]
        : []
  )
  const layout = Array.dedupeWith(
    [...p.picked.problems, ...composed, ...unmet, ...still],
    (q, o) => q.code === o.code && q.at === o.at
  )
  const base = Scene.empty(width, bottom + margin)
  return {
    ...base,
    type: spec.type,
    title: spec.title ?? "",
    description: spec.description,
    marks,
    ...(c.groups.length === 0 ? {} : { groups: c.groups }),
    engine: p.picked.engine.name,
    layout,
    points,
    // The preparation's problems, then this draw's own, each said once: a draw run again says no more.
    fit: { ...base.fit, problems: Array.dedupeWith([...p.problems, ...c.problems], sameProblem) }
  }
}
