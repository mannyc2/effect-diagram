/**
 * Cynefin, part 2 of 4: the drawing, Schema-free. Complex, complicated, chaotic and clear are the quarters of the
 * picture, tinted and split by wavy boundaries (seeded, so a model draws the same each time) and the cliff, a steep S
 * between clear and chaotic; confusion is the oval at the middle. A domain writes its name, its way of deciding and
 * its kind of practice (unless `showDescriptions` is false), then its items as boxes; confusion shows three items and
 * counts the rest (`omitted`). A move is an arrow bowing away from the middle, its words on a pill. One form,
 * `quarters`: in a room a quarter is at most half of it, and grows taller, not wider, to keep its words off the oval.
 * Rules: `Nudge` moves an item, or a domain's or a move's words; the regions and the moves' lines, the framework's
 * geometry, stay, and every other rule is `unhonored`. The look's rules paint a region, an item, a move's line and
 * words.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/render.ts, boundaries.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { styled } from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { nudge } from "../../internal/unhonored.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Cynefin } from "./model.ts"

type Name = Cynefin["domains"][number]["name"]
type Box = readonly [number, number, number, number]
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
const [MOST, PADX, PADY, GAP, MARGIN, CLEAR, ARROW, AMP] = [3, 10, 4, 6, 20, 10, 8, 8]

/** Alt text: each domain named with its items, then the moves. */
export const describe = (model: Cynefin): string => {
  const said = (id: string) => META[model.domains.find((d) => d.id === id)?.name ?? "confusion"][0]
  const items = (id: string) => model.items.flatMap((i) => (i.domain === id ? [i.text] : [])).join("; ")
  return ["A Cynefin framework: five domains, each with its own way of deciding."]
    .concat(model.domains.map((d) => `${META[d.name][0]}: ${items(d.id) || "nothing listed"}.`))
    .concat(model.moves.map((v) => `${said(v.from)} moves to ${said(v.to)}${v.label ? `: ${v.label}` : ""}.`))
    .join(" ")
}

