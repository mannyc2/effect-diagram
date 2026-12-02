/**
 * XY chart, part 2 of 4: the drawing, its checks and forms. Type-only imports of the model: no Schema here.
 *
 * Bars in the accent first, lines only in colours that pass 3:1 on the canvas, light fills outlined, grid lines
 * that identify nothing, values and point labels on canvas halos where they cross grid lines, and a legend that
 * wraps. A line over bars runs on a canvas casing. Forms, widest first: `columns` (the chart as written), `compact`
 * (a line per category, label and value on it) and `rows` (a label row above each bar); a chart has no tight
 * variant (s4-9b).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/chart.ts"
import { escape } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import * as Run from "../../internal/run.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import { type Label, layout } from "./layout.ts"
import type { XyChart } from "./model.ts"

/** A warning at `at`, with the fix that replaces what is there by `value` when there is one. */
const warn = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  value?: Problem.Problem["expected"]
): Array<Problem.Problem> => [
  {
    code,
    severity: "warning",
    at,
    message,
    ...(value === undefined ? {} : { fix: [{ op: "replace", path: at, value }] })
  }
]
/** A list cut or padded to `n`. */
const fitted = <A>(
  list: ReadonlyArray<A>,
  n: number,
  fill: A
) => [...list.slice(0, n), ...Array<A>(Math.max(0, n - list.length)).fill(fill)]

export const lint: ReadonlyArray<Diagram.Lint<XyChart>> = [
  (model) => (model.series.length === 0 ? warn("xychart/no-series", "/series", "the chart has no bar or line") : []),
  (model) => (model.rows.length === 0 ? warn("xychart/no-rows", "/rows", "the chart has no rows to draw") : []),
  (model) =>
    model.rows.flatMap((row) => {
      const [n, at, [v, notes]] = [model.series.length, `/rows/${escape(row.label)}`, [row.values, row.notes]]
      const past = v.length > n ? `${v.slice(n).join(", ")} are not drawn` : "the rest are drawn as gaps"
      return [
        ...(v.length === n
          ? []
          : warn(
            "xychart/values",
            `${at}/values`,
            `${row.label} has ${v.length} values for ${n} series: ${past}`,
            fitted(v, n, null)
          )),
        ...(notes === undefined || notes.length === n
          ? []
          : warn(
            "xychart/notes",
            `${at}/notes`,
            `${row.label} has ${notes.length} notes for ${n} series`,
            fitted(notes, n, "")
          ))
      ]
    }),
  (model) =>
    (["x", "y"] as const).flatMap((name) => {
      const axis = model[name]
      if (axis?.min === undefined && axis?.max === undefined) return []
      if (axis.min === undefined || axis.max === undefined) {
        const then = name === "x" ? "it is drawn as categories" : "the data sets the range"
        return warn("xychart/axis", `/${name}`, `the ${name} axis has one end and not the other; ${then}`)
      }
      const message = `the ${name} axis runs from ${axis.min} to ${axis.max}: its min must be below its max`
      return axis.min < axis.max
        ? []
        : warn("xychart/axis", `/${name}`, message, { ...axis, min: axis.max, max: axis.min })
    })
]

/** Alt text: the title, the series by kind, the first categories and the value axis. */
export const describe = (model: XyChart): string => {
  const bars = model.series.filter((s) => s.kind === "bar").length
  const lines = model.series.length - bars
  const kinds = [bars > 0 ? `${bars} bar series` : "", lines > 0 ? `${lines} line series` : ""]
    .filter((s) => s !== "").join(" and ") || "no series"
  const first = model.rows.slice(0, 5).map((r) => r.label).join(", ")
  const over = model.rows.length === 0
    ? ""
    : ` over ${model.rows.length} categories (${first}${model.rows.length > 5 ? ", ..." : ""})`
  const up = model.y?.title === undefined ? "" : `, ${model.y.title} up`
  return `${model.title === undefined ? "" : `${model.title}: `}a chart of ${kinds}${over}${up}.`
}

