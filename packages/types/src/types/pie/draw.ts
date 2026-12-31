/**
 * Pie: wedges clockwise from the top with canvas seams, each share on its slice where it fits, else in the legend
 * (`moved-label`): a table of name, value (`showData`) and share beside or below the pie. A light slice has an edge
 * outline along its rim. Past eight slices the hues repeat, so each slice is labelled outside the pie with a leader,
 * and there is no legend. `Order` sorts the slices, `Size` sizes the pie or a slice (its diameter at the pie's scale),
 * `Nudge` pulls a slice out along its bisector, and `Gap` sets the room from the pie to the legend or the title.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Pie } from "./model.ts"

const TAU = Math.PI * 2
const collections = [{ key: "slices", id: "label" }] as const

/** The point at angle `a` (radians clockwise from the top) and radius `r`. */
const at = (cx: number, cy: number, r: number, a: number): S.At => [cx + Math.sin(a) * r, cy - Math.cos(a) * r]

/** A wedge, or a ring's segment, as a closed outline. */
const wedge = (cx: number, cy: number, r: number, hole: number, from: number, to: number) => {
  const start = at(cx, cy, r, from)
  const rim = Geometry.arc([], cx, cy, r, from, to)
  if (hole <= 0) {
    return D.lines([cx, cy], ...start).concat(rim.slice(2)).concat(D.lines([...at(cx, cy, r, to)], cx, cy).slice(2))
  }
  return D.lines(Geometry.arc(D.lines(rim, ...at(cx, cy, hole, to)), cx, cy, hole, to, from), ...start)
}

/** Whether a box centred at (x, y) from the centre lies inside the ring's wedge from `from` to `to`. */
const inside = (x: number, y: number, w: number, h: number, hole: number, r: number, from: number, to: number) =>
  Array.every([[-1, -1], [1, -1], [-1, 1], [1, 1]], ([sx = 0, sy = 0]) => {
    const px = x + (sx * w) / 2
    const py = y + (sy * h) / 2
    const turn = (Math.atan2(px, -py) - from + 2 * TAU) % TAU
    return Number.between(Math.hypot(px, py), { minimum: hole, maximum: r }) &&
      (to - from >= TAU - 1e-9 || turn <= to - from)
  })

export const describe = ({ ring = 0, slices, title }: Pie): string => {
  const total = Number.sumAll(Array.map(slices, (x) => x.value))
  const share = (v: number) => (total > 0 ? ` (${Chart.percent(v / total)})` : "")
  return D.says({
    title,
    kind: ring > 0 ? "ring chart" : "pie chart",
    counts: [[slices.length, "slice", "slices"]],
    detail: `, ${Chart.formatNumber(total)} in all`,
    items: Array.map(slices, (s) => `${s.label} ${Chart.formatNumber(s.value)}${share(s.value)}`),
    most: Infinity
  })
}

const lint = ({ slices }: Pie) =>
  slices.length === 0
    ? [Problem.make("pie/no-slices", "/slices", "the pie has no slices to draw")]
    : Array.every(slices, (s) => s.value === 0)
    ? [Problem.make("pie/empty", "/slices", "every slice is 0: the pie is drawn empty")]
    : []

/** The slices drawn (a look rule may hide one) in the author's order, their angles, and each one's size and pull. */
const slotsOf = (s: S.Sheet, model: Pie, attempt: Diagram.DrawAttempt, natural: number) => {
  const all = Array.map(model.slices, ({ label, value }, row) => {
    const part = `slices/${label}`
    return { part, label, value, row, style: attempt.style(part, "series") }
  })
  const shown = Array.filter(s.order(all), (x) => x.style.hidden !== true)
  const total = Number.sumAll(Array.map(shown, (x) => Math.max(0, x.value)))
  let turn = 0
  return Array.map(shown, ({ label, part, row, style, value }) => {
    const share = total > 0 ? Math.max(0, value) / total : 0
    const from = turn
    turn += share * TAU
    const percent = Chart.percent(share)
    const written = Chart.formatNumber(value)
    const usual = Chart.SLICES[row % Chart.SLICES.length]
    const fill = Chart.colourOf("bar", style, undefined, usual)
    const made = Chart.madeOf(row, fill, usual)
    const scale = s.size(part, [natural, natural], [0, 4 * natural])[0] / natural
    const of = { part, key: label, row }
    const pull = Math.min(10 * s.m.type.body.size, Math.hypot(...s.nudge(part)))
    return {
      label,
      percent,
      written,
      style,
      share,
      from,
      to: turn,
      mid: (from + turn) / 2,
      fill,
      made,
      scale,
      of,
      pull
    }
  })
}

