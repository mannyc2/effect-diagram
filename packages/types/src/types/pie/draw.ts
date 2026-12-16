/**
 * Pie, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Wedges clockwise from the top with canvas seams. Each share sits on its slice where it fits, in a colour that reads
 * on it in both schemes, else it stays in the legend (`moved-label`): a table of name, value (`showData`) and share
 * beside or below the pie. A light slice gets an edge outline along its rim (r11). Past eight slices the hues repeat,
 * so each slice is labelled outside the pie with a leader, and there is no legend.
 *
 * Rules: `Order` sorts the slices; `Size` sizes the pie (targets `pie`) or a slice (its diameter at the pie's scale);
 * `Nudge` pulls a slice out along its bisector by the nudge's length, and moves the title; `Gap` sets the room from
 * the pie to the legend or the title. Forms, widest first: `beside` (direction LR) and `below` (TB). A chart has no
 * tight variant (s4-9b).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { pictured } from "../flowchart/visual.ts"
import type { Pie } from "./model.ts"

const TAU = Math.PI * 2

/** The point at angle `a` (radians clockwise from the top) and radius `r`. */
const at = (cx: number, cy: number, r: number, a: number): [number, number] => [
  cx + Math.sin(a) * r,
  cy - Math.cos(a) * r
]

/** A wedge (or a ring's segment) as a closed outline. */
export const wedge = (cx: number, cy: number, r: number, hole: number, from: number, to: number): Scene.Outline => {
  const out: Array<number> = hole > 0 ? at(cx, cy, r, from) : [cx, cy]
  const lineTo = ([x, y]: [number, number]) => D.lines(out, x, y)
  if (hole <= 0) lineTo(at(cx, cy, r, from))
  Chart.arc(out, cx, cy, r, from, to)
  if (hole > 0) {
    lineTo(at(cx, cy, hole, to))
    Chart.arc(out, cx, cy, hole, to, from)
  }
  lineTo(hole > 0 ? at(cx, cy, r, from) : [cx, cy])
  return Scene.cubicOutline([{ points: out, closed: true }])
}

/** Whether a box `w` by `h` centred at (x, y) from the centre lies inside the ring's wedge from `from` to `to`. */
const inside = (x: number, y: number, w: number, h: number, hole: number, r: number, from: number, to: number) =>
  Array.every([[-1, -1], [1, -1], [-1, 1], [1, 1]], ([sx = 0, sy = 0]) => {
    const [px, py] = [x + (sx * w) / 2, y + (sy * h) / 2]
    const turn = (Math.atan2(px, -py) - from + 2 * TAU) % TAU
    return Number.between(Math.hypot(px, py), { minimum: hole, maximum: r }) &&
      (to - from >= TAU - 1e-9 || turn <= to - from)
  })

/** Alt text: the title, the kind, the total and each slice with its share; once per model, which redraws share. */
export const describe: (model: Pie) => string = /*#__PURE__*/ memoize((model: Pie): string => {
  const total = Number.sumAll(Array.map(model.slices, (x) => x.value))
  const share = (v: number) => (total > 0 ? ` (${Chart.percent(v / total)})` : "")
  const each = Array.join(
    Array.map(model.slices, (s) => `${s.label} ${Chart.formatNumber(s.value)}${share(s.value)}`),
    ", "
  )
  const [n, kind] = [model.slices.length, (model.ring ?? 0) > 0 ? "ring" : "pie"]
  const head = `${model.title === undefined ? "" : `${model.title}: `}a ${kind} chart of ${n} slice${
    n === 1 ? "" : "s"
  }`
  return `${head}, ${Chart.formatNumber(total)} in all${n > 0 ? `: ${each}` : ""}.`
})

