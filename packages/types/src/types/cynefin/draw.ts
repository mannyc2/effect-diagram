/**
 * Cynefin, part 2 of 4: the drawing, Schema-free. Complex, complicated, chaotic and clear are the quarters of the
 * picture, tinted and split by wavy boundaries (seeded, so a model draws the same each time) and the cliff, a steep S
 * between clear and chaotic; confusion is the oval at the middle. A domain writes its name, its way of deciding and
 * its kind of practice (unless `showDescriptions` is false), then its items as boxes; confusion shows three items and
 * counts the rest (`omitted`) on a "+N more", each counted one drawn there as a box of no paint: its place, so an item
 * moved into a full confusion has one, the keys reach it and a pointer lands it there (M2). A move is an arrow bowing
 * away from the middle, its words on a pill. One form, `quarters`: in a room a quarter is at most half of it, and grows
 * taller, not wider, to keep its words off the oval.
 * Rules: `Nudge` moves an item, or a domain's or a move's words; the regions and the moves' lines, the framework's
 * geometry, stay, and every other rule is `unhonored`. The look's rules paint a region, an item, a move's line and
 * words.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/render.ts, boundaries.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Cynefin } from "./model.ts"

type Name = Cynefin["domains"][number]["name"]

/** A domain's name by its id: confusion, the middle, when no domain has the id. */
const nameOf = (model: Cynefin, id: string): Name =>
  Option.match(Array.findFirst(model.domains, (d) => d.id === id), {
    onNone: (): Name => "confusion",
    onSome: (d) => d.name
  })
type Pt = readonly [number, number]

const META: Readonly<Record<Name, readonly [string, ...Array<string>]>> = {
  complex: ["Complex", "Probe → Sense → Respond", "Emergent practices"],
  complicated: ["Complicated", "Sense → Analyse → Respond", "Good practices"],
  clear: ["Clear", "Sense → Categorise → Respond", "Best practices"],
  chaotic: ["Chaotic", "Act → Sense → Respond", "Novel practices"],
  confusion: ["Confusion", "Disorder"]
}
const NAMES: ReadonlyArray<Name> = ["complex", "complicated", "chaotic", "clear", "confusion"]
const QUARTERS = [["complex", 0, 0], ["complicated", 1, 0], ["chaotic", 0, 1], ["clear", 1, 1]] as const
const TONE: Readonly<Record<Name, number>> = { complex: 0, complicated: 1, clear: 2, chaotic: 3, confusion: 4 }
const CLIFF = [[0, 0], [1, 0.2], [-1.5, 0.55], [0.5, 0.75], [-1, 0.85], [0.3, 0.95], [0, 1]] as const
const MOST = 3
const PADX = 10
const PADY = 4
const GAP = 6
const MARGIN = 20
const CLEAR = 10
const ARROW = 8
const AMP = 8

/** Alt text: each domain named with its items, then the moves. */
export const describe = (model: Cynefin): string => {
  const said = (id: string) => META[nameOf(model, id)][0]
  const items = (id: string) => Array.join(Array.flatMap(model.items, (i) => (i.domain === id ? [i.text] : [])), "; ")
  return D.says({
    title: model.title,
    kind: "Cynefin framework",
    counts: [
      [model.domains.length, "domain", "domains"],
      [model.items.length, "item", "items"],
      [model.moves.length, "move", "moves"]
    ],
    lines: [
      ...Array.map(model.domains, (d) => `- ${META[d.name][0]}: ${items(d.id) || "nothing listed"}`),
      ...Array.map(model.moves, (v) => `- ${said(v.from)} moves to ${said(v.to)}${v.label ? `: ${v.label}` : ""}`)
    ]
  })
}

