/**
 * Wardley map: evolution runs right across the stages (the usual four, or the model's, at its boundaries when every
 * stage has one), visibility up. A component is a dot, an anchor its words in bold, a pipeline's component a square on
 * the top edge of the box round its parts; a ring says how a component is sourced (a triangle for the market), a bar
 * beside it that it resists change. Links run between their dots, with arrowheads for their flow; a component heading
 * somewhere has a dashed arrow in the accent to a ring where it goes. A label sits up and right of its dot, or in the
 * next corner or side where it covers no line, mark or words, or where `labelOffset` puts it; a link's beside its
 * middle, on either side, or a third of the way along. Notes, numbered annotations (listed under the map, or where
 * `annotationsAt` says) and the arrows of forces sit at their places. Where the room is narrower than the map, the
 * plot gives up the width and its words wrap.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { HEIGHT, type Wardley, WIDTH } from "./model.ts"

type Node = Wardley["nodes"][number]
interface Label {
  readonly of: string
  readonly words: S.Words
  readonly spots: ReadonlyArray<D.Box>
  /** Its own mark, which it may lie over. */
  readonly own?: D.Box
  /** Why it has one spot only, for what is said when it covers something there; `false` when that is not said. */
  readonly put?: string | false
  readonly name?: string
  readonly role?: Scene.Role
}

/** How links are keyed, as the catalog keys them: an id, else `from->to`. */
export const LINKS: Part.Keying = { key: "links", ends: ["from", "to"] }
const collections = [{ key: "nodes" }, LINKS, { key: "notes" }, { key: "annotations" }, { key: "forces" }]
const R = 6
const PRESS = 24
const PAD = 15
const STAGES = ["Genesis", "Custom Built", "Product", "Commodity"]
const RING = { build: "subtle", buy: "accentTint", outsource: "muted", market: "canvas" } as const
const DASH = [5, 4]
const DECORATION = { role: "decoration" } as const
const nameOf = (n: Node) => n.label ?? n.id

/** Alt text: the title, the count, the anchors, then each component with where it sits. */
export const describe = (model: Wardley): string => {
  const [rest, anchors] = Array.map(
    [false, true],
    (is) => Array.filter(model.nodes, (n) => (n.kind === "anchor") === is)
  )
  const to = (n: Node) => (n.evolve === undefined ? "" : `, heading to ${Math.round(n.evolve)}`)
  const at = (n: Node) =>
    `${nameOf(n)} (visibility ${Math.round(n.visibility)}, evolution ${Math.round(n.evolution)}${to(n)})`
  return D.says({
    title: model.title,
    kind: "Wardley map",
    counts: [[rest?.length ?? 0, "component", "components"], [model.links.length, "link", "links"]],
    detail: anchors?.length ? `, anchored by ${D.listed(Array.map(anchors, nameOf))}` : "",
    lines: Array.map(rest ?? [], (n) => `- ${at(n)}`)
  })
}

/** A label's spots beside a line: at its middle on its upper side, then its lower, then a third of the way along. */
const beside = ([x0, y0, x1, y1]: D.Seg, l: S.Words): Array<D.Box> => {
  const dx = x1 - x0
  const dy = y1 - y0
  const d = (dx < 0 ? -1 : 1) * Math.hypot(dx, dy)
  const px = dy / d
  const py = -dx / d
  const away = 5 + (Math.abs(px) * l.width + Math.abs(py) * l.height) / 2
  return Array.map(
    [[1 / 2, 1], [1 / 2, -1], [1 / 3, 1], [2 / 3, 1], [1 / 3, -1], [2 / 3, -1]],
    (
      [f = 0, o = 0]
    ) => [x0 + dx * f + px * o * away - l.width / 2, y0 + dy * f + py * o * away - l.height / 2, l.width, l.height]
  )
}