export const lint: ReadonlyArray<Diagram.Lint<Pie>> = [
  (model) =>
    model.slices.length === 0
      ? [Problem.make("pie/no-slices", "/slices", "the pie has no slices to draw")]
      : Array.every(model.slices, (s) => s.value === 0)
      ? [Problem.make("pie/empty", "/slices", "every slice is 0: the pie is drawn empty")]
      : []
]

interface Slot {
  readonly slice: Pie["slices"][number]
  readonly index: number
  readonly part: string
  readonly tags: Chart.Tags
  readonly share: number
  readonly from: number
  readonly to: number
  readonly fill: string
  readonly style: Look.Style
  /** The value and the share as written, once. */
  readonly value: string
  readonly percent: string
  /** The slice's radius as a share of the pie's, from a `Size` rule, and its pull in px, from a `Nudge`. */
  readonly scale: number
  readonly pull: number
}

/** What the two label layouts share: the slices, sizes, fonts and room; each sets the centre and the pie's size. */
type Prep = ReturnType<typeof prepare>
interface Placed {
  readonly cx: number
  readonly cy: number
  readonly d: number
  readonly width: number
  readonly bottom: number
  readonly marks: ReadonlyArray<Scene.Mark>
}

/** Sizes, gaps, pulls and order from the rules; the slices drawn (a look rule may hide one) and their angles. */
const prepare = (model: Pie, context: Diagram.DrawEnv) => {
  const { look, settings, measure } = context
  const m = look.metrics
  const [g, em] = [m.space.grid, m.type.body.size]
  const parts = Array.map(model.slices, (s) => ({ collection: "slices", key: s.label, element: s }))
  const rules = Chart.rules(settings, parts, "pie", ["Order", "Size", "Gap", "Nudge"])
  const pie = Chart.sizeRule(
    rules,
    "pie",
    "a pie sizes the pie (targets: [\"pie\"]) or its slices",
    (k) => k === "pie" || String.startsWith(k, "slices/")
  )
  const natural = pie === undefined ? 60 * g : rules.hold(pie, pie.width ?? pie.height ?? 60 * g, [4 * g, 500 * g])
  const gap = (to: string, d: number) => Chart.gapOf(rules, "pie", to, d, 100 * g)
  const [moved, pulls] = [new Map<string, [number, number]>(), new Map<string, number>()]
  for (const r of rules.of("Nudge")) {
    const [dx, dy] = [rules.hold(r, r.dx ?? 0, [-50, 50]) * em, rules.hold(r, r.dy ?? 0, [-50, 50]) * em]
    for (const k of rules.targets(r.targets)) {
      if (String.startsWith(k, "slices/")) pulls.set(k, Math.min(10 * em, (pulls.get(k) ?? 0) + Math.hypot(dx, dy)))
      else moved.set(k, [dx, dy])
    }
  }
  for (const r of rules.of("Gap")) {
    if (r.from !== "pie" || (r.to !== "legend" && r.to !== "title")) {
      rules.unmet(r, `a pie has gaps from the pie to its legend or title, not ${r.from} to ${r.to}`)
    }
  }
  let list = Array.map(model.slices, (slice, index) => ({ slice, index }))
  for (const r of rules.of("Order")) {
    const picked = rules.targets(r.targets)
    const rank = (s: { readonly slice: { readonly label: string } }) => picked.indexOf(`slices/${s.slice.label}`) >>> 0
    list = r.by === "value"
      ? [...list].sort((a, b) => b.slice.value - a.slice.value)
      : Array.sortWith(list, rank, Number.Order)
  }
  const shown = Array.filter(
    Array.map(list, (s) => ({ ...s, st: context.style(`slices/${s.slice.label}`, "series") })),
    (s) => s.st.hidden !== true
  )
  const total = Number.sumAll(Array.map(shown, (s) => Math.max(0, s.slice.value)))
  let angle = 0
  const slots = Array.map(shown, ({ index, slice, st }): Slot => {
    const [part, share, from] = [`slices/${slice.label}`, total > 0 ? Math.max(0, slice.value) / total : 0, angle]
    const scale = Option.match(Array.findLast(rules.of("Size"), (r) => rules.targets(r.targets).includes(part)), {
      onNone: () => 1,
      onSome: (size) => rules.hold(size, (size.width ?? size.height ?? natural) / natural, [0, 4])
    })
    angle += share * TAU
    const fill = Chart.colourOf("bar", st, undefined, Chart.SLICES[index % Chart.SLICES.length])
    const [tags, value, percent] = [
      { part, key: slice.label, row: index },
      Chart.formatNumber(slice.value),
      Chart.percent(share)
    ]
    // dprint-ignore
    return { slice, index, part, tags, share, from, to: angle, fill, style: st, value, percent, scale, pull: pulls.get(part) ?? 0 }
  })
  const [kMax, pMax] = [
    Math.max(1, Number.ReducerMax.combineAll(Array.map(slots, (s) => s.scale))),
    Math.max(0, Number.ReducerMax.combineAll(Array.map(slots, (s) => s.pull)))
  ]
  const { width: room, margin } = Chart.room(context, "pie", Infinity)
  const fonts = { name: D.fontOf(m, "body"), figure: D.fontOf(m, "caption") }
  const head = D.heading(measure, m, model.title, margin, room - 2 * margin, 0)
  const top = margin + (head === undefined ? 0 : head.box.height + gap("title", 6 * g))
  /** The pie's base diameter for the room its frame may take, and that frame with sizes and pulls. */
  const fit = (free: number) => {
    const d = Number.clamp((free - 2 * pMax) / kMax, { minimum: (natural * 2) / 3, maximum: natural })
    return { d, frame: d * kMax + 2 * pMax }
  }
  const ink = Chart.paints(look)
  // dprint-ignore
  return { model, context, m, g, ink, rules, slots, total, moved, natural, gap, kMax, pMax, room, margin, fonts, head, top, fit, inner: room - 2 * margin }
}

