/**
 * The graph kit's painting, in the look's tokens: groups outermost first with their captions, lines and their ends,
 * nodes with their outlines, details, labels and compartments, line labels clear of nodes and of each other, and the
 * frame (the title, numbered notes, points and problems).
 */
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { type Box } from "./dodge.ts"
import * as D from "./draw.ts"
import type { Placed } from "./graphArrange.ts"
import { along, icon, own, parse, shorten, tangent, v } from "./graphGeometry.ts"
import type { Canvas } from "./graphNode.ts"
import type { Prepared } from "./graphPrepare.ts"
import type { GroupSpec } from "./graphSpec.ts"
const strokeOf = (m: Look.Metrics, s: Look.Style, fallback: number): number => D.strokeWidth(m, s.strokeWidth, fallback)

/** Two problems that say the same thing at the same place. */
const sameProblem = (q: Problem.Problem, o: Problem.Problem): boolean =>
  q.code === o.code && q.at === o.at && q.message === o.message

/** Groups outermost first, with captions; then lines and their ends. */
export const paintGroupsAndLines = (p: Prepared, at: Placed, c: Canvas) => {
  const { edges, groups, look, m, spec } = p
  const depth = (g: GroupSpec): number =>
    g.parent === undefined
      ? 0
      : 1 + Option.match(Array.findFirst(spec.groups, (q) => q.key === g.parent), { onNone: () => 0, onSome: depth })
  // The lines' points, x then y, to find those under a caption's strip (not clipped till after).
  const runs = groups.length === 0 ? [] : Array.map(at.routes, (r) => Geometry.flatten(r))
  const boxes = Array.map(runs, (points) => Geometry.boxOfFlat(points))
  const framed = Array.map(groups, (g, i) => ({ ...g, b: at.groupBox(i), deep: depth(g) }))
  for (const { b, deep, ...g } of Array.sortWith(framed, (g) => g.deep, Number.Order)) {
    if (g.s.hidden === true) continue
    if (!(b[2] > 0)) {
      c.say("omitted", g.key, `the group ${g.id} holds nothing; it is not drawn`)
      continue
    }
    const tint = g.s.fill ?? (deep % 2 === 0 ? "subtle" : "muted")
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
    c.words.text(g.key, "label", g.text, [cap[0], cap[1]])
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

const ANYWHERE: Box = [-1e6, -1e6, 2e6, 2e6]

/** Edge labels: the engine's place first, then along the line and beside it, clear of nodes and each other. */
export const placeLabels = (p: Prepared, at: Placed, c: Canvas) => {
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
      return [{ e, name, back: `${name}-back`, words: t, boxes, down: 1 }]
    })
  })
  const middles = Array.flatMap(p.edges, (e, k) => {
    const r = at.routes[k] ?? []
    if (e.text === undefined || e.s.hidden === true || r.length < 4) return []
    const w = e.text.width + 8
    const h = e.text.height + 4
    const boxes: Array<Box> = []
    const spot = (x: number, y: number) => boxes.push([x - w / 2, y - h / 2, w, h])
    const own = at.labels[k * 2] ?? NaN
    if (!globalThis.Number.isNaN(own)) spot(own, v(at.labels, k * 2 + 1))
    const loop = e.from === e.to
    for (const t of loop ? [0.5] : [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const [px, py] = along(r, t)
      // A loop's normal points out of it, from the middle of its ends through its own middle: the label beside it.
      const [ox, oy] = tangent([(v(r, 0) + v(r, r.length - 2)) / 2, (v(r, 1) + v(r, r.length - 1)) / 2, px, py], true)
      const [tx, ty] = loop ? [oy, -ox] : tangent(r, true)
      const side = Math.abs(tx) > Math.abs(ty) ? h / 2 + 4 : w / 2 + 6
      spot(px, py)
      spot(px - ty * side, py + tx * side)
      spot(px + ty * side, py - tx * side)
    }
    // Crowded (a rail's short segment, a bundle of lines): side by side from the first place, then below it.
    const [fx, fy] = boxes[0] ?? [0, 0]
    for (let s = 1; s <= 8; s++) boxes.push([fx + s * (w + 4), fy, w, h], [fx, fy + s * (h + 2), w, h])
    return [{ e, name: "label", back: "back", words: e.text, boxes, down: 2 }]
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
export const frame = (p: Prepared, at: Placed, c: Canvas): Scene.Scene => {
  const { arranged, authored, graph: { rules }, margin, room, spec, title, top, wrap } = p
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
    pen.text(undefined, "title", title, [margin, margin], { role: "title" })
  }
  out.push(...shift(all, dx, dy))
  const noted = p.settings.edgeLabels === "notes" ? p.edges : []
  for (const e of noted) {
    if (e.text === undefined) continue
    const { box: { lines: [number = ""] }, font } = e.text
    const note = p.words(`${number}  ${e.label ?? ""}`, font, Math.max(wrap, (room ?? 800) - 2 * margin))
    pen.text({ part: e.part, id: e.key }, "note", note, [margin, bottom + 8], { role: "note" })
    bottom += note.height + 8
    width = Math.max(width, note.width + 2 * margin)
  }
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
  /** Where a rule of the graph's is the author's: a problem of the type's own is every rule's, one of the form's not said. */
  const authorsAt = (i: number) => {
    const k = i - arranged
    return k < 0 || i >= rules.length ? "/layout/rules" : k < authored ? Layout.ruleAt(k) : undefined
  }
  const warn = (at: string, message: string): Problem.Problem =>
    at === "/layout/rules" ? Problem.make("unmet", at, message) : Problem.removable("unmet", at, message)
  const unmet = Array.flatMap(placed.unmet, (r) => {
    const at = authorsAt(rules.indexOf(r))
    return at === undefined ? [] : [warn(at, `the engine could not meet a ${r._tag} rule`)]
  })
  /** A composer's pointer into the graph's rules, moved to the author's. */
  const moved = (at: string) => {
    const [rule, i] = /^\/layout\/rules\/(\d+)/.exec(at) ?? []
    if (rule === undefined) return at
    const to = authorsAt(globalThis.Number(i))
    return to === undefined ? undefined : `${to}${String.slice(at, rule.length)}`
  }
  const composed = Array.flatMap(placed.problems ?? [], ({ fix, related, ...q }): Array<Problem.Problem> => {
    const at = moved(q.at)
    if (at === undefined) return []
    const ops = Array.flatMap(fix ?? [], (op) => {
      const path = moved(op.path) ?? "/layout/rules"
      return op.op === "remove" && path === "/layout/rules" ? [] : [{ ...op, path }]
    })
    return [{
      ...q,
      at,
      ...(related && { related: Array.map(related, (r) => moved(r) ?? "/layout/rules") }),
      ...(ops.length > 0 ? { fix: ops } : {})
    }]
  })
  // A nudge moves nodes and line labels: a group it names stays where it is, said.
  const still = Array.flatMap(
    p.nudges,
    ({ i, keys }) =>
      Array.some(keys, (k) => Array.some(p.groups, (g) => g.key === k))
        ? [warn(Layout.ruleAt(i), "a nudge moves no group")]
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
