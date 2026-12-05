/**
 * Radar, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * The axes a share of a turn apart, clockwise from the top, each a spoke to the rim with its name past the rim on the
 * side it points; the scale's rings behind, round or straight-sided (`graticule`), from `min` at the middle to `max`
 * at the rim; each curve a closed shape through its values, faintly filled, round through its corners on round rings.
 * The circle shrinks to its room, to 3/8 of its size at the least (2/3 with the legend beside it, so a narrow room
 * takes the legend below), and a name wraps between words to a quarter of the room: no name is dropped. A curve whose
 * values do not match the axes is not drawn and is said; a value past the scale is drawn at its end and said.
 *
 * Rules: `Size` sizes the circle (targets `radar`); `Gap` sets the room from the radar to its legend or title;
 * `Nudge` moves a part's marks. Forms, widest first: `beside` (the legend right of the circle) and `below`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/chart.ts"
import { escape } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type { Radar } from "./model.ts"

const [TAU, TENSION, REACH] = [Math.PI * 2, 0.17, 1.05]

const name = (item: { readonly id: string; readonly label?: string | undefined }) => item.label ?? item.id
const side = (u: number) => (u > 0.01 ? 1 : u < -0.01 ? -1 : 0)

/** The scale: `min` at the middle and `max` at the rim, the largest value when left out, kept above `min`. */
const scaleOf = (model: Radar) => {
  const [min, top] = [model.min ?? 0, model.max ?? Math.max(-Infinity, ...model.curves.flatMap((c) => c.values))]
  return { min, top, max: Number.isFinite(top) && top > min ? top : min + 1 }
}

/** A closed outline through the points: straight sides, or a Catmull-Rom curve through them (today's tension). */
const closed = (xy: ReadonlyArray<readonly [number, number]>, curved: boolean): Scene.Outline => {
  const p = (i: number) => xy[(i + xy.length) % xy.length] ?? [0, 0]
  const points = [...p(0)]
  xy.forEach((_, i) => {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = [p(i - 1), p(i), p(i + 1), p(i + 2)]
    if (!curved) return Scenes.line(points, x2, y2)
    points.push(x1 + (x2 - x0) * TENSION, y1 + (y2 - y0) * TENSION, x2 - (x3 - x1) * TENSION, y2 - (y3 - y1) * TENSION)
    points.push(x2, y2)
  })
  return { points, closed: true }
}

/** Alt text: the title, the kind, the scale and each curve's values by axis. */
export const describe = (model: Radar): string => {
  const { min, max } = scaleOf(model)
  const [n, k] = [model.curves.length, model.axes.length]
  const head = `${model.title === undefined ? "" : `${model.title}: `}a radar chart of ${n} curve${
    n === 1 ? "" : "s"
  } on ${k} ax${k === 1 ? "is" : "es"}, from ${Chart.formatNumber(min)} at the middle to ${
    Chart.formatNumber(max)
  } at the rim`
  const values = (c: Radar["curves"][number]) =>
    model.axes.map((a, i) => `${name(a)} ${Chart.formatNumber(c.values[i] ?? Number.NaN)}`).join(", ")
  return `${head}${n === 0 ? "" : `: ${model.curves.map((c) => `${name(c)}, ${values(c)}`).join("; ")}`}.`
}

export const lint: ReadonlyArray<Diagram.Lint<Radar>> = [
  (model) =>
    model.axes.length === 0 && model.curves.length === 0
      ? Chart.warn("radar/empty", "/axes", "the radar has no axes or curves to draw")
      : model.axes.length < 3 && model.curves.length > 0
      ? Chart.warn("radar/axes", "/axes", `the radar has ${model.axes.length} of the 3 axes a shape needs`)
      : [],
  (model) => {
    const { min, top } = scaleOf(model)
    const at = model.max === undefined ? "/min" : "/max"
    return Number.isFinite(top) && top <= min && model.curves.length > 0
      ? Chart.warn("radar/range", at, `the scale runs from ${min} to ${top}; it is drawn to ${min + 1}`)
      : []
  }
]