/** Past eight slices: each labelled outside, its name over its figure, joined to its rim by a leader. */
const direct = (p: Prep): Placed => {
  const { m, g, slots, margin, inner, fonts, top } = p
  const measure = p.context.measure
  const [space, elbow] = [6 * g, 3 * g]
  const figure = (s: Slot) => `${p.model.showData === true ? `${s.value}  ` : ""}${s.percent}`
  const figures = Array.map(slots, (s) => measure({ text: figure(s), font: fonts.figure }))
  const need = (w: (s: Slot) => number) =>
    Number.ReducerMax.combineAll(Array.map(slots, (s, i) => Math.max(w(s), figures[i]?.width ?? 0)))
  const colMax = need((s) => measure({ text: s.slice.label, font: fonts.name }).width)
  const colMin = need((s) => Chart.widest(measure, fonts.name, s.slice.label))
  const col = Number.clamp((inner - 2 * space - (p.natural * p.kMax + 2 * p.pMax)) / 2, {
    minimum: colMin,
    maximum: colMax
  })
  const { d, frame } = p.fit(inner - 2 * (col + space))
  const [cx, cy0] = [margin + col + space + frame / 2, top + frame / 2]
  const labels = Array.map(slots, (s, i) => {
    const [mid, name] = [(s.from + s.to) / 2, measure({ text: s.slice.label, font: fonts.name, maxWidth: col })]
    const fig = figures[i] ?? name
    const y = cy0 - Math.cos(mid) * (frame / 2 + elbow) - m.type.body.line / 2
    return { s, mid, name, fig, right: mid < Math.PI, top: y, h: name.height + fig.height }
  })
  for (const right of [true, false]) {
    const side = Array.filter(labels, (l) => l.right === right).sort((a, b) => a.top - b.top)
    const tops = Chart.spread(Array.map(side, (l) => l.top), Array.map(side, (l) => l.h), g)
    Array.forEach(side, (l, i) => void (l.top = tops[i] ?? l.top))
  }
  const shift = Math.max(0, top - Math.min(top, Number.ReducerMin.combineAll(Array.map(labels, (l) => l.top))))
  const cy = cy0 + shift
  const marks = Array.flatMap(labels, (l) => {
    const [t, sign] = [l.top + shift, l.right ? 1 : -1]
    const [x, y, anchor] = [
      cx + sign * (frame / 2 + space),
      t + m.type.body.line / 2,
      l.right ? "start" : "end"
    ] as const
    const [rim, knee] = [at(cx, cy, (d / 2) * l.s.scale + l.s.pull, l.mid), at(cx, cy, frame / 2 + elbow, l.mid)]
    const leader = { stroke: "edge", strokeWidth: m.stroke.border }
    return [
      Chart.line(`${l.s.part}.leader`, "decoration", [...rim, ...knee, x - sign * g, y], leader, l.s.tags),
      Chart.text(`${l.s.part}.name`, l.name, fonts.name, { x, top: t, anchor }, l.s.tags),
      Chart.text(
        `${l.s.part}.figure`,
        l.fig,
        fonts.figure,
        { x, top: t + l.name.height, anchor, fill: "text2" },
        l.s.tags
      )
    ]
  })
  const bottom = Math.max(cy + frame / 2, Number.ReducerMax.combineAll(Array.map(labels, (l) => l.top + shift + l.h)))
  return { cx, cy, d, width: 2 * margin + frame + 2 * (col + space), bottom, marks }
}