export const drawing: Diagram.Drawing<Pie> = (model, attempt) => {
  const names = ["pie", "legend"]
  const s = S.sheet("pie", model, attempt, { honors: ["Order", "Size", "Gap"], collections, names })
  const { g, ink, m, room } = s
  const { ring = 0, showData = false } = model
  const [natural] = s.size("pie", [60 * g, 60 * g], [4 * g, 500 * g])
  const slots = slotsOf(s, model, attempt, natural)
  const most = Math.max(1, ...Array.map(slots, (x) => x.scale))
  const pull = Math.max(0, ...Array.map(slots, (x) => x.pull))
  /** The pie's diameter for the room its frame may take, and that frame, which holds its largest slice and pulls. */
  const fit = (free: number): S.At => {
    const d = Number.clamp((free - 2 * pull) / most, { minimum: (natural * 2) / 3, maximum: natural })
    return [d, d * most + 2 * pull]
  }

  /** The slices' names in one width: `free`, or what the widest piece of a word takes. */
  const named = (free: number) => {
    const kept = Array.map(slots, (x) => s.words(x.label, "body", { keep: "pieces", width: free }).width)
    return Array.map(slots, (x) => s.words(x.label, "body", { width: Math.max(free, ...kept) }))
  }

  /** Past eight slices: each labelled outside, its name over its figure, joined to its rim by a leader. */
  const direct = (): readonly [...At: S.At, d: number, least: number] => {
    const space = 6 * g
    const elbow = 3 * g
    const line = m.type.body.line / 2
    const free = (room - 2 * space - natural * most - 2 * pull) / 2
    const figures = Array.map(
      slots,
      (x) => s.words(showData ? `${x.written}  ${x.percent}` : x.percent, "caption", { fill: "text2" })
    )
    const names = named(Math.max(free, ...Array.map(figures, (w) => w.width)))
    const col = Number.ReducerMax.combineAll(Array.map([...names, ...figures], (w) => w.width))
    const labels = Array.map(
      Array.zip(slots, Array.zip(names, figures)),
      ([x, [name, figure]]) => ({ x, name, figure })
    )
    const [d, frame] = fit(room - 2 * (col + space))
    for (const [sign, anchor] of [[1, "start"], [-1, "end"]] as const) {
      const y = (l: (typeof labels)[number]) => at(0, 0, frame / 2 + elbow, l.x.mid)[1] - line
      const mine = Array.filter(labels, (l) => (l.x.mid < Math.PI) === (sign > 0))
      const side = Array.sortWith(mine, y, Number.Order)
      const tops = Chart.spread(Array.map(side, y), Array.map(side, (l) => l.name.height + l.figure.height), g)
      Array.forEach(side, ({ figure, name, x }, i) => {
        const lx = sign * (frame / 2 + space)
        const top = tops[i] ?? 0
        const rim = at(0, 0, (d / 2) * x.scale + x.pull, x.mid)
        const leader = [...rim, ...at(0, 0, frame / 2 + elbow, x.mid), lx - sign * g, top + line]
        const paint = { stroke: "edge", strokeWidth: m.stroke.border }
        s.over.path(x.of, "leader", D.poly(leader), paint, { role: "decoration" })
        s.over.text(x.of, "name", name, [lx, top], { anchor })
        s.over.text(x.of, "figure", figure, [lx, top + name.height], { anchor })
      })
    }
    return [0, 0, d, 0]
  }

  /** A table beside or below: names wrap only when the room is narrower than the table, never in a word. */
  const table = (): readonly [...At: S.At, d: number, least: number] => {
    const { direction } = attempt.settings
    const side = model.legend ?? (direction === "TB" || direction === "BT" ? "bottom" : "right")
    const beside = Array.contains(["left", "right"], side)
    const gap = s.gap("pie", "legend", 8 * g)
    const shares = Array.map(slots, (x) => s.words(x.percent, "body", { fill: "text2" }))
    const values = Array.map(slots, (x) => s.words(showData ? x.written : undefined, "body"))
    const shareW = Math.max(0, ...Array.map(shares, (w) => w.width))
    const columns = 9 * g + shareW + (showData ? Math.max(0, ...Array.map(values, (w) => w.width)) + 4 * g : 0)
    const free = (beside ? room - ((natural * 2) / 3) * most - 2 * pull - gap : room) - columns
    const names = named(free)
    const wide = Math.max(0, ...Array.map(names, (n) => n.width)) + columns
    const rows = Array.map(names, (n) => Math.max(n.height, m.type.body.line) + 2 * g)
    const tall = Math.max(0, Number.sumAll(rows) - 2 * g)
    const [d, frame] = fit(beside ? room - gap - wide : room)
    if (beside && model.legend !== undefined && frame + gap + wide > room + 0.5) {
      const fix = [{ op: "remove" as const, path: "/legend" }]
      const message = `the legend at the ${side} keeps the pie from fitting ${room + s.frame[0]} px`
      s.say("too-narrow", "/legend", message, { fix })
    }
    const hole = ring * d * Math.SQRT1_2
    const held = side === "center" && wide <= hole && tall <= hole
    if (side === "center" && !held) {
      s.say("moved-label", "/legend", "the legend does not fit in the ring's hole; it is below")
    }
    const across = Math.max(frame, wide) / 2
    const block = Math.max(frame, tall) / 2
    const [cx, cy, lx, ly] = side === "left"
      ? [wide + gap + frame / 2, block, 0, block - tall / 2]
      : side === "right"
      ? [frame / 2, block, frame + gap, block - tall / 2]
      : side === "top"
      ? [across, tall + gap + frame / 2, 0, 0]
      : [across, frame / 2, held ? across - wide / 2 : 0, held ? frame / 2 - tall / 2 : frame + gap]
    let y = ly
    Array.forEach(slots, ({ fill, made, of }, i) => {
      const swatch = [lx, y + (m.type.body.line - 3 * g) / 2, 3 * g, 3 * g] as const
      s.over.rect(of, "swatch", swatch, ink.outline(fill), {
        role: "legend",
        radius: m.radius.bar,
        ...made
      })
      const cell = (name: string, words: S.Words | undefined, x: number, anchor: "start" | "end") =>
        words && s.over.text(of, name, words, [x, y], { role: "legend", anchor })
      cell("name", names[i], lx + 5 * g, "start")
      cell("value", values[i], lx + wide - shareW - 4 * g, "end")
      cell("legend-share", shares[i], lx + wide, "end")
      y += rows[i] ?? 0
    })
    return [cx, cy, d, beside ? frame + gap + wide : Math.max(frame, wide)]
  }

  if (slots.length > 8 && model.legend !== undefined) {
    s.say("moved-label", "/legend", "past eight slices each is labelled at its slice; no legend")
  }
  const [cx, cy, d, least] = slots.length > 8 ? direct() : table()
  const off: Array<string> = []
  const drawn = Array.filter(slots, (x) => x.share > 0)
  if (drawn.length === 0) {
    const paint = { fill: "none", stroke: "border", strokeWidth: m.stroke.border, dash: [4, 3] }
    s.circle(undefined, "empty", [cx, cy, d / 2], paint, { role: "decoration" })
  }
  for (const { fill, from, label, made, mid, of, percent, pull, scale, style, to, written } of drawn) {
    const r = (d / 2) * scale
    const hole = (ring * d) / 2
    const [x, y] = at(cx, cy, pull, mid)
    const end = Math.min(to, from + TAU - 1e-6)
    const said = { role: "series", closed: true, label: `${label}: ${written} (${percent})`, ...made } as const
    s.path(of, "", wedge(x, y, r, hole, from, end), { fill, stroke: "canvas", strokeWidth: m.stroke.edge }, said)
    // Every slice has its rim, drawn where the slice is under 3:1 on the canvas: a palette changes paint, not marks.
    const stroke = ink.ratio(fill, "canvas") < 3 ? "edge" : "none"
    const rim = Geometry.arc([], x, y, r, from, end)
    s.path(of, "rim", rim, { fill: "none", stroke, strokeWidth: m.stroke.border }, { role: "decoration" })
    if (slots.length > 8) continue
    const share = s.words(percent, "caption", { weight: 600, fill: style.color ?? s.onFill(fill) })
    const [lx, ly] = at(0, 0, r * (model.labelAt ?? (ring > 0 ? (1 + ring) / 2 : 0.7)), mid)
    if (!inside(lx, ly, share.width + 2 * g, share.height, hole, r, from, to)) off.push(label)
    else s.over.text(of, "share", share, [x + lx, y + ly - share.height / 2], { anchor: "middle" })
  }
  if (off.length > 0) {
    const where = `${off.length === 1 ? "its slice" : "their slices"}; it is in the legend`
    s.say("moved-label", "/slices", `the share of ${Array.join(off, ", ")} does not fit on ${where}`, { related: off })
  }
  return s.done({ gap: s.gap("pie", "title", 6 * g), least, points: { center: { x: cx, y: cy } } })
}

export const drawable: Diagram.Drawable<Pie> = {
  name: "pie",
  describe,
  drawing,
  forms: [
    { name: "beside", settings: () => ({ direction: "LR" }), tight: false },
    { name: "below", settings: () => ({ direction: "TB" }), tight: false }
  ],
  engines: [],
  lint: [lint],
  collections
}