const rnd = (seed: number): number => {
  let t = (seed + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A wavy line from `a` to `b` along one axis, about `c` across it, in four cubic pieces; point `pin` stays on `c`. */
const wave = (seed: number, [a, b, c, pin]: D.Box, vertical: boolean, [ps, cs, sh]: D.Box): Array<number> => {
  const step = (b - a) / 4
  const across = Array.map([0, 1, 2, 3, 4], (i) => (i === pin ? c : c + rnd(seed + i * ps) * AMP * 2 - AMP))
  const at = (u: number, v: number) => (vertical ? [v, u] : [u, v])
  const out = at(a, across[0] ?? c)
  for (let i = 0; i < 4; i++) {
    const u = a + (i + 1) * step
    const v0 = across[i] ?? c
    const v1 = across[i + 1] ?? c
    const off = AMP * 1.5 * (i % 2 === 0 ? 1 : -1) * rnd(seed + i * cs + sh)
    out.push(...at(u - step / 2, v0 + off), ...at(u - step / 2, v1 - off), ...at(u, v1))
  }
  return out
}

/** The cliff: a steep S from `top` down to `bottom` at `cx`, `a` its swing. */
const cliff = (cx: number, top: number, bottom: number, a: number): Array<number> =>
  Array.flatMap(CLIFF, ([d, k]) => [cx + d * a, top + (bottom - top) * k])

/** A curve run backwards: its points in the other order. */
const back = (c: ReadonlyArray<number>): Array<number> =>
  Array.flatMap(c, (_, i) => (i % 2 === 0 ? [c[c.length - 2 - i] ?? 0, c[c.length - 1 - i] ?? 0] : []))

/** Pieces joined into one outline, a straight line from each one's end to the next one's start. */
const shape = (closed: boolean, ...pieces: ReadonlyArray<ReadonlyArray<number>>): Scene.Outline => {
  const out: Array<number> = []
  for (const p of pieces) {
    if (out.length > 0) D.lines(out, p[0] ?? 0, p[1] ?? 0)
    out.push(...p.slice(out.length > 0 ? 2 : 0))
  }
  return Scene.cubicOutline([{ points: out, closed }])
}
const kit = (model: Cynefin, context: Diagram.DrawEnv, wrap: number) => {
  const m = context.look.metrics
  const f = {
    head: D.fontOf(m, "heading", { weight: 600 }),
    note: D.fontOf(m, "caption", { italic: true }),
    item: D.fontOf(m, "body"),
    cap: D.fontOf(m, "caption")
  }
  const box = (text: string, font: Text.Font, most: number) => D.wrapWhole(context.measure, text, font, most)
  const problems: Array<Problem.Problem> = []
  const taken: Array<D.Box> = []
  const text = (id: string, part: string | undefined, b: Text.Box, font: Text.Font, [x, top]: Pt, fill = "text") => {
    taken.push([x - b.width / 2, top, b.width, b.height])
    return D.text(id, part, "label", b, font, [x, top], fill, "middle")
  }
  // `counts`: the items a "+N more" counts, each drawn there as a box of no paint, its place.
  const words = (id: string, part: string | undefined, said: string, counts: ReadonlyArray<string> = []) => {
    const b = box(said, f.item, Math.min(200, wrap - 2 * PADX))
    const h = Math.max(b.height, f.item.size * 1.5) + 2 * PADY
    return { id, part, box: b, w: b.width + 2 * PADX, h, more: counts.length > 0, counts }
  }
  const block = (name: Name) => {
    const of = Array.filter(model.domains, (d) => d.name === name)
    const items = Array.filter(model.items, (i) => Array.some(of, (d) => d.id === i.domain))
    const shown = items.slice(0, name === "confusion" ? MOST : undefined)
    const list = Array.map(shown, (i) => words(`items/${i.id}`, `items/${i.id}`, i.text))
    const counted = items.slice(list.length)
    for (const i of counted) {
      const message = `Confusion shows ${MOST} of its ${items.length} items: ${i.id} is counted, not written`
      problems.push(Problem.make("omitted", `/items/${i.id}`, message))
    }
    if (counted.length > 0) {
      list.push(words(`more.${name}`, undefined, `+${counted.length} more`, Array.map(counted, (i) => `items/${i.id}`)))
    }
    const title = context.measure({ text: META[name][0], font: f.head })
    const notes = model.showDescriptions === false ? [] : Array.map(META[name].slice(1), (t) => box(t, f.note, wrap))
    const w = Math.max(title.width, ...Array.map(notes, (n) => n.width), ...Array.map(list, (i) => i.w))
    const h = Array.reduce([title, ...notes], Array.reduce(list, 0, (s, i) => s + GAP + i.h), (s, n) => s + n.height)
    const parts = Array.map(of, (d) => `domains/${d.id}`)
    const head = list.length > 0 ? 10 - GAP : 0
    return { name, part: parts[0], parts: parts.slice(1), title, notes, items: list, w, h: h + head, cx: 0, cy: 0 }
  }
  return { m, f, box, text, problems, taken, block }
}
type Kit = ReturnType<typeof kit>
type Block = ReturnType<Kit["block"]>

/** Each domain's words and place, and the quarters' and the oval's size. */
const layout = (model: Cynefin, context: Diagram.DrawEnv, most: number) => {
  const k = kit(model, context, Math.max(120, most - 2 * MARGIN))
  const blocks = new Map(Array.map(NAMES, (n) => [n, k.block(n)] as const))
  const at = (n: Name): Block => blocks.get(n) ?? k.block(n)
  const conf = at("confusion")
  const rx = Math.max(88, conf.w * 0.71 + 8)
  const ry = Math.max(64, conf.h * 0.71 + 6)
  let qw = Math.min(320, most)
  let qh = 220
  for (const [n] of QUARTERS) {
    qw = Math.max(qw, at(n).w + 2 * MARGIN)
    qh = Math.max(qh, at(n).h + 2 * MARGIN)
  }
  // A block sits in the middle of its quarter, so its inner corner has to stay clear of the oval.
  for (const [n] of QUARTERS) {
    const b = at(n)
    if (((qw - b.w) / 2 / (rx + CLEAR)) ** 2 + ((qh - b.h) / 2 / (ry + CLEAR)) ** 2 >= 1) continue
    const wider = b.w + 2 * (rx + CLEAR)
    const taller = b.h + 2 * (ry + CLEAR)
    if (wider <= most && wider * qh <= qw * taller) qw = Math.max(qw, wider)
    else qh = Math.max(qh, taller)
  }
  for (const [n, col, row] of QUARTERS) Object.assign(at(n), { cx: qw * (col + 0.5), cy: qh * (row + 0.5) })
  Object.assign(conf, { cx: qw, cy: qh })
  return { k, model, blocks, at, conf, w: 2 * qw, h: 2 * qh, cx: qw, cy: qh, rx, ry }
}
type Layout = ReturnType<typeof layout>

/** The quarters, their boundaries and the cliff, then the oval: each tinted, of its domain where one is named. */
const ground = (g: Layout, seed: number): Array<Scene.Mark> => {
  const { w, h, cx, cy, rx, ry, k } = g
  const fold = wave(seed, [0, cy, cx, 4], true, [17, 31, 7, 0])
  const west = wave(seed + 100, [0, cx, cy, 4], false, [23, 37, 11, 0])
  const east = wave(seed + 200, [cx, w, cy, 0], false, [23, 37, 11, 0])
  const drop = cliff(cx, cy, h, w * 0.03)
  const regions: Record<Name, ReadonlyArray<ReadonlyArray<number>>> = {
    complex: [[0, 0], fold, back(west)],
    complicated: [fold.slice(0, 2), [w, 0], back(east), back(fold)],
    chaotic: [west, drop, [0, h]],
    clear: [east, [w, h], back(drop)],
    confusion: []
  }
  const tag = (n: Name) => {
    const paint = { fill: `categorical.${TONE[n]}`, opacity: n === "confusion" ? 0.18 : 0.14 }
    const { part, parts } = g.at(n)
    // A domain the model doesn't name draws a region of no part: the keys are left out, never set to undefined, so
    // the scene encodes through `Scene.Schema`.
    return {
      id: `region.${n}`,
      role: "group",
      ...(part === undefined ? {} : { part }),
      ...(parts === undefined ? {} : { parts }),
      label: META[n][0],
      paint
    } as const
  }
  const line = { fill: "none", stroke: "edge", strokeWidth: k.m.stroke.border, dash: [6, 4] }
  const open = (id: string, p: Array<number>, paint: Scene.Paint = line): Scene.Mark => ({
    _tag: "Path",
    id: `boundary.${id}`,
    role: "decoration",
    outline: shape(false, p),
    paint
  })
  return [
    ...Array.map(QUARTERS, ([n]): Scene.Mark => ({ _tag: "Path", ...tag(n), outline: shape(true, ...regions[n]) })),
    open("fold", fold),
    open("west", west),
    open("east", east),
    open("cliff", drop, { fill: "none", stroke: "text2", strokeWidth: k.m.stroke.emphasis }),
    { _tag: "Ellipse", id: "ground.confusion", role: "decoration", cx, cy, rx, ry, paint: { ...line, fill: "canvas" } },
    { _tag: "Ellipse", ...tag("confusion"), cx, cy, rx, ry }
  ]
}

/** A domain's name, notes and items, centred on its place. */
const place = (k: Kit, b: Block): Array<Scene.Mark> => {
  let y = b.cy - b.h / 2
  const out: Array<Scene.Mark> = []
  const put = (id: string, n: Text.Box, font: Text.Font, fill: string) => {
    out.push(k.text(id, b.part, n, font, [b.cx, y], fill))
    y += n.height
  }
  put(`label.${b.name}`, b.title, k.f.head, "text")
  Array.forEach(b.notes, (n, i) => put(`note.${b.name}.${i}`, n, k.f.note, "text2"))
  y += 10 - GAP
  for (const it of b.items) {
    const x = b.cx - it.w / 2
    const role = it.more ? "note" : "node"
    const dash = it.more ? [4, 3] : undefined
    const paint = { fill: "canvas", stroke: "edge", strokeWidth: k.m.stroke.border, ...(dash ? { dash } : {}) }
    out.push(D.rect(it.id, role, it.part, [x, y + GAP, it.w, it.h], paint, 6))
    k.taken.push([x, y + GAP, it.w, it.h])
    const top = y + GAP + (it.h - it.box.height) / 2
    out.push(k.text(`${it.id}#text`, it.part, it.box, k.f.item, [b.cx, top], it.more ? "text2" : "text"))
    for (const part of it.counts) out.push(D.rect(part, "note", part, [x, y + GAP, it.w, it.h], { fill: "none" }, 6))
    y += GAP + it.h
  }
  return out
}

/** Moves: curves bowing away from the middle, cut where they leave and reach their domains; words late, on pills. */
const moves = (g: Layout): Array<Scene.Mark> => {
  const { k, model, conf, cx, cy, rx, ry, w, h } = g
  const marks: Array<Scene.Mark> = []
  const late: Array<Scene.Mark> = []
  const seen: Map<string, number> = new Map()
  const inside = (b: Block, [x, y]: Pt) =>
    b === conf
      ? ((x - cx) / (rx + 4)) ** 2 + ((y - cy) / (ry + 4)) ** 2 <= 1
      : Math.abs(x - b.cx) <= b.w / 2 + 8 && Math.abs(y - b.cy) <= b.h / 2 + 8
  const of = (id: string) => g.at(nameOf(model, id))
  for (const v of model.moves) {
    const from = of(v.from)
    const to = of(v.to)
    const part = `moves/${v.id}`
    const key = Array.join([from.name, to.name].sort(), " ")
    const repeat = seen.get(key) ?? 0
    seen.set(key, repeat + 1)
    const dx = to.cx - from.cx
    const dy = to.cy - from.cy
    const mx = (from.cx + to.cx) / 2
    const my = (from.cy + to.cy) / 2
    const len = Math.hypot(dx, dy) || 1
    // Curves bow away from the middle; a diagonal, through the middle, bows far enough to pass the oval.
    const away = -dy * (mx - cx) + dx * (my - cy) >= 0 ? 1 : -1
    const nx = (-dy / len) * away
    const ny = (dx / len) * away
    const diagonal = from !== conf && to !== conf && Math.abs(dx) > 1 && Math.abs(dy) > 1
    const bow = (diagonal ? 2 * (Math.hypot(rx * nx, ry * ny) + 16) : len * 0.15) + repeat * 56
    const px = mx + nx * bow
    const py = my + ny * bow
    const point = (t: number): Pt => {
      const u = 1 - t
      return [u * u * from.cx + 2 * u * t * px + t * t * to.cx, u * u * from.cy + 2 * u * t * py + t * t * to.cy]
    }
    // Where the curve leaves `from` and reaches `to`: the first of 48 steps past it, then halving that step.
    const cross = (b: Block, i: number, leaving: boolean): number => {
      let lo = (i - 1) / 48
      let hi = i / 48
      for (let n = 0; n < 16; n++) {
        ;[lo, hi] = inside(b, point((lo + hi) / 2)) === leaving
          ? [(lo + hi) / 2, hi]
          : [lo, (lo + hi) / 2]
      }
      return (lo + hi) / 2
    }
    let i = 1
    while (i <= 48 && inside(from, point(i / 48))) i++
    if (from === to || i > 48) {
      const message = `The move ${v.id} has no line: it starts and ends in one domain`
      k.problems.push(Problem.make("omitted", `/${part}`, message))
      continue
    }
    const t0 = cross(from, i, true)
    while (i <= 48 && !inside(to, point(i / 48))) i++
    const t1 = i > 48 ? 1 : cross(to, i, false)
    const [sx, sy] = point(t0)
    const [tx, ty] = point(t1)
    const mix = (a: number, b: number, c: number) =>
      (1 - t0) * (1 - t1) * a + ((1 - t0) * t1 + t0 * (1 - t1)) * b + t0 * t1 * c
    const qx = mix(from.cx, px, to.cx)
    const qy = mix(from.cy, py, to.cy)
    const el = Math.hypot(tx - qx, ty - qy) || 1
    const ux = (tx - qx) / el
    const uy = (ty - qy) / el
    const ex = tx - ux * (ARROW - 1)
    const ey = ty - uy * (ARROW - 1)
    const c = [sx + (2 / 3) * (qx - sx), sy + (2 / 3) * (qy - sy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey)]
    const paint = { fill: "none", stroke: "text2", strokeWidth: k.m.stroke.edge }
    marks.push(
      D.path(part, "edge", part, [sx, sy, ...c, ex, ey], paint),
      D.arrowHead(`${part}#head`, part, "edge", tx, ty, ux, uy, ARROW, "text2", 3.4)
    )
    if (!v.label) continue
    const b = k.box(v.label, k.f.cap, 200)
    const bw = b.width + 16
    const bh = b.height + 8
    const spots = Array.flatMap([0, 16, 32, 48, 64], (push) =>
      Array.map([0.5, 0.4, 0.6, 0.3, 0.7], (t): Pt => {
        const [lx, ly] = point(t0 + (t1 - t0) * t)
        const off = (Math.abs(nx) * bw) / 2 + (Math.abs(ny) * bh) / 2 + 2 + push
        return [D.clamp(lx + nx * off, bw / 2, w - bw / 2), D.clamp(ly + ny * off, bh / 2, h - bh / 2)]
      }))
    const over = ([x, y]: Pt) =>
      Array.reduce(k.taken, 0, (sum, box) => sum + D.overlapArea([x - bw / 2, y - bh / 2, bw, bh], box))
    const [[x, y], least] = D.cheapest(spots, over, [0, 0] as const)
    if (least > 0) {
      const message = `The words of the move ${v.id} lie over other words`
      k.problems.push(Problem.make("overlap", `/${part}/label`, message))
    }
    const pill: D.Box = [x - bw / 2, y - bh / 2, bw, bh]
    const edge = { fill: "canvas", stroke: "edge", strokeWidth: k.m.stroke.border }
    late.push(
      D.rect(`${part}#back`, "label", part, pill, edge, bh / 2),
      k.text(`${part}#label`, part, b, k.f.cap, [x, y - b.height / 2])
    )
    k.taken.push(pill)
  }
  return [...marks, ...late]
}

export const drawing: Diagram.Drawing<Cynefin> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = D.marginOf(m, room)
  const g = layout(model, context, room === undefined ? Infinity : Math.max(100, room - 2 * margin) / 2)
  const marks = [
    ...ground(g, model.seed || 7919),
    ...Array.flatMap([...g.blocks.values()], (b) => place(g.k, b)),
    ...moves(g)
  ]
  const keyed = Array.flatMap(
    ["domains", "items", "moves"] as const,
    (c) => Array.map(model[c], (e) => [c, e.id, e, `${c}/${e.id}`] as const)
  )
  const moved = D.nudge("cynefin", context, { marks, points: {} }, {
    parts: keyed,
    fixed: (k) => k.role === "group" || k.role === "edge"
  })
  const b = moved.marks === marks ? { x: 0, y: 0, width: g.w, height: g.h } : Scene.bounds(moved.marks)
  const x0 = Math.min(0, b.x)
  const y0 = Math.min(0, b.y)
  const box = { x: x0, y: y0, width: Math.max(g.w, b.x + b.width) - x0, height: Math.max(g.h, b.y + b.height) - y0 }
  return Kernel.done(D.frameScene("cynefin", m, context.measure, room, margin, box, moved.marks, {
    title: model.title,
    description: model.description ?? describe(model),
    titleGap: 16,
    layout: moved.problems,
    fitProblems: g.k.problems
  }))
}

/** One form: a quarter takes at most half the room and grows taller instead, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Cynefin>> = [{ name: "quarters", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Cynefin> = { name: "cynefin", describe, drawing, forms, engines: [] }