/**
 * The pie's centre and the table's corner, by the side the table takes: a centred table sits in the ring's hole when it
 * fits there, else below, said.
 */
const tableAt = (
  p: Prep,
  side: NonNullable<Pie["legend"]>,
  [frame, d, pieGap]: readonly [number, number, number],
  [legendW, legendH]: readonly [number, number],
  problems: Array<Problem.Problem>
): readonly [cx: number, cy: number, lx: number, ly: number] => {
  const { margin, top } = p
  const block = Math.max(frame, legendH)
  const mid = margin + Math.max(frame, legendW) / 2
  let [cx, cy, lx, ly] = [mid, top + frame / 2, margin, top + frame + pieGap]
  if (side === "top") [cy, ly] = [top + legendH + pieGap + frame / 2, top]
  if (side === "left") {
    ;[cx, cy, ly] = [margin + legendW + pieGap + frame / 2, top + block / 2, top + (block - legendH) / 2]
  }
  if (side === "right") {
    ;[cx, cy, lx, ly] = [margin + frame / 2, top + block / 2, margin + frame + pieGap, top + (block - legendH) / 2]
  }
  if (side === "center") {
    const hole = (p.model.ring ?? 0) * d * Math.SQRT1_2
    const below = Problem.make("moved-label", "/legend", "the legend does not fit in the ring's hole; it is below")
    if (legendW <= hole && legendH <= hole) [lx, ly] = [cx - legendW / 2, cy - legendH / 2]
    else problems.push(below)
  }
  return [cx, cy, lx, ly]
}