/** The stages across the bottom, a dashed line where each but the first starts, the grid and the axes; the y below. */
const axes = (s: S.Sheet, model: Wardley, w: number, h: number): number => {
  const { stages: own = [], showGrid } = model
  const stages: NonNullable<Wardley["stages"]> = own.length > 0 ? own : Array.map(STAGES, (name) => ({ name }))
  const even = Array.some(stages, (stage) => stage.boundary === undefined)
  const rule = (name: string, line: ReadonlyArray<number>, dash: ReadonlyArray<number>) =>
    s.under.path(undefined, name, D.poly(line), { stroke: "grid", dash }, { role: "grid" })
  const axis = (name: string, words: S.Words, at: S.At, anchor: "start" | "middle") =>
    s.text(undefined, name, words, at, { role: "axis", anchor })
  let from = 0
  let foot = h
  Array.forEach(stages, ({ boundary = 0, name }, i) => {
    const to = even ? (i + 1) / stages.length : Number.clamp(boundary, { minimum: from, maximum: 1 })
    if (i > 0) rule(`stage-${i}`, [from * w, 0, from * w, h], [4, 4])
    const words = s.words(name, "caption", { keep: "words", width: Math.max(48, (to - from) * w - 12), fill: "text2" })
    axis(`stage-${i}#label`, words, [((from + to) / 2) * w, h + 8], "middle")
    foot = Math.max(foot, h + 8 + words.height)
    from = to
  })
  for (const i of showGrid === true ? [1, 2, 3] : []) {
    rule(`grid-x${i}`, [(w * i) / 4, 0, (w * i) / 4, h], [1, 3])
    rule(`grid-y${i}`, [0, (h * i) / 4, w, (h * i) / 4], [1, 3])
  }
  const evolution = s.words("Evolution", "caption", { weight: 600 })
  const visibility = s.words("Visibility", "caption", { weight: 600 })
  s.path(undefined, "axis", D.poly([0, 0, 0, h, w, h]), { stroke: "edge", strokeWidth: 1.5 }, { role: "axis" })
  axis("axis#evolution", evolution, [w / 2, foot + 6], "middle")
  axis("axis#visibility", visibility, [0, -visibility.height - 6], "start")
  return foot + 6 + evolution.height + 12
}

type Place = Pick<Node, "evolution" | "visibility">
/** The plot on its sheet, where places are on it, and what is gathered for its labels. */
const plotOf = (s: S.Sheet, model: Wardley, less: number) => {
  const { height, width } = model.size ?? { width: WIDTH, height: HEIGHT }
  const w = D.clamp(s.room - less, 160, width - 96)
  const h = (height - 96) * Math.max(0.75, w / (width - 96))
  const tight = w < width - 96
  const wrap = tight ? Number.clamp(w / 2, { minimum: 64, maximum: 120 }) : undefined
  const edge = { stroke: "edge", strokeWidth: s.m.stroke.border }
  const at = ({ evolution, visibility }: Place): S.At => [(evolution / 100) * w, h - (visibility / 100) * h]
  const place = (part: string, p: Place) => s.put(part, at(p))
  // What labels keep clear of, and the labels: those with one place first, for the rest to keep clear of.
  const marks: Array<D.Box> = [[0, -PRESS, 60, PRESS]]
  const lines: Array<D.Seg> = [[0, 0, 0, h], [0, h, w, h]]
  const fixed: Array<Label> = []
  const free: Array<Label> = []
  return { s, model, w, h, tight, wrap, edge, at, place, marks, lines, fixed, free }
}
type Plot = ReturnType<typeof plotOf>

const square = ([x, y]: S.At, r: number): D.Box => [x - r, y - r, 2 * r, 2 * r]
const bold = (s: S.Sheet, text: string, width?: number) =>
  s.words(text, "caption", { keep: "words", weight: 600, width })

/** The box round a pipeline's parts, and the place of its component: on the middle of the box's top edge. */
const drawPipeline = ({ edge, lines, s }: Plot, part: string, spots: ReadonlyArray<S.At>) => {
  const y = spots[0]?.[1] ?? 0
  const left = Number.ReducerMin.combineAll(Array.map(spots, ([x]) => x))
  const right = Number.ReducerMax.combineAll(Array.map(spots, ([x]) => x))
  const x0 = left - PAD
  const y0 = y - 2 * R
  const x1 = right + PAD
  const y1 = y + 2 * R
  const paint = { fill: "subtle", stroke: "border" }
  s.rect(part, "pipeline", [x0, y0, x1 - x0, y1 - y0], paint, { role: "group", radius: 6 })
  lines.push([x0, y0, x1, y0], [x1, y0, x1, y1], [x0, y1, x1, y1], [x0, y0, x0, y1], [left, y, right, y])
  if (spots.length > 1) s.path(part, "through", D.poly([left, y, right, y]), { ...edge, dash: DASH }, DECORATION)
  return s.put(part, [(left + right) / 2, y0 - 2])
}