const rnd = (seed: number): number => {
  let t = (seed + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A wavy line from `a` to `b` along one axis, about `c` across it, in four cubic pieces; point `pin` stays on `c`. */
const wave = (seed: number, [a, b, c, pin]: Box, vertical: boolean, [ps, cs, sh]: Box): Array<number> => {
  const step = (b - a) / 4
  const across = [0, 1, 2, 3, 4].map((i) => (i === pin ? c : c + rnd(seed + i * ps) * AMP * 2 - AMP))
  const at = (u: number, v: number) => (vertical ? [v, u] : [u, v])
  const out = at(a, across[0] ?? c)
  for (let i = 0; i < 4; i++) {
    const [u, v0, v1] = [a + (i + 1) * step, across[i] ?? c, across[i + 1] ?? c]
    const off = AMP * 1.5 * (i % 2 === 0 ? 1 : -1) * rnd(seed + i * cs + sh)
    out.push(...at(u - step / 2, v0 + off), ...at(u - step / 2, v1 - off), ...at(u, v1))
  }
  return out
}

/** The cliff: a steep S from `top` down to `bottom` at `cx`, `a` its swing. */
const cliff = (cx: number, top: number, bottom: number, a: number): Array<number> =>
  CLIFF.flatMap(([d, k]) => [cx + d * a, top + (bottom - top) * k])

/** A curve run backwards: its points in the other order. */
const back = (c: ReadonlyArray<number>): Array<number> =>
  c.flatMap((_, i) => (i % 2 === 0 ? [c[c.length - 2 - i] ?? 0, c[c.length - 1 - i] ?? 0] : []))

/** Pieces joined into one outline, a straight line from each one's end to the next one's start. */
const shape = (closed: boolean, ...pieces: ReadonlyArray<ReadonlyArray<number>>): Scene.Outline => {
  const out: Array<number> = []
  for (const p of pieces) {
    if (out.length > 0) Scenes.line(out, p[0] ?? 0, p[1] ?? 0)
    out.push(...p.slice(out.length > 0 ? 2 : 0))
  }
  return { points: out, closed }
}
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(hi, lo))

const kit = (model: Cynefin, context: Diagram.Context, wrap: number) => {
  const m = context.look.metrics
  const font = (step: keyof Look.Metrics["type"], weight = 0, italic = false): Text.Font => {
    const t = m.type[step]
    const f = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: weight || t.weight }
    return italic ? { ...f, style: "italic" } : f
  }
  const f = { head: font("heading", 600), note: font("caption", 0, true), item: font("body"), cap: font("caption") }
  /** Words wrapped at `most` but never cut: the widest word sets the least width. */
  const box = (text: string, font: Text.Font, most: number): Text.Box => {
    const max = Number.isFinite(most) ? most : undefined
    const t = context.measure({ text, font, maxWidth: max })
    if (max === undefined || t.lines.length < 2) return t
    const word = Math.max(...text.split(/\s+/).map((w) => context.measure({ text: w, font }).width))
    return word <= max ? t : context.measure({ text, font, maxWidth: word })
  }
  const problems: Array<Problem.Problem> = []
  /** The boxes of the words and items placed, which a move's words keep clear of. */
  const taken: Array<Box> = []
  /** Words centred on `x` with their top at `top`. */
  const text = (id: string, part: string | undefined, b: Text.Box, font: Text.Font, [x, top]: Pt, fill = "text") => {
    taken.push([x - b.width / 2, top, b.width, b.height])
    const at = { x, y: top + b.ascent, lines: b.lines, widths: b.widths, font }
    const t: Scene.Text = { _tag: "Text", id, role: "label", part, ...at, anchor: "middle", paint: { fill } }
    return t
  }
  const words = (id: string, part: string | undefined, said: string, more = false) => {
    const b = box(said, f.item, Math.min(200, wrap - 2 * PADX))
    return { id, part, box: b, w: b.width + 2 * PADX, h: Math.max(b.height, f.item.size * 1.5) + 2 * PADY, more }
  }
  const block = (name: Name) => {
    const of = model.domains.filter((d) => d.name === name)
    const items = model.items.filter((i) => of.some((d) => d.id === i.domain))
    const shown = items.slice(0, name === "confusion" ? MOST : undefined)
    const list = shown.map((i) => words(`items/${i.id}`, `items/${i.id}`, i.text))
    for (const i of items.slice(list.length)) {
      const message = `Confusion shows ${MOST} of its ${items.length} items: ${i.id} is counted, not written`
      problems.push({ code: "omitted", severity: "warning", at: `/items/${i.id}`, message })
    }
    if (list.length < items.length) list.push(words(`more.${name}`, undefined, `+${items.length - MOST} more`, true))
    const title = context.measure({ text: META[name][0], font: f.head })
    const notes = model.showDescriptions === false ? [] : META[name].slice(1).map((t) => box(t, f.note, wrap))
    const w = Math.max(title.width, ...notes.map((n) => n.width), ...list.map((i) => i.w))
    const h = [title, ...notes].reduce((s, n) => s + n.height, list.reduce((s, i) => s + GAP + i.h, 0))
    const parts = of.map((d) => `domains/${d.id}`)
    const head = list.length > 0 ? 10 - GAP : 0
    return { name, part: parts[0], parts: parts.slice(1), title, notes, items: list, w, h: h + head, cx: 0, cy: 0 }
  }
  return { m, f, box, text, problems, taken, block }
}
type Kit = ReturnType<typeof kit>
type Block = ReturnType<Kit["block"]>

