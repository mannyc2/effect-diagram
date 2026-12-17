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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import { MIN, type Radar, SIZE, TICKS } from "./model.ts"

const TAU = Math.PI * 2
const TENSION = 0.17
const REACH = 1.05

const name = (item: { readonly id: string; readonly label?: string | undefined }) => item.label ?? item.id
const side = (u: number) => (u > 0.01 ? 1 : u < -0.01 ? -1 : 0)

/** The scale: `min` at the middle and `max` at the rim, the largest value when left out, kept above `min`. */
const scaleOf = (model: Radar) => {
  const min = model.min ?? MIN
  const top = model.max ??
    Math.max(-Infinity, Number.ReducerMax.combineAll(Array.flatMap(model.curves, (c) => c.values)))
  return { min, top, max: globalThis.Number.isFinite(top) && top > min ? top : min + 1 }
}

/** A closed outline through the points: straight sides, or a Catmull-Rom curve through them (today's tension). */
const closed = (xy: ReadonlyArray<readonly [number, number]>, curved: boolean): Scene.Outline => {
  const p = (i: number) => xy[(i + xy.length) % xy.length] ?? [0, 0]
  const points = [...p(0)]
  Array.forEach(xy, (_, i) => {
    const [x0, y0] = p(i - 1)
    const [x1, y1] = p(i)
    const [x2, y2] = p(i + 1)
    const [x3, y3] = p(i + 2)
    if (!curved) return void D.lines(points, x2, y2)
    points.push(x1 + (x2 - x0) * TENSION, y1 + (y2 - y0) * TENSION, x2 - (x3 - x1) * TENSION, y2 - (y3 - y1) * TENSION)
    points.push(x2, y2)
  })
  return Scene.cubicOutline([{ points, closed: true }])
}

/** Alt text: the title, the kind, the scale and each curve's values by axis. */
export const describe = (model: Radar): string => {
  const { min, max } = scaleOf(model)
  const values = (c: Radar["curves"][number]) =>
    Array.join(
      Array.map(model.axes, (a, i) => `${name(a)} ${Chart.formatNumber(c.values[i] ?? globalThis.Number.NaN)}`),
      ", "
    )
  return D.says({
    title: model.title,
    kind: "radar chart",
    counts: [[model.curves.length, "curve", "curves"], [model.axes.length, "axis", "axes"]],
    detail: `, from ${Chart.formatNumber(min)} at the middle to ${Chart.formatNumber(max)} at the rim`,
    items: Array.map(model.curves, (c) => `${name(c)}, ${values(c)}`),
    most: Infinity
  })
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
    return globalThis.Number.isFinite(top) && top <= min && model.curves.length > 0
      ? Chart.warn("radar/range", at, `the scale runs from ${min} to ${top}; it is drawn to ${min + 1}`)
      : []
  }
]

/**
 * The circle's natural size: a `Size` rule's, held to 8 to 1,000 grid, else the smaller of the author's width and
 * height (`SIZE` px when left out).
 */
const naturalOf = (model: Radar, rules: Chart.Rules, g: number): number => {
  const size = Chart.sizeRule(rules, "radar", "a radar sizes its circle (targets: [\"radar\"])")
  return size === undefined
    ? Math.min(model.width ?? SIZE, model.height ?? SIZE)
    : rules.hold(size, size.width ?? size.height ?? SIZE, [8 * g, 1000 * g])
}

/** A radar's gaps run from the radar to its legend or title; any other is unmet. */
const checkGaps = (rules: Chart.Rules) => {
  for (const r of rules.of("Gap")) {
    if (r.from !== "radar" || (r.to !== "legend" && r.to !== "title")) {
      rules.unmet(r, `a radar has gaps from the radar to its legend or title, not ${r.from} to ${r.to}`)
    }
  }
}

/** The curves a look rule leaves shown, each with its part, its tags, its colour and its dash. */
const shownCurves = (model: Radar, context: Diagram.DrawEnv, ink: ReturnType<typeof Chart.paints>) => {
  const base = ink.series(Array.map(model.curves, () => "line"))
  return Array.flatMap(model.curves, (c, i) => {
    const part = `curves/${c.id}`
    const st = context.style(part, "series")
    const colour = Chart.colourOf("line", st, undefined, base[i]?.colour)
    return st.hidden === true
      ? []
      : [{ c, part, tags: { part, key: c.id, row: i }, colour, dash: st.dash ?? base[i]?.dash }]
  })
}

/** The graticule: `ticks` rings (`TICKS` when left out), circles or, past two axes, polygons through the spokes. */
const ringMarks = (
  model: Radar,
  [cx, cy, r]: readonly [number, number, number],
  ring: (d: number) => ReadonlyArray<readonly [number, number]>,
  strokeWidth: number
): Array<Scene.Mark> => {
  const grid = { fill: "none", stroke: "grid", strokeWidth }
  const marks: Array<Scene.Mark> = []
  for (let t = 1; t <= (model.ticks ?? TICKS); t++) {
    const d = (r * t) / (model.ticks ?? TICKS)
    marks.push(
      model.graticule === "polygon" && model.axes.length > 2
        ? Chart.path(`ring.${t}`, "grid", closed(ring(d), false), grid)
        : Chart.circle(`ring.${t}`, "grid", [cx, cy, d], grid)
    )
  }
  return marks
}