/** A node's place, its words and half its mark's size; a pipeline's box is drawn on the way. */
const placed = (plot: Plot, part: string, n: Node) => {
  const { model, place, s, wrap } = plot
  const held = Array.filter(model.nodes, (q) => q.pipeline === n.id && q.id !== n.id)
  const pipe = held.length > 0
  const anchor = n.kind === "anchor"
  const words = anchor
    ? s.words(nameOf(n), "label", { keep: "words", weight: 600, width: wrap })
    : s.words(nameOf(n), "body", { keep: "words", width: wrap })
  const r = pipe ? 5 : n.sourcing === undefined ? R : 2 * R
  const at = pipe ? drawPipeline(plot, part, Array.map(held, (q) => place(`nodes/${q.id}`, q))) : place(part, n)
  return { n, part, words, pipe, at, rx: anchor ? words.width / 2 + 5 : r, ry: anchor ? words.height / 2 + 2 : r }
}
type Placed = ReturnType<typeof placed>
type Nodes = ReadonlyMap<string, Placed>

/** A link between its ends' marks, with arrowheads for its flow. */
const drawLink = ({ edge, free, lines, s }: Plot, nodes: Nodes, part: string, l: Wardley["links"][number]) => {
  const a = nodes.get(l.from)
  const b = nodes.get(l.to)
  if (a === undefined || b === undefined) return
  const dx = b.at[0] - a.at[0]
  const dy = b.at[1] - a.at[1]
  // How much of the line each end's mark covers.
  const from = 1 / Math.hypot(dx / a.rx, dy / a.ry)
  const to = 1 / Math.hypot(dx / b.rx, dy / b.ry)
  if (a.n.pipeline === l.to || !(from + to < 1)) {
    const why = a.n.pipeline === l.to ? "it is its pipeline's box" : "its ends touch"
    return s.say("omitted", `/${part}`, `${part} is not drawn: ${why}`)
  }
  const start: S.At = [a.at[0] + dx * from, a.at[1] + dy * from]
  const end: S.At = [b.at[0] - dx * to, b.at[1] - dy * to]
  const run = [...start, ...end] as const
  const paint = l.dashed === true ? { ...edge, dash: DASH } : edge
  if (l.flow === undefined) s.path(part, "", D.poly(run), paint)
  else {
    const ends = l.flow === "backward" ? [end, start] : [start, end]
    s.arrow(part, "", ends, { paint, both: l.flow === "bidirectional" })
  }
  lines.push(run)
  const words = s.words(l.label, "caption", { keep: "words", width: 200, fill: "text2" })
  free.push({ of: part, words, spots: beside(run, words) })
}

/** The words are the anchor, padded to the least size one can press. */
const drawAnchor = ({ fixed, s }: Plot, { at: [x, y], n: { labelOffset: off }, part, rx, words }: Placed) => {
  const cx = x + (off?.x ?? 0)
  const cy = y + (off?.y ?? -3)
  const bw = Math.max(PRESS, 2 * rx)
  const bh = Math.max(PRESS, words.height)
  s.rect(part, "", [cx - bw / 2, cy - bh / 2, bw, bh], { fill: "none" })
  const spot: D.Box = [cx - words.width / 2, cy - words.height / 2, words.width, words.height]
  fixed.push({ of: part, words, spots: [spot], put: false })
}

/** The dashed arrow from a component to a ring where it goes; the ring alone where the two are near. */
const drawHeading = ({ at, edge, lines, marks, s }: Plot, { at: [x, y], part, rx }: Placed, to: Place) => {
  const [dx, dy] = s.nudge(part)
  const [x1, y1] = at(to)
  const tx = x1 + dx
  const ty = y1 + dy
  const far = Math.hypot(tx - x, ty - y) || 1
  const along = (d: number): S.At => [x + ((tx - x) * d) / far, y + ((ty - y) * d) / far]
  const accent = { stroke: "accent", strokeWidth: edge.strokeWidth }
  if (far > rx + 2 * R + 5) {
    const run = [along(rx), along(far - R - 2)] as const
    s.arrow(part, "evolve", run, { ...DECORATION, paint: { ...accent, dash: DASH } })
    lines.push([...run[0], ...run[1]])
  }
  s.circle(part, "heading", [tx, ty, R], { fill: "canvas", ...accent }, DECORATION)
  marks.push(square([tx, ty], R))
}