/** Each domain's words and place, and the quarters' and the oval's size. */
const layout = (model: Cynefin, context: Diagram.Context, most: number) => {
  const k = kit(model, context, Math.max(120, most - 2 * MARGIN))
  const blocks = new Map(NAMES.map((n) => [n, k.block(n)] as const))
  const at = (n: Name): Block => blocks.get(n) ?? k.block(n)
  const conf = at("confusion")
  const [rx, ry] = [Math.max(88, conf.w * 0.71 + 8), Math.max(64, conf.h * 0.71 + 6)]
  let [qw, qh] = [Math.min(320, most), 220]
  for (const [n] of QUARTERS) [qw, qh] = [Math.max(qw, at(n).w + 2 * MARGIN), Math.max(qh, at(n).h + 2 * MARGIN)]
  // A block sits in the middle of its quarter, so its inner corner has to stay clear of the oval.
  for (const [n] of QUARTERS) {
    const b = at(n)
    if (((qw - b.w) / 2 / (rx + CLEAR)) ** 2 + ((qh - b.h) / 2 / (ry + CLEAR)) ** 2 >= 1) continue
    const [wider, taller] = [b.w + 2 * (rx + CLEAR), b.h + 2 * (ry + CLEAR)]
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
    return {
      id: `region.${n}`,
      role: "group",
      part: g.at(n).part,
      parts: g.at(n).parts,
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
    ...QUARTERS.map(([n]): Scene.Mark => ({ _tag: "Path", ...tag(n), outline: shape(true, ...regions[n]) })),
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
  b.notes.forEach((n, i) => put(`note.${b.name}.${i}`, n, k.f.note, "text2"))
  y += 10 - GAP
  for (const it of b.items) {
    const [x, role, dash] = [b.cx - it.w / 2, it.more ? "note" : "node", it.more ? [4, 3] : undefined] as const
    const paint = { fill: "canvas", stroke: "edge", strokeWidth: k.m.stroke.border, dash }
    out.push({
      _tag: "Rect",
      id: it.id,
      role,
      part: it.part,
      x,
      y: y + GAP,
      width: it.w,
      height: it.h,
      radius: 6,
      paint
    })
    k.taken.push([x, y + GAP, it.w, it.h])
    const top = y + GAP + (it.h - it.box.height) / 2
    out.push(k.text(`${it.id}#text`, it.part, it.box, k.f.item, [b.cx, top], it.more ? "text2" : "text"))
    y += GAP + it.h
  }
  return out
}

/** Moves: curves bowing away from the middle, cut where they leave and reach their domains; words late, on pills. */
const moves = (g: Layout): Array<Scene.Mark> => {
  const { k, model, conf, cx, cy, rx, ry, w, h } = g
  const [marks, late, seen]: [Array<Scene.Mark>, Array<Scene.Mark>, Map<string, number>] = [[], [], new Map()]
  const inside = (b: Block, [x, y]: Pt) =>
    b === conf
      ? ((x - cx) / (rx + 4)) ** 2 + ((y - cy) / (ry + 4)) ** 2 <= 1
      : Math.abs(x - b.cx) <= b.w / 2 + 8 && Math.abs(y - b.cy) <= b.h / 2 + 8
  const of = (id: string) => g.at(model.domains.find((d) => d.id === id)?.name ?? "confusion")
  for (const v of model.moves) {
    const [from, to, part] = [of(v.from), of(v.to), `moves/${v.id}`]
    const key = [from.name, to.name].sort().join(" ")
    const repeat = seen.get(key) ?? 0
    seen.set(key, repeat + 1)
    const [dx, dy, mx, my] = [to.cx - from.cx, to.cy - from.cy, (from.cx + to.cx) / 2, (from.cy + to.cy) / 2]
    const len = Math.hypot(dx, dy) || 1
    // Curves bow away from the middle; a diagonal, through the middle, bows far enough to pass the oval.
    const away = -dy * (mx - cx) + dx * (my - cy) >= 0 ? 1 : -1
    const [nx, ny] = [(-dy / len) * away, (dx / len) * away]
    const diagonal = from !== conf && to !== conf && Math.abs(dx) > 1 && Math.abs(dy) > 1
    const bow = (diagonal ? 2 * (Math.hypot(rx * nx, ry * ny) + 16) : len * 0.15) + repeat * 56
    const [px, py] = [mx + nx * bow, my + ny * bow]
    const point = (t: number): Pt => {
      const u = 1 - t
      return [u * u * from.cx + 2 * u * t * px + t * t * to.cx, u * u * from.cy + 2 * u * t * py + t * t * to.cy]
    }
    // Where the curve leaves `from` and reaches `to`: the first of 48 steps past it, then halving that step.
    const cross = (b: Block, i: number, leaving: boolean): number => {
      let [lo, hi] = [(i - 1) / 48, i / 48]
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
      k.problems.push({ code: "omitted", severity: "warning", at: `/${part}`, message })
      continue
    }
    const t0 = cross(from, i, true)
    while (i <= 48 && !inside(to, point(i / 48))) i++
    const t1 = i > 48 ? 1 : cross(to, i, false)
    const [[sx, sy], [tx, ty]] = [point(t0), point(t1)]
    const mix = (a: number, b: number, c: number) =>
      (1 - t0) * (1 - t1) * a + ((1 - t0) * t1 + t0 * (1 - t1)) * b + t0 * t1 * c
    const [qx, qy] = [mix(from.cx, px, to.cx), mix(from.cy, py, to.cy)]
    const el = Math.hypot(tx - qx, ty - qy) || 1
    const [ux, uy] = [(tx - qx) / el, (ty - qy) / el]
    const [ex, ey, hx, hy, wing] = [tx - ux * (ARROW - 1), ty - uy * (ARROW - 1), tx - ux * ARROW, ty - uy * ARROW, 3.4]
    const c = [sx + (2 / 3) * (qx - sx), sy + (2 / 3) * (qy - sy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey)]
    const head = shape(true, [tx, ty], [hx - uy * wing, hy + ux * wing], [hx + uy * wing, hy - ux * wing])
    const paint = { fill: "none", stroke: "text2", strokeWidth: k.m.stroke.edge }
    marks.push(
      { _tag: "Path", id: part, role: "edge", part, outline: { points: [sx, sy, ...c, ex, ey], closed: false }, paint },
      { _tag: "Path", id: `${part}#head`, role: "edge", part, outline: head, paint: { fill: "text2" } }
    )
    if (!v.label) continue
    const b = k.box(v.label, k.f.cap, 200)
    const [bw, bh] = [b.width + 16, b.height + 8]
    // Along the curve from its middle, then further out from it: the first spot clear of words, else the least over.
    const spots = [0, 16, 32, 48, 64].flatMap((push) =>
      [0.5, 0.4, 0.6, 0.3, 0.7].map((t): Pt => {
        const [lx, ly] = point(t0 + (t1 - t0) * t)
        const off = (Math.abs(nx) * bw) / 2 + (Math.abs(ny) * bh) / 2 + 2 + push
        return [clamp(lx + nx * off, bw / 2, w - bw / 2), clamp(ly + ny * off, bh / 2, h - bh / 2)]
      })
    )
    const over = ([x, y]: Pt) =>
      k.taken.reduce((sum, [l, t, tw, th]) => {
        const across = Math.min(x + bw / 2, l + tw) - Math.max(x - bw / 2, l)
        return sum + Math.max(0, across) * Math.max(0, Math.min(y + bh / 2, t + th) - Math.max(y - bh / 2, t))
      }, 0)
    const [[x, y], least] = spots.reduce<readonly [Pt, number]>(
      (best, p) => (best[1] === 0 ? best : over(p) < best[1] ? [p, over(p)] : best),
      [[0, 0], Infinity]
    )
    if (least > 0) {
      const message = `The words of the move ${v.id} lie over other words`
      k.problems.push({ code: "overlap", severity: "warning", at: `/${part}/label`, message })
    }
    const edge = { fill: "canvas", stroke: "edge", strokeWidth: k.m.stroke.border }
    const pill = { x: x - bw / 2, y: y - bh / 2, width: bw, height: bh, radius: bh / 2, paint: edge }
    late.push({ _tag: "Rect", id: `${part}#back`, role: "label", part, ...pill })
    late.push(k.text(`${part}#label`, part, b, k.f.cap, [x, y - b.height / 2]))
    k.taken.push([pill.x, pill.y, bw, bh])
  }
  return [...marks, ...late]
}

export const drawing: Diagram.Drawing<Cynefin> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  // In a room a quarter is at most half of it: its words wrap to fit, and it grows taller, not wider, to clear the oval.
  const g = layout(model, context, room === undefined ? Infinity : Math.max(100, room - 2 * margin) / 2)
  const t = m.type.title
  const head: Text.Font = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  const max = room === undefined ? undefined : room - 2 * margin
  const title = model.title ? context.measure({ text: model.title, font: head, maxWidth: max }) : undefined
  const top = title === undefined ? 0 : title.height + 16
  const marks = [...ground(g, model.seed || 7919), ...[...g.blocks.values()].flatMap((b) => place(g.k, b)), ...moves(g)]
  // The author's nudges move items and words; the domains' regions and the moves' lines, which the framework's
  // geometry draws, stay. Then the look's rules: a region's or an item's fill and stroke (a region's id is shorter
  // than its part's, so it reads as the part's own shape), a move's line, words' colour.
  const keyed = (["domains", "items", "moves"] as const).flatMap((c) =>
    model[c].map((e) => [c, e.id, e, `${c}/${e.id}`] as const)
  )
  const fixed = (k: Scene.Mark) => k.role === "group" || k.role === "edge"
  const moved = nudge("cynefin", context, { marks, points: {} }, { parts: keyed, fixed })
  const look = styled(context.look, "cynefin", () => keyed, model.look?.rules, /^$/)
  // A nudge may move a mark past the quarters: then the room grows to hold the marks. Unmoved, the quarters are it.
  const b = moved.marks === marks ? { x: 0, y: 0, width: g.w, height: g.h } : Scenes.bounds(moved.marks)
  const [x0, y0] = [Math.min(0, b.x), Math.min(0, b.y)]
  const [w, h] = [Math.max(g.w, b.x + b.width) - x0, Math.max(g.h, b.y + b.height) - y0]
  const empty = Scenes.empty(Math.max(w, title?.width ?? 0) + 2 * margin, top + h + 2 * margin)
  const body = Scenes.translate({ ...empty, marks: look.paint(moved.marks) }, { x: margin - x0, y: margin + top - y0 })
  const heading = title === undefined ? [] : [g.k.text("title", undefined, title, head, [margin, margin])]
  return Run.done({
    ...body,
    type: "cynefin",
    title: model.title ?? "",
    description: model.description ?? describe(model),
    marks: [...heading.map((h): Scene.Mark => ({ ...h, role: "title", anchor: "start" })), ...body.marks],
    layout: moved.problems,
    fit: { ...body.fit, problems: [...g.k.problems, ...look.problems] }
  })
}

/** One form: a quarter takes at most half the room and grows taller instead, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Cynefin>> = [{ name: "quarters", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Cynefin> = { name: "cynefin", drawing, forms, engines: [] }