/**
 * Each shown curve's fill and outline through its values, clamped to the scale (a value past it said). A curve with a
 * value for each axis is drawn, else said; a line under 3:1 on the canvas is said.
 */
const curveMarks = (
  model: Radar,
  shown: ReturnType<typeof shownCurves>,
  o: {
    readonly scale: { readonly min: number; readonly max: number }
    readonly r: number
    readonly corner: (i: number, d: number) => [number, number]
    readonly edge: number
    readonly ink: ReturnType<typeof Chart.paints>
  },
  problems: Array<Problem.Problem>
): Array<Scene.Mark> => {
  const n = model.axes.length
  const { min, max } = o.scale
  const marks: Array<Scene.Mark> = []
  const past: Array<string> = []
  for (const k of shown) {
    const at = `/curves/${JsonPointer.escapeToken(k.c.id)}`
    if (k.c.values.length !== n || n === 0) {
      const fix = [{ op: "replace" as const, path: `${at}/values`, value: Chart.fitted(k.c.values, n, min) }]
      const message = `${name(k.c)} has ${k.c.values.length} values for ${n} axes; it is not drawn`
      problems.push(Problem.make("omitted", at, message, n === 0 ? {} : { fix }))
      continue
    }
    const low = o.ink.worst(k.colour, "canvas")
    if (low.ratio < 3) {
      const message = `${name(k.c)} in ${k.colour} is ${low.ratio.toFixed(2)}:1 on the ${low.scheme} canvas`
      problems.push(Problem.make("low-contrast", at, `${message}; a line needs 3:1`))
    }
    const xy = Array.map(k.c.values, (v, i) => {
      if (!Number.between(v, { minimum: min, maximum: max })) {
        past.push(`${name(k.c)} ${name(model.axes[i] ?? { id: "" })} ${Chart.formatNumber(v)}`)
      }
      return o.corner(i, (o.r * (Number.clamp(v, { minimum: min, maximum: max }) - min)) / (max - min))
    })
    const outline = closed(xy, model.graticule !== "polygon" && n > 2)
    const label = `${name(k.c)}: ${
      Array.join(Array.map(model.axes, (a, i) => `${name(a)} ${Chart.formatNumber(k.c.values[i] ?? 0)}`), ", ")
    }`
    const line = { fill: "none", stroke: k.colour, strokeWidth: o.edge, ...(k.dash ? { dash: k.dash } : {}) }
    marks.push(Chart.path(k.part, "series", outline, { fill: k.colour, opacity: 0.1 }, k.tags))
    marks.push({ ...Chart.path(`${k.part}.outline`, "series", outline, line, k.tags), label })
  }
  if (past.length > 0) {
    problems.push(Problem.make("radar/range", "/curves", `past the scale, drawn at its end: ${Array.join(past, ", ")}`))
  }
  return marks
}