/** A component's dot, how it is sourced, the bar of one that resists change, and the area to press. */
const drawDot = ({ edge, marks, s }: Plot, { at: [x, y], n: { inertia, sourcing }, part, pipe, rx }: Placed) => {
  const white = { fill: "canvas", ...edge }
  const own = square([x, y], rx)
  if (sourcing !== undefined) s.circle(part, "sourcing", [x, y, 2 * R], { fill: RING[sourcing], ...edge }, DECORATION)
  if (sourcing === "market") {
    const t = 1.2 * R
    const tri = [x, y - t, x - t * Math.cos(Math.PI / 6), y + t / 2, x + t * Math.cos(Math.PI / 6), y + t / 2]
    s.path(part, "market", D.poly([...tri, x, y - t]), edge, { ...DECORATION, closed: true })
    Array.forEach(
      Array.chunksOf(tri, 2),
      ([cx, cy = 0], i) => s.circle(part, `market-${i}`, [cx, cy, 0.7 * R], white, DECORATION)
    )
  } else if (pipe) s.rect(part, "dot", own, white)
  else s.circle(part, "dot", [x, y, R], white)
  if (inertia === true) {
    const bar: D.Box = [x + rx + 10, y - R, 4, 2 * R]
    s.rect(part, "inertia", bar, { fill: "strong" }, DECORATION)
    marks.push(bar)
  }
  marks.push(own)
  s.rect(part, "", square([x, y], PRESS / 2), { fill: "none" }, { radius: PRESS / 2 })
}

/** A component's label: where its author put it, under its pipeline's box, or free to find a spot round its dot. */
const labelNode = ({ fixed, free }: Plot, nodes: Nodes, { at: [x, y], n, part, rx, words }: Placed) => {
  const own = square([x, y], rx)
  const off = n.labelOffset
  const inside = nodes.get(n.pipeline ?? "")?.pipe === true && n.pipeline !== n.id
  const one = (left: number, top: number, put: string) =>
    fixed.push({ of: part, words, spots: [[left, top, words.width, words.height]], own, put })
  if (off !== undefined) one(x + off.x, y + off.y - words.box.ascent, "where its author put it")
  else if (inside) one(x - words.width / 2, y + 2 * R + 4, "under its pipeline's box")
  else free.push({ of: part, words, spots: S.round(own, words, 3.5, S.CORNERS_FIRST), own })
}

const drawNotes = ({ fixed, model, place, s, w }: Plot, nodes: Nodes) => {
  for (const [part, n] of s.keyed("notes", model.notes)) {
    const words = bold(s, n.text, Math.min(360, w * 0.6))
    const [x, y] = place(part, n)
    const box: D.Box = [x, y - words.box.ascent, words.width, words.height]
    fixed.push({ of: part, name: "", role: "note", words, spots: [box], put: false })
    // Its halo hides what it is put over; a component there is said, not lost in silence.
    for (const { at, part: under } of nodes.values()) {
      if (D.meets(box, square(at, R))) {
        s.say("overlap", `/${part}`, `${part} lies over ${under}, where its author put it`)
      }
    }
  }
}

const drawLabels = ({ fixed, free, h, lines, marks, s, tight, w }: Plot) => {
  const within: D.Box = [2, -PRESS, tight ? w - 2 : w + 160, h + PRESS - 2]
  const labels = [...fixed, ...Array.filter(free, (l) => l.words.height > 0)]
  // A label's halo is what covers: 3 px more at its sides, 1 px over and under.
  const wide = Array.map(labels, (l) => Array.map(l.spots, ([x, y, bw, bh]): D.Box => [x - 3, y - 1, bw + 6, bh + 2]))
  Array.forEach(Array.zip(labels, S.dodge(wide, within, { marks, lines })), ([l, [spot, over]]) => {
    const { name = "label", of, own, put, role = "label", words } = l
    s.over.text(of, name, words, [spot[0] + 3, spot[1] + 1], { role, halo: true })
    if (put === false || over === (own !== undefined && D.meets(own, spot) ? 1 : 0)) return
    const where = put === undefined
      ? "has no spot clear of the lines, the marks, the other words and the axes"
      : `lies over a line, a mark, other words or an axis, ${put}`
    s.say("overlap", `/${of}`, `${of}'s label ${where}`)
  })
}