/** A legend table beside or below: names wrap only when the room is narrower than the table, never in a word. */
const table = (p: Prep, problems: Array<Problem.Problem>): Placed => {
  const { model, m, g, slots, margin, inner, fonts } = p
  const measure = p.context.measure
  const direction = p.context.settings.direction
  const side = model.legend ?? (direction === "TB" || direction === "BT" ? "bottom" : "right")
  const beside = side === "left" || side === "right"
  const pieGap = p.gap("legend", 8 * g)
  const shares = Array.map(slots, (s) => measure({ text: s.percent, font: fonts.name }))
  const values = model.showData === true ? Array.map(slots, (s) => measure({ text: s.value, font: fonts.name })) : []
  const shareW = Math.max(0, Number.ReducerMax.combineAll(Array.map(shares, (b) => b.width)))
  const valueW = values.length > 0 ? Number.ReducerMax.combineAll(Array.map(values, (b) => b.width)) + 4 * g : 0
  const columns = 9 * g + valueW + shareW
  const nameRoom = (beside ? inner - ((p.natural * 2) / 3) * p.kMax - 2 * p.pMax - pieGap : inner) - columns
  // Names as written when they fit the room; else wrapped to it, never inside a word.
  let names = Array.map(slots, (s) => measure({ text: s.slice.label, font: fonts.name }))
  if (Array.some(names, (b) => b.width > nameRoom)) {
    const nameMax = Math.max(
      Chart.widest(measure, fonts.name, Array.join(Array.map(slots, (s) => s.slice.label), " ")),
      nameRoom
    )
    names = Array.map(slots, (s) => measure({ text: s.slice.label, font: fonts.name, maxWidth: nameMax }))
  }
  const legendW = Math.max(0, Number.ReducerMax.combineAll(Array.map(names, (b) => b.width))) + columns
  const { d, frame } = p.fit(beside ? inner - pieGap - legendW : inner)
  const width = 2 * margin + (beside ? frame + pieGap + legendW : Math.max(frame, legendW))
  if (width > p.room + 0.5 && model.legend !== undefined && beside) {
    const [fix, why] = [[{ op: "remove" as const, path: "/legend" }], `keeps the pie from fitting ${p.room} px`]
    problems.push(Problem.make("too-narrow", "/legend", `the legend at the ${side} ${why}`, { fix }))
  }
  const rowH = (i: number) => Math.max(names[i]?.height ?? 0, m.type.body.line) + 2 * g
  const legendH = Array.reduce(slots, 0, (h, _, i) => h + rowH(i)) - (slots.length > 0 ? 2 * g : 0)
  const [cx, cy, lx, ly] = tableAt(p, side, [frame, d, pieGap], [legendW, legendH], problems)
  let y = ly
  const marks = Array.flatMap(slots, (s, i) => {
    const [top, right] = [y, lx + legendW]
    y += rowH(i)
    const sw = { x: lx, y: top + (m.type.body.line - 3 * g) / 2, width: 3 * g, height: 3 * g }
    const cell = (id: string, box: Text.Box | undefined, x: number, anchor?: "end", fill?: string) =>
      box === undefined
        ? []
        : [Chart.text(`${s.part}.${id}`, box, fonts.name, { x, top, role: "legend", anchor, fill }, s.tags)]
    return [
      Chart.rect(`${s.part}.swatch`, "legend", sw, p.ink.outline(s.fill), s.tags, m.radius.bar),
      ...cell("name", names[i], lx + 5 * g),
      ...cell("value", values[i], right - shareW - 4 * g, "end"),
      ...cell("legend-share", shares[i], right, "end", "text2")
    ]
  })
  return { cx, cy, d, width, bottom: Math.max(cy + frame / 2, ly + legendH), marks }
}