export const drawing: Diagram.Drawing<Radar> = (model, context) => {
  const { look, measure, settings } = context
  const [m, style, ink] = [look.metrics, Looks.styler(look, "radar"), Chart.paints(look)]
  const [g, em, n] = [m.space.grid, m.type.body.size, model.axes.length]
  const parts = [
    ...model.axes.map((a) => ({ collection: "axes", key: a.id, element: a })),
    ...model.curves.map((c) => ({ collection: "curves", key: c.id, element: c }))
  ]
  const rules = Chart.rules(settings, parts, "radar", ["Size", "Gap", "Nudge"])
  const size = rules.of("Size").findLast((r) => rules.targets(r.targets).includes("radar"))
  const natural = size === undefined
    ? Math.min(model.width ?? 320, model.height ?? 320)
    : rules.hold(size, size.width ?? size.height ?? 320, [8 * g, 1000 * g])
  for (const r of rules.of("Size")) {
    if (!rules.targets(r.targets).includes("radar")) rules.unmet(r, "a radar sizes its circle (targets: [\"radar\"])")
  }
  for (const r of rules.of("Gap")) {
    if (r.from !== "radar" || (r.to !== "legend" && r.to !== "title")) {
      rules.unmet(r, `a radar has gaps from the radar to its legend or title, not ${r.from} to ${r.to}`)
    }
  }
  const gap = (to: string, d: number) => {
    const r = rules.of("Gap").find((r) => r.from === "radar" && r.to === to)
    return r === undefined ? d : rules.hold(r, r.min, [0, 100 * g])
  }
  const moved = new Map<string, [number, number]>()
  for (const r of rules.of("Nudge")) {
    const by: [number, number] = [rules.hold(r, r.dx ?? 0, [-50, 50]) * em, rules.hold(r, r.dy ?? 0, [-50, 50]) * em]
    for (const k of rules.targets(r.targets)) moved.set(k, by)
  }
  const { min, max } = scaleOf(model)
  const base = ink.series(model.curves.map(() => "line"))
  const curves = model.curves.flatMap((c, i) => {
    const st = style("curves", c.id, c, "series")
    const [part, colour] = [`curves/${c.id}`, st.stroke ?? st.fill ?? base[i]?.colour ?? "accent"]
    return st.hidden === true
      ? []
      : [{ c, part, tags: { part, key: c.id, row: i }, colour, dash: st.dash ?? base[i]?.dash }]
  })
  const fonts = { title: Chart.fontOf(m, "title"), name: Chart.fontOf(m, "caption") }
  const items: Array<Chart.LegendItem> = model.legend === false
    ? []
    : curves.map((k) => {
      const paint = { fill: k.colour, ...(k.dash === undefined ? {} : { dash: k.dash }) }
      return { id: k.part, text: name(k.c), swatch: "box" as const, paint, ...k.tags }
    })
  const beside = items.length > 0 && settings.direction !== "TB" && settings.direction !== "BT"
  const legendW = Math.max(0, ...items.map((it) => measure({ text: it.text, font: fonts.name }).width)) + 5 * g
  const [lift, pad, legendGap] = [2 * g, 4 * g, gap("legend", 6 * g)]
  const wide = Math.max(0, ...model.axes.map((a) => measure({ text: name(a), font: fonts.name }).width))
  const naturalW = natural * REACH + 2 * (lift + wide) + 64 + (beside ? legendGap + legendW : 0)
  const { width: room, margin } = Chart.room(context, "radar", naturalW)
  const inner = room - 2 * margin
  const title = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font: fonts.title, maxWidth: inner })
  const top = margin + (title === undefined ? 0 : title.height + gap("title", 6 * g))
  const legendCol = beside ? Math.min(legendW, inner / 3) : 0
  const avail = inner - (beside ? legendCol + legendGap : 0)
  const names = model.axes.map((a, i) => {
    const [turn, text, part] = [(TAU * i) / n, name(a), `axes/${a.id}`]
    const box = measure({
      text,
      font: fonts.name,
      maxWidth: Math.max(Chart.widest(measure, fonts.name, text), avail / 4)
    })
    return { i, ux: Math.sin(turn), uy: -Math.cos(turn), box, part, tags: { part, key: a.id, row: i } }
  })
  // The largest share of its size at which the rim's margin and every name fit across: each side reaches
  // `fixed + grows * share`, and the two sides' reaches sum to at most the room.
  const reach = (way: 1 | -1) => [
    { fixed: pad, grows: natural / 2 },
    ...names.map((k) => ({
      fixed: way * k.ux * lift + ((1 + way * side(k.ux)) * k.box.width) / 2,
      grows: (way * k.ux * natural * REACH) / 2
    }))
  ]
  const lefts = reach(-1)
  const shares = reach(1).flatMap((a) =>
    lefts.flatMap((b) => (a.grows + b.grows > 0 ? [(avail - a.fixed - b.fixed) / (a.grows + b.grows)] : []))
  )
  const r = (natural / 2) * Math.max(beside ? 2 / 3 : 3 / 8, Math.min(1, ...shares))
  const at = r * REACH + lift
  const placed = names.map((k) => ({
    ...k,
    x: k.ux * at + (side(k.ux) * k.box.width) / 2,
    y: k.uy * at + (side(k.uy) * k.box.height) / 2
  }))
  const x0 = Math.min(-r - pad, ...placed.map((k) => k.x - k.box.width / 2))
  const x1 = Math.max(r + pad, ...placed.map((k) => k.x + k.box.width / 2))
  const y0 = Math.min(-r - pad, ...placed.map((k) => k.y - k.box.height / 2))
  const y1 = Math.max(r + pad, ...placed.map((k) => k.y + k.box.height / 2))
  const [cx, cy] = [margin - x0, top - y0]
  const corner = (
    i: number,
    d: number
  ): [number, number] => [cx + (names[i]?.ux ?? 0) * d, cy + (names[i]?.uy ?? 0) * d]
  const marks: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  if (title !== undefined) {
    marks.push(Chart.text("title", title, fonts.title, { x: margin, top: margin, role: "title" }))
  }
  const grid = { fill: "none", stroke: "grid", strokeWidth: m.stroke.grid }
  for (let t = 1; t <= (model.ticks ?? 5); t++) {
    const d = (r * t) / (model.ticks ?? 5)
    marks.push(
      model.graticule === "polygon" && n > 2
        ? Chart.path(`ring.${t}`, "grid", closed(names.map((k) => corner(k.i, d)), false), grid)
        : { _tag: "Ellipse", id: `ring.${t}`, role: "grid", cx, cy, rx: d, ry: d, paint: grid }
    )
  }
  for (const k of placed) {
    const spoke = { stroke: "border", strokeWidth: m.stroke.border }
    marks.push(Chart.line(`${k.part}.spoke`, "axis", [cx, cy, ...corner(k.i, r)], spoke, k.tags))
    const [s, top] = [side(k.ux), cy + k.y - k.box.height / 2]
    const [x, anchor] = s === 0
      ? [cx + k.x, "middle" as const]
      : [cx + k.ux * at, s > 0 ? "start" as const : "end" as const]
    marks.push(Chart.text(`${k.part}.name`, k.box, fonts.name, { x, top, anchor, fill: "text2" }, k.tags))
  }
  const past: Array<string> = []
  for (const k of curves) {
    const at = `/curves/${escape(k.c.id)}`
    if (k.c.values.length !== n || n === 0) {
      const fix = [{ op: "replace" as const, path: `${at}/values`, value: Chart.fitted(k.c.values, n, min) }]
      const message = `${name(k.c)} has ${k.c.values.length} values for ${n} axes; it is not drawn`
      problems.push(Chart.problem("omitted", at, message, n === 0 ? {} : { fix }))
      continue
    }
    const low = ink.worst(k.colour, "canvas")
    if (low.ratio < 3) {
      const message = `${name(k.c)} in ${k.colour} is ${low.ratio.toFixed(2)}:1 on the ${low.scheme} canvas`
      problems.push(Chart.problem("low-contrast", at, `${message}; a line needs 3:1`))
    }
    const xy = k.c.values.map((v, i) => {
      if (v < min || v > max) past.push(`${name(k.c)} ${name(model.axes[i] ?? { id: "" })} ${Chart.formatNumber(v)}`)
      return corner(i, (r * (Math.min(max, Math.max(min, v)) - min)) / (max - min))
    })
    const outline = closed(xy, model.graticule !== "polygon" && n > 2)
    const label = `${name(k.c)}: ${
      model.axes.map((a, i) => `${name(a)} ${Chart.formatNumber(k.c.values[i] ?? 0)}`).join(", ")
    }`
    const line = { fill: "none", stroke: k.colour, strokeWidth: m.stroke.edge, ...(k.dash ? { dash: k.dash } : {}) }
    marks.push(Chart.path(k.part, "series", outline, { fill: k.colour, opacity: 0.2 }, k.tags))
    marks.push({ ...Chart.path(`${k.part}.outline`, "series", outline, line, k.tags), label })
  }
  if (past.length > 0) {
    problems.push(Chart.problem("radar/range", "/curves", `past the scale, drawn at its end: ${past.join(", ")}`))
  }
  const legend = Chart.legend(
    items,
    { x: cx + x1 + legendGap, top: 0, maxWidth: beside ? legendCol : inner },
    m,
    measure
  )
  const [lx, ly] = beside
    ? [0, Math.max(top, cy - legend.height / 2)]
    : [margin - cx - x1 - legendGap, cy + y1 + legendGap]
  const all = [...marks, ...legend.marks.map((k) => Chart.move(k, lx, ly))].map((k) => {
    const by = moved.get(k.part ?? k.id)
    return by === undefined ? k : Chart.move(k, ...by)
  })
  const width = 2 * margin + x1 - x0 + (beside ? legendGap + legendCol : 0)
  return Run.done(Chart.finish({
    type: "radar",
    width: Math.max(width, title === undefined ? 0 : title.width + 2 * margin),
    height: Math.max(cy + y1, items.length > 0 ? ly + legend.height : 0) + margin,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems,
    points: { center: { x: cx, y: cy } }
  }))
}

/** Widest first: the legend beside the circle, then below it (the radar's rail). */
export const forms: ReadonlyArray<Fit.Form<Radar>> = [
  { name: "beside", settings: () => ({ direction: "LR" }), tight: false },
  { name: "below", settings: () => ({ direction: "TB" }), tight: false }
]

/** The Schema-free members: `Diagram.draw(drawable)` draws a radar; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Radar> = { name: "radar", drawing, forms, engines: [], lint }