export const drawing: Diagram.Drawing<XyChart> = (model, context) => {
  const { look, measure } = context
  const [m, ink, style] = [look.metrics, Chart.paints(look), Looks.styler(look, "xychart")]
  const g = m.space.grid
  const placed = layout(model, context)
  const problems: Array<Problem.Problem> = [...placed.problems]
  const marks: Array<Scene.Mark> = []
  const keys = model.series.map((s, i) => s.id ?? `#${i}`)
  const keyOf = (i: number) => keys[i] ?? `#${i}`
  const base = ink.series(model.series.map((s) => s.kind))
  const colours = model.series.map((s, i) => {
    const st = style("series", keyOf(i), s, "series")
    const colour = (s.kind === "bar" ? st.fill ?? st.stroke : st.stroke ?? st.fill) ?? base[i]?.colour ?? "accent"
    const low = ink.worst(colour, "canvas")
    if (s.kind === "line" && low.ratio < 3) {
      const message = `line ${s.title ?? keyOf(i)} in ${colour} is ${
        low.ratio.toFixed(2)
      }:1 on the ${low.scheme} canvas`
      problems.push(Chart.problem("low-contrast", `/series/${i}`, `${message}; a line needs 3:1`))
    }
    return { colour, dash: st.dash ?? base[i]?.dash, opacity: st.opacity }
  })
  const rowOf = (r: number, s?: number): Chart.Tags => {
    const key = model.rows[r]?.label ?? ""
    return { part: `rows/${key}`, key, row: r, ...(s === undefined ? {} : { parts: [`series/${keyOf(s)}`] }) }
  }
  const idOf = (r: number) => `rows/${model.rows[r]?.label ?? ""}`
  const text = (l: Label, id: string, role: Scene.Role, fill: string, t?: Chart.Tags) =>
    Chart.text(id, l.box, l.font, { x: l.x, top: l.top, anchor: l.anchor, role, fill }, t)
  if (placed.title !== undefined) marks.push(text(placed.title, "title", "title", "text"))
  if (placed.legend !== undefined) {
    const items = model.series.flatMap((s, i): Array<Chart.LegendItem> => {
      const [c, key] = [colours[i], keyOf(i)]
      if (s.title === undefined || s.title === "" || c === undefined) return []
      const paint = s.kind === "bar"
        ? ink.outline(c.colour)
        : { stroke: c.colour, ...(c.dash === undefined ? {} : { dash: c.dash }) }
      return [{
        id: `series/${key}`,
        part: `series/${key}`,
        key,
        text: s.title,
        swatch: s.kind === "bar" ? "box" : "line",
        paint
      }]
    })
    marks.push(...Chart.legend(items, placed.legend, m, measure).marks)
  }
  if (placed.valueTitle !== undefined) marks.push(text(placed.valueTitle, "axis.value.title", "axis", "text2"))
  if (placed.categoryTitle !== undefined) marks.push(text(placed.categoryTitle, "axis.category.title", "axis", "text2"))
  placed.ticks.forEach((t, i) => {
    marks.push(Chart.line(`grid.${i}`, "grid", t.line, { stroke: "grid", strokeWidth: m.stroke.grid }))
    marks.push(text(t, `axis.${i}`, "axis", "text2"))
  })
  marks.push(Chart.line("axis.base", "axis", placed.baseline, { stroke: "border", strokeWidth: m.stroke.border }))
  const paintOf = (r: number, s: number, kind: "bar" | "line"): Scene.Paint => {
    const row = model.rows[r]
    const st = style("rows", row?.label ?? "", row, "series")
    const colour = (kind === "bar" ? st.fill : st.stroke ?? st.fill) ?? colours[s]?.colour ?? "accent"
    const opacity = st.opacity ?? colours[s]?.opacity
    return { ...ink.outline(colour), ...(opacity === undefined ? {} : { opacity }) }
  }
  for (const b of placed.bars) {
    const radius = Math.min(m.radius.bar, b.width / 2, b.height / 2)
    marks.push(
      Chart.rect(
        `${idOf(b.row)}.${keyOf(b.series)}`,
        "series",
        b,
        paintOf(b.row, b.series, "bar"),
        rowOf(b.row, b.series),
        radius
      )
    )
  }
  for (const ln of placed.lines) {
    const [key, c] = [keyOf(ln.series), colours[ln.series]]
    const tags = { part: `series/${key}`, key }
    const runs: Array<Array<number>> = [[]]
    for (const pt of ln.points) {
      if (pt === null) runs.push([])
      else runs[runs.length - 1]?.push(pt[0], pt[1])
    }
    runs.filter((run) => run.length >= 4).forEach((run, k) => {
      const id = k === 0 ? `series/${key}` : `series/${key}.${k}`
      // A line that crosses bars runs on a canvas casing, so its neighbour is the canvas, never a bar's colour.
      if (placed.bars.length > 0) {
        const casing = { fill: "none", stroke: "canvas", strokeWidth: m.stroke.emphasis + 2 * m.stroke.border }
        marks.push(Chart.line(`${id}.casing`, "series", run, casing, tags))
      }
      const paint = {
        fill: "none",
        stroke: c?.colour ?? "accent",
        strokeWidth: m.stroke.emphasis,
        ...(c?.dash === undefined ? {} : { dash: c.dash }),
        ...(c?.opacity === undefined ? {} : { opacity: c.opacity })
      }
      marks.push(Chart.line(id, "series", run, paint, tags))
    })
  }
  for (const d of placed.dots) {
    const paint = {
      fill: paintOf(d.row, d.series, "line").fill ?? "accent",
      stroke: "canvas",
      strokeWidth: m.stroke.border
    }
    const [rx, ry] = [d.width / 2, d.height / 2]
    const id = `${idOf(d.row)}.${keyOf(d.series)}`
    marks.push({
      _tag: "Ellipse",
      id,
      role: "series",
      ...rowOf(d.row, d.series),
      cx: d.x + rx,
      cy: d.y + ry,
      rx,
      ry,
      paint
    })
  }
  for (const t of placed.ticksOf) {
    const paint = { fill: paintOf(t.row, t.series, "line").fill ?? "accent" }
    marks.push(Chart.rect(`${idOf(t.row)}.${keyOf(t.series)}`, "series", t, paint, rowOf(t.row, t.series)))
  }
  placed.categories.forEach((c, i) => {
    if (c.row < 0) return void marks.push(text(c, `axis.category.${i}`, "axis", "text2"))
    const id = `${idOf(c.row)}.label`
    const left = c.anchor === "start" ? c.x : c.anchor === "end" ? c.x - c.box.width : c.x - c.box.width / 2
    if (c.halo === true) marks.push(Chart.halo(`${id}.halo`, { ...c.box, x: left, y: c.top }, g / 2, rowOf(c.row)))
    marks.push(text(c, id, "label", placed.vertical ? "text2" : "text", rowOf(c.row)))
  })
  for (const v of placed.values) {
    const first = v.pieces[0]
    if (first === undefined) continue
    const id = `${idOf(v.row)}.${keyOf(first.series)}.value`
    const total = v.pieces.reduce((w, q, k) => w + q.box.width + (k === 0 ? 0 : g), 0)
    const h = Math.max(...v.pieces.map((q) => q.box.height))
    let x = v.anchor === "start" ? v.x : v.anchor === "end" ? v.x - total : v.x - total / 2
    if (v.halo) marks.push(Chart.halo(`${id}.halo`, { x, y: v.top, width: total, height: h }, g / 2, rowOf(v.row)))
    v.pieces.forEach((q, k) => {
      const at = { x, top: v.top + (h - q.box.height) / 2, fill: k === 0 ? "text" : "text2" }
      marks.push(Chart.text(k === 0 ? id : `${id}.${k}`, q.box, q.font, at, rowOf(v.row)))
      x += q.box.width + g
    })
  }
  for (const n of placed.notes) {
    const id = `${idOf(n.row)}.${keyOf(n.series)}.note`
    const halo = { x: n.x - n.box.width / 2, y: n.top, width: n.box.width, height: n.box.height }
    marks.push(Chart.halo(`${id}.halo`, halo, g / 2, rowOf(n.row)), text(n, id, "label", "text2", rowOf(n.row)))
  }
  for (const n of placed.footnotes) {
    marks.push(text(n, `${idOf(n.row)}.${keyOf(n.series)}.note`, "note", "text2", rowOf(n.row)))
  }
  // Nudges move what they name (a row's marks, a series' line, the title) by ems.
  const em = m.type.body.size
  const moved = new Map<string, [number, number]>()
  for (const r of placed.rules.of("Nudge")) {
    const by: [number, number] = [
      placed.rules.hold(r, r.dx ?? 0, [-50, 50]) * em,
      placed.rules.hold(r, r.dy ?? 0, [-50, 50]) * em
    ]
    for (const k of placed.rules.targets(r.targets)) moved.set(k, by)
  }
  const all = moved.size === 0 ? marks : marks.map((k) => {
    const by = moved.get(k.part ?? k.id)
    return by === undefined ? k : Chart.move(k, ...by)
  })
  // A series with no value to draw, or a row with none on a numeric axis, is said rather than lost.
  const drawn = new Set<string | undefined>()
  for (const k of all) {
    drawn.add(k.part)
    for (const q of k.parts ?? []) drawn.add(q)
  }
  model.series.forEach((s, i) => {
    const key = keyOf(i)
    if (drawn.has(`series/${key}`)) return
    problems.push(
      Chart.problem("omitted", `/series/${escape(key)}`, `the ${s.kind} series ${s.title ?? key} has no value to draw`)
    )
  })
  for (const row of model.rows) {
    if (drawn.has(`rows/${row.label}`)) continue
    problems.push(Chart.problem("omitted", `/rows/${escape(row.label)}`, `${row.label} has no value to draw`))
  }
  return Run.done(Chart.finish({
    type: "xychart",
    width: placed.width,
    height: placed.height,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: placed.rules.problems,
    problems
  }))
}

/** Widest first: the chart as written, then a line per category, then the rail: a label row above each bar (r11). */
export const forms: ReadonlyArray<Fit.Form<XyChart>> = [
  { name: "columns", settings: () => ({ engine: "columns" }), tight: false },
  { name: "compact", settings: () => ({ engine: "compact" }), tight: false },
  { name: "rows", settings: () => ({ engine: "rows" }), tight: false }
]

/** The Schema-free members: `Diagram.draw(drawable)` draws an XY chart; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<XyChart> = { name: "xychart", drawing, forms, engines: [], lint }