export const drawing: Diagram.Drawing<Radar> = (model, context) => {
  const { look, measure, settings } = context
  const m = look.metrics
  const ink = Chart.paints(look)
  const g = m.space.grid
  const em = m.type.body.size
  const n = model.axes.length
  const parts = [
    ...Array.map(model.axes, (a) => ({ collection: "axes", key: a.id, element: a })),
    ...Array.map(model.curves, (c) => ({ collection: "curves", key: c.id, element: c }))
  ]
  const rules = Chart.rules(settings, parts, "radar", ["Size", "Gap", "Nudge"])
  const natural = naturalOf(model, rules, g)
  checkGaps(rules)
  const gap = (to: string, d: number) => Chart.gapOf(rules, "radar", to, d, 100 * g)
  const moved = Chart.nudges(rules, em)
  const { min, max } = scaleOf(model)
  const curves = shownCurves(model, context, ink)
  const nameFont = D.fontOf(m, "caption")
  const items: Array<Chart.LegendItem> = model.legend === false
    ? []
    : Array.map(curves, (k) => {
      const paint = { fill: k.colour, ...(k.dash === undefined ? {} : { dash: k.dash }) }
      return { id: k.part, text: name(k.c), swatch: "box" as const, paint, ...k.tags }
    })
  const beside = items.length > 0 && settings.direction !== "TB" && settings.direction !== "BT"
  const legendW = Math.max(
    0,
    Number.ReducerMax.combineAll(Array.map(items, (it) => measure({ text: it.text, font: nameFont }).width))
  ) + 5 * g
  const lift = 2 * g
  const pad = 4 * g
  const legendGap = gap("legend", 6 * g)
  const wide = Math.max(
    0,
    Number.ReducerMax.combineAll(Array.map(model.axes, (a) => measure({ text: name(a), font: nameFont }).width))
  )
  const naturalW = natural * REACH + 2 * (lift + wide) + 64 + (beside ? legendGap + legendW : 0)
  const { width: room, margin } = Chart.room(context, "radar", naturalW)
  const inner = room - 2 * margin
  const head = D.heading(measure, m, model.title, margin, inner, 0)
  const top = margin + (head === undefined ? 0 : head.box.height + gap("title", 6 * g))
  const legendCol = beside ? Math.min(legendW, inner / 3) : 0
  const avail = inner - (beside ? legendCol + legendGap : 0)
  const names = Array.map(model.axes, (a, i) => {
    const turn = (TAU * i) / n
    const text = name(a)
    const part = `axes/${a.id}`
    const box = measure({
      text,
      font: nameFont,
      maxWidth: Math.max(Chart.widest(measure, nameFont, text), avail / 4)
    })
    return { i, ux: Math.sin(turn), uy: -Math.cos(turn), box, part, tags: { part, key: a.id, row: i } }
  })
  // The largest share of its size at which the rim's margin and every name fit across: each side reaches
  // `fixed + grows * share`, and the two sides' reaches sum to at most the room.
  const reach = (way: 1 | -1) => [
    { fixed: pad, grows: natural / 2 },
    ...Array.map(names, (k) => ({
      fixed: way * k.ux * lift + ((1 + way * side(k.ux)) * k.box.width) / 2,
      grows: (way * k.ux * natural * REACH) / 2
    }))
  ]
  const lefts = reach(-1)
  const shares = Array.flatMap(
    reach(1),
    (a) =>
      Array.flatMap(lefts, (b) => (a.grows + b.grows > 0 ? [(avail - a.fixed - b.fixed) / (a.grows + b.grows)] : []))
  )
  const r = (natural / 2) *
    Number.clamp(Number.ReducerMin.combineAll(shares), { minimum: beside ? 2 / 3 : 3 / 8, maximum: 1 })
  const at = r * REACH + lift
  const placed = Array.map(names, (k) => ({
    ...k,
    x: k.ux * at + (side(k.ux) * k.box.width) / 2,
    y: k.uy * at + (side(k.uy) * k.box.height) / 2
  }))
  const x0 = Math.min(-r - pad, Number.ReducerMin.combineAll(Array.map(placed, (k) => k.x - k.box.width / 2)))
  const x1 = Math.max(r + pad, Number.ReducerMax.combineAll(Array.map(placed, (k) => k.x + k.box.width / 2)))
  const y0 = Math.min(-r - pad, Number.ReducerMin.combineAll(Array.map(placed, (k) => k.y - k.box.height / 2)))
  const y1 = Math.max(r + pad, Number.ReducerMax.combineAll(Array.map(placed, (k) => k.y + k.box.height / 2)))
  const cx = margin - x0
  const cy = top - y0
  const corner = (
    i: number,
    d: number
  ): [number, number] => [cx + (names[i]?.ux ?? 0) * d, cy + (names[i]?.uy ?? 0) * d]
  const marks: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  if (head !== undefined) marks.push(head.mark)
  marks.push(...ringMarks(model, [cx, cy, r], (d) => Array.map(names, (k) => corner(k.i, d)), m.stroke.grid))
  // Each axis: its spoke to the rim, and its name past it, anchored away from the middle.
  marks.push(...Array.flatMap(placed, (k) => {
    const spoke = { stroke: "border", strokeWidth: m.stroke.border }
    const s = side(k.ux)
    const top = cy + k.y - k.box.height / 2
    const [x, anchor] = s === 0
      ? [cx + k.x, "middle" as const]
      : [cx + k.ux * at, s > 0 ? "start" as const : "end" as const]
    return [
      Chart.line(`${k.part}.spoke`, "axis", [cx, cy, ...corner(k.i, r)], spoke, k.tags),
      Chart.text(`${k.part}.name`, k.box, nameFont, { x, top, anchor, fill: "text2" }, k.tags)
    ]
  }))
  const scale = { min, max }
  marks.push(...curveMarks(model, curves, { scale, r, corner, edge: m.stroke.edge, ink }, problems))
  const legend = Chart.legend(
    items,
    { x: cx + x1 + legendGap, top: 0, maxWidth: beside ? legendCol : inner },
    m,
    measure
  )
  const [lx, ly] = beside
    ? [0, Math.max(top, cy - legend.height / 2)]
    : [margin - cx - x1 - legendGap, cy + y1 + legendGap]
  const all = Array.map(
    Chart.applyNudges([...marks, ...Array.map(legend.marks, (k) => Scene.move(k, { x: lx, y: ly }))], moved, true),
    (k) => {
      const op = context.style(k.part, k.role).opacity
      return op === undefined ? k : { ...k, paint: { ...k.paint, opacity: (k.paint?.opacity ?? 1) * op } }
    }
  )
  const width = 2 * margin + x1 - x0 + (beside ? legendGap + legendCol : 0)
  return Kernel.done(Chart.finish({
    env: context,
    type: "radar",
    width: Math.max(width, head === undefined ? 0 : head.box.width + 2 * margin),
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
export const drawable: Diagram.Drawable<Radar> = {
  name: "radar",
  describe,
  drawing,
  forms,
  engines: [],
  lint,
  draws: ["opacity"]
}