/** The annotations' numbers, and the list of their words at `annotationsAt`, else at `foot`, under the map. */
const drawAnnotations = ({ at, edge, h, model, place, s, tight, w }: Plot, foot: number) => {
  const { annotations, annotationsAt } = model
  for (const [part, a] of s.keyed("annotations", annotations)) {
    const number = bold(s, `${a.number}`)
    const [x, y] = place(part, a)
    const r = Math.max(PRESS / 2, number.width / 2 + 4)
    s.over.circle(part, "", [x, y, r], { fill: "canvas", ...edge }, { role: "note" })
    s.over.text(part, "number", number, [x, y - number.height / 2], { anchor: "middle" })
  }
  const told = Array.filter(annotations ?? [], (a) => !!a.text)
  if (told.length === 0) return
  const width = tight ? Math.max(80, w - 20) : 320
  const list = s.card(
    Array.map(
      Array.sortWith(told, (a) => a.number, Number.Order),
      (a, i) => [`${i}`, s.words(`${a.number}. ${a.text}`, "caption", { keep: "words", width })]
    ),
    [10, 7]
  )
  const asked = annotationsAt && at(annotationsAt)
  const [x, y] = asked ? [D.clamp(asked[0], 0, w - list.width), D.clamp(asked[1], 0, h - list.height)] : [0, foot]
  list.draw({ id: "annotations" }, [x, y, list.width, list.height], { fill: "canvas", stroke: "border" }, {
    role: "legend",
    radius: 6,
    made: { of: "surface" }
  })
}

const drawForces = ({ model, place, s }: Plot) => {
  for (const [part, f] of s.keyed("forces", model.forces)) {
    const [x, y] = place(part, f)
    const [tip, tail, neck] = f.slows === true ? [x, x + 60, x + 20] : [x + 60, x, x + 40]
    const half = [tail, y - 7.5, neck, y - 7.5, neck, y - 15, tip, y, neck, y + 15, neck, y + 7.5, tail, y + 7.5]
    const paint = f.slows === true ? { fill: "subtle", stroke: "border" } : { fill: "accentTint", stroke: "accentLine" }
    s.over.path(part, "", D.poly([...half, tail, y - 7.5]), paint, { role: "node", closed: true })
    s.over.text(part, "label", bold(s, f.name, 160), [x + 30, y + 19], { anchor: "middle", halo: true })
  }
}

/** The map with its plot `less` narrower than the room, for what reaches past the plot's ends. */
const map = (model: Wardley, attempt: Diagram.DrawAttempt, less: number): Effect.Effect<Scene.Scene> => {
  const s = S.sheet("wardley", model, attempt, { collections, compact: true })
  const plot = plotOf(s, model, less)
  const foot = axes(s, model, plot.w, plot.h)
  const nodes: Nodes = new Map(Array.map(s.keyed("nodes", model.nodes), ([part, n]) => [n.id, placed(plot, part, n)]))
  Array.forEach(s.keyed("links", model.links), ([part, l]) => drawLink(plot, nodes, part, l))
  Array.forEach(Array.fromIterable(nodes.values()), (q) => {
    if (q.n.kind === "anchor") return drawAnchor(plot, q)
    if (q.n.evolve !== undefined) drawHeading(plot, q, { ...q.n, evolution: q.n.evolve })
    drawDot(plot, q)
    labelNode(plot, nodes, q)
  })
  drawNotes(plot, nodes)
  drawLabels(plot)
  drawAnnotations(plot, foot)
  drawForces(plot)
  return s.past() > 0 && plot.w > 160 ? map(model, attempt, less + Math.ceil(s.past())) : s.done()
}

export const drawing: Diagram.Drawing<Wardley> = (model, attempt) => map(model, attempt, 0)

export const drawable: Diagram.Drawable<Wardley> = {
  name: "wardley",
  describe,
  drawing,
  forms: [{ name: "map", settings: () => ({}), tight: false }],
  engines: [],
  collections
}