/** The drawing's scene. */
const sceneOf = (model: Pie, context: Diagram.DrawEnv): Scene.Scene => {
  const p = prepare(model, context)
  const { m, g, slots, margin, head, ink } = p
  const problems: Array<Problem.Problem> = []
  const isDirect = slots.length > 8
  if (isDirect && model.legend !== undefined) {
    problems.push(Problem.make("moved-label", "/legend", "past eight slices each is labelled at its slice; no legend"))
  }
  const placed = isDirect ? direct(p) : table(p, problems)
  const { cx, cy } = placed
  // The wedges, a rim outline on light ones, and each share on its slice where it fits (with a legend).
  const [r, ring] = [placed.d / 2, model.ring ?? 0]
  const labelAt = model.labelAt ?? (ring > 0 ? (1 + ring) / 2 : 0.7)
  const font = D.fontOf(m, "caption", { weight: 600 })
  const [marks, shares, off]: [Array<Scene.Mark>, Array<Scene.Mark>, Array<string>] = [[], [], []]
  const palette: Record<string, Scene.Swatch> = {}
  if (p.total <= 0) {
    const paint = { fill: "none", stroke: "border", strokeWidth: m.stroke.border, dash: [4, 3] }
    marks.push(Chart.circle("empty", "decoration", [cx, cy, r], paint))
  }
  for (const s of Array.filter(slots, (s) => s.share > 0)) {
    const [mid, rs, to] = [(s.from + s.to) / 2, r * s.scale, Math.min(s.to, s.from + TAU - 1e-6)]
    const [sx, sy] = at(cx, cy, s.pull, mid)
    const paint = { fill: s.fill, stroke: "canvas", strokeWidth: m.stroke.edge }
    const label = `${s.slice.label}: ${s.value} (${s.percent})`
    const outline = wedge(sx, sy, rs, ring * r, s.from, to)
    marks.push({ _tag: "Path", id: s.part, role: "series", ...s.tags, outline, paint, label })
    // Every slice has its rim, drawn where the slice is under 3:1 on the canvas: a palette changes paint, not marks.
    const rim = Scene.cubicOutline([{
      points: Chart.arc(at(sx, sy, rs, s.from), sx, sy, rs, s.from, to),
      closed: false
    }])
    const edge = {
      fill: "none",
      stroke: ink.ratio(s.fill, "canvas") < 3 ? "edge" : "none",
      strokeWidth: m.stroke.border
    }
    marks.push(Chart.path(`${s.part}.rim`, "decoration", rim, edge, s.tags))
    if (isDirect) continue
    const box = context.measure({ text: s.percent, font })
    const [lx, ly] = [Math.sin(mid) * rs * labelAt, -Math.cos(mid) * rs * labelAt]
    const [token, swatch] = ink.onFill(s.fill)
    const fill = s.style.color ?? token
    if (swatch !== undefined && s.style.color === undefined) palette[token] = swatch
    const top = sy + ly - box.height / 2
    if (!inside(lx, ly, box.width + 2 * g, box.height, ring * r, rs, s.from, s.to)) {
      off.push(s.slice.label)
    } else shares.push(Chart.text(`${s.part}.share`, box, font, { x: sx + lx, top, anchor: "middle", fill }, s.tags))
  }
  if (off.length > 0) {
    const where = `${off.length === 1 ? "its slice" : "their slices"}; it is in the legend`
    problems.push(
      Problem.make("moved-label", "/slices", `the share of ${Array.join(off, ", ")} does not fit on ${where}`, {
        related: off
      })
    )
  }
  const all = Chart.applyNudges(
    [...marks, ...(head === undefined ? [] : [head.mark]), ...shares, ...placed.marks],
    p.moved,
    true
  )
  return Chart.finish({
    env: context,
    type: "pie",
    width: Math.max(placed.width, head === undefined ? 0 : head.box.width + 2 * margin),
    height: placed.bottom + margin,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: p.rules.problems,
    problems,
    points: { center: { x: cx, y: cy } },
    palette
  })
}

/** The drawing, given as a visual (contract C1, D1's pilot): its parts bound to their keys (`../flowchart/visual.ts`). */
export const drawing: Diagram.Drawing<Pie> = (model, context) => pictured(Kernel.done(sceneOf(model, context)), context)

/** Widest first: the legend beside the pie, then below it (the pie's rail). */
export const forms: ReadonlyArray<Fit.Form<Pie>> = [
  { name: "beside", settings: () => ({ direction: "LR" }), tight: false },
  { name: "below", settings: () => ({ direction: "TB" }), tight: false }
]

/** How its parts are keyed, which a page with no catalog cannot guess. */
const collections = [{ key: "slices", id: "label" }] as const

/** The Schema-free members: `Diagram.draw(drawable)` draws a pie; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Pie> = { name: "pie", drawing, forms, engines: [], lint, collections }
