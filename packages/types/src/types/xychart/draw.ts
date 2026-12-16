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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import { says } from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import { type Label, layout, type Placed } from "./layout.ts"
import type { XyChart } from "./model.ts"

export const lint: ReadonlyArray<Diagram.Lint<XyChart>> = [
  (
    model
  ) => (model.series.length === 0 ? Chart.warn("xychart/no-series", "/series", "the chart has no bar or line") : []),
  (model) => (model.rows.length === 0 ? Chart.warn("xychart/no-rows", "/rows", "the chart has no rows to draw") : []),
  (model) =>
    Array.flatMap(model.rows, (row) => {
      const n = model.series.length
      const at = `/rows/${JsonPointer.escapeToken(row.label)}`
      const v = row.values
      const notes = row.notes
      const past = v.length > n
        ? `${Array.join(Array.map(v.slice(n), (x) => (x === null ? "" : String(x))), ", ")} are not drawn`
        : "the rest are drawn as gaps"
      return [
        ...(v.length === n
          ? []
          : Chart.warn(
            "xychart/values",
            `${at}/values`,
            `${row.label} has ${v.length} values for ${n} series: ${past}`,
            Chart.fitted(v, n, null)
          )),
        ...(notes === undefined || notes.length === n
          ? []
          : Chart.warn(
            "xychart/notes",
            `${at}/notes`,
            `${row.label} has ${notes.length} notes for ${n} series`,
            Chart.fitted(notes, n, "")
          ))
      ]
    }),
  (model) =>
    Array.flatMap(["x", "y"] as const, (name) => {
      const axis = model[name]
      if (axis?.min === undefined && axis?.max === undefined) return []
      if (axis.min === undefined || axis.max === undefined) {
        const then = name === "x" ? "it is drawn as categories" : "the data sets the range"
        return Chart.warn("xychart/axis", `/${name}`, `the ${name} axis has one end and not the other; ${then}`)
      }
      const message = `the ${name} axis runs from ${axis.min} to ${axis.max}: its min must be below its max`
      return axis.min < axis.max
        ? []
        : Chart.warn("xychart/axis", `/${name}`, message, { ...axis, min: axis.max, max: axis.min })
    })
]

/** Alt text: the title, the series by kind, the first categories and the value axis. */
export const describe = (model: XyChart): string => {
  const bars = Array.countBy(model.series, (s) => s.kind === "bar")
  const lines = model.series.length - bars
  const counts = [
    ...(bars > 0 ? [[bars, "bar series", "bar series"] as const] : []),
    ...(lines > 0 ? [[lines, "line series", "line series"] as const] : [])
  ]
  const up = model.y?.title === undefined ? "" : `, ${model.y.title} up`
  return says({
    title: model.title,
    kind: "chart",
    counts,
    within: model.rows.length === 0 ? undefined : [model.rows.length, "category", "categories"],
    detail: `${counts.length === 0 ? " of no series" : ""}${up}`,
    items: Array.map(model.rows, (r) => r.label)
  })
}

type SeriesColour = { colour: string; dash?: ReadonlyArray<number> | undefined; opacity?: number | undefined }
type Ctx = {
  model: XyChart
  placed: Placed
  m: Diagram.DrawEnv["look"]["metrics"]
  ink: Chart.Paints
  style: Look.Styles
  keyOf: (i: number) => string
  idOf: (r: number) => string
  rowOf: (r: number, s?: number) => Chart.Tags
  marks: Array<Scene.Mark>
  problems: Array<Problem.Problem>
}

const labelMark = (l: Label, id: string, role: Scene.Role, fill: string, t?: Chart.Tags) =>
  Chart.text(id, l.box, l.font, { x: l.x, top: l.top, anchor: l.anchor, role, fill }, t)

const seriesColours = ({ model, keyOf, ink, style, problems }: Ctx): Array<SeriesColour> => {
  const base = ink.series(Array.map(model.series, (s) => s.kind))
  return Array.map(model.series, (s, i) => {
    const st = style(`series/${keyOf(i)}`, "series")
    const colour = Chart.colourOf(s.kind, st, undefined, base[i]?.colour)
    const low = ink.worst(colour, "canvas")
    if (s.kind === "line" && low.ratio < 3) {
      const msg = `line ${s.title ?? keyOf(i)} in ${colour} is ${low.ratio.toFixed(2)}:1 on the ${low.scheme} canvas`
      problems.push(Problem.make("low-contrast", `/series/${i}`, `${msg}; a line needs 3:1`))
    }
    return { colour, dash: st.dash ?? base[i]?.dash, opacity: st.opacity }
  })
}

const paintSeries = (
  { model, placed, m, ink, style, keyOf, idOf, rowOf, marks }: Ctx,
  colours: Array<SeriesColour>
) => {
  const paintOf = (r: number, s: number, kind: "bar" | "line"): Scene.Paint => {
    const row = model.rows[r]
    const st = style(`rows/${row?.label ?? ""}`, "series")
    const colour = Chart.colourOf(kind, st, undefined, colours[s]?.colour)
    const opacity = st.opacity ?? colours[s]?.opacity
    return { ...ink.outline(colour), ...(opacity === undefined ? {} : { opacity }) }
  }
  const cell = (r: number, s: number) => [`${idOf(r)}.${keyOf(s)}`, rowOf(r, s)] as const
  for (const b of placed.bars) {
    const [id, tags] = cell(b.row, b.series)
    marks.push(
      Chart.rect(
        id,
        "series",
        b,
        paintOf(b.row, b.series, "bar"),
        tags,
        Math.min(m.radius.bar, b.width / 2, b.height / 2)
      )
    )
  }
  for (const ln of placed.lines) {
    const key = keyOf(ln.series)
    const c = colours[ln.series]
    const tags: Chart.Tags = { part: `series/${key}`, key }
    const runs: Array<Array<number>> = [[]]
    for (const pt of ln.points) {
      if (pt === null) runs.push([])
      else runs.at(-1)?.push(pt[0], pt[1])
    }
    const casing = { fill: "none", stroke: "canvas", strokeWidth: m.stroke.emphasis + 2 * m.stroke.border }
    const paint = {
      fill: "none",
      stroke: c?.colour ?? "accent",
      strokeWidth: m.stroke.emphasis,
      ...(c?.dash ? { dash: c.dash } : {}),
      ...(c?.opacity === undefined ? {} : { opacity: c.opacity })
    }
    Array.forEach(Array.filter(runs, (run) => run.length >= 4), (run, k) => {
      const id = k === 0 ? `series/${key}` : `series/${key}.${k}`
      if (placed.bars.length > 0) marks.push(Chart.line(`${id}.casing`, "series", run, casing, tags))
      marks.push(Chart.line(id, "series", run, paint, tags))
    })
  }
  for (const d of placed.dots) {
    const [id, tags] = cell(d.row, d.series)
    const fill = paintOf(d.row, d.series, "line").fill ?? "accent"
    const paint = placed.bare === true ? { fill: "none" } : { fill, stroke: "canvas", strokeWidth: m.stroke.border }
    marks.push(Chart.circle(id, "series", [d.x + d.width / 2, d.y + d.height / 2, d.width / 2], paint, tags))
  }
  for (const t of placed.ticksOf) {
    const [id, tags] = cell(t.row, t.series)
    marks.push(Chart.rect(id, "series", t, { fill: paintOf(t.row, t.series, "line").fill ?? "accent" }, tags))
  }
}

const paintLabels = ({ placed, m, keyOf, idOf, rowOf, marks }: Ctx) => {
  const g = m.space.grid
  Array.forEach(placed.categories, (c, i) => {
    if (c.row < 0) return void marks.push(labelMark(c, `axis.category.${i}`, "axis", "text2"))
    const id = `${idOf(c.row)}.label`
    const tags = rowOf(c.row)
    const left = c.anchor === "start" ? c.x : c.anchor === "end" ? c.x - c.box.width : c.x - c.box.width / 2
    if (c.halo === true) marks.push(Chart.halo(`${id}.halo`, { ...c.box, x: left, y: c.top }, g / 2, tags))
    marks.push(labelMark(c, id, "label", placed.vertical ? "text2" : "text", tags))
  })
  for (const v of placed.values) {
    const first = v.pieces[0]
    if (first === undefined) continue
    const id = `${idOf(v.row)}.${keyOf(first.series)}.value`
    const tags = rowOf(v.row)
    const total = Array.reduce(v.pieces, 0, (w, q, k) => w + q.box.width + (k === 0 ? 0 : g))
    const h = Number.ReducerMax.combineAll(Array.map(v.pieces, (q) => q.box.height))
    let x = v.anchor === "start" ? v.x : v.anchor === "end" ? v.x - total : v.x - total / 2
    if (v.halo) marks.push(Chart.halo(`${id}.halo`, { x, y: v.top, width: total, height: h }, g / 2, tags))
    Array.forEach(v.pieces, (q, k) => {
      const at = { x, top: v.top + (h - q.box.height) / 2, fill: k === 0 ? "text" : "text2" }
      marks.push(Chart.text(k === 0 ? id : `${id}.${k}`, q.box, q.font, at, tags))
      x += q.box.width + g
    })
  }
  for (const n of placed.notes) {
    const id = `${idOf(n.row)}.${keyOf(n.series)}.note`
    const tags = rowOf(n.row)
    const box = { x: n.x - n.box.width / 2, y: n.top, width: n.box.width, height: n.box.height }
    marks.push(Chart.halo(`${id}.halo`, box, g / 2, tags), labelMark(n, id, "label", "text2", tags))
  }
  for (const n of placed.footnotes) {
    marks.push(labelMark(n, `${idOf(n.row)}.${keyOf(n.series)}.note`, "note", "text2", rowOf(n.row)))
  }
}

export const drawing: Diagram.Drawing<XyChart> = (model, context) => {
  const { look, measure } = context
  const m = look.metrics
  const ink = Chart.paints(look)
  const style = context.style
  const placed = layout(model, context)
  const problems: Array<Problem.Problem> = [...placed.problems]
  const marks: Array<Scene.Mark> = []
  const keys = Array.map(model.series, (s, i) => s.id ?? `#${i}`)
  const keyOf = (i: number) => keys[i] ?? `#${i}`
  const idOf = (r: number) => `rows/${model.rows[r]?.label ?? ""}`
  const rowOf = (r: number, s?: number): Chart.Tags => {
    const key = model.rows[r]?.label ?? ""
    return { part: `rows/${key}`, key, row: r, ...(s === undefined ? {} : { parts: [`series/${keyOf(s)}`] }) }
  }
  const ctx: Ctx = { model, placed, m, ink, style, keyOf, idOf, rowOf, marks, problems }
  const colours = seriesColours(ctx)
  if (placed.title !== undefined) marks.push(labelMark(placed.title, "title", "title", "text"))
  if (placed.legend !== undefined) {
    const items = Array.flatMap(model.series, (s, i): Array<Chart.LegendItem> => {
      const c = colours[i]
      const key = keyOf(i)
      if (!s.title || c === undefined) return []
      const paint = s.kind === "bar" ? ink.outline(c.colour) : { stroke: c.colour, ...(c.dash ? { dash: c.dash } : {}) }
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
  if (placed.valueTitle !== undefined) marks.push(labelMark(placed.valueTitle, "axis.value.title", "axis", "text2"))
  if (placed.categoryTitle !== undefined) {
    marks.push(labelMark(placed.categoryTitle, "axis.category.title", "axis", "text2"))
  }
  Array.forEach(placed.ticks, (t, i) =>
    marks.push(
      Chart.line(`grid.${i}`, "grid", t.line, { stroke: "grid", strokeWidth: m.stroke.grid }),
      labelMark(t, `axis.${i}`, "axis", "text2")
    ))
  marks.push(Chart.line("axis.base", "axis", placed.baseline, { stroke: "border", strokeWidth: m.stroke.border }))
  paintSeries(ctx, colours)
  paintLabels(ctx)
  const all = Chart.applyNudges(marks, Chart.nudges(placed.rules, m.type.body.size), true)
  const drawn = new Set<string | undefined>(Array.flatMap(all, (k) => [k.part, ...(k.parts ?? [])]))
  Array.forEach(model.series, (s, i) => {
    const key = keyOf(i)
    if (!drawn.has(`series/${key}`)) {
      problems.push(
        Problem.make(
          "omitted",
          `/series/${JsonPointer.escapeToken(key)}`,
          `the ${s.kind} series ${s.title ?? key} has no value to draw`
        )
      )
    }
  })
  for (const row of model.rows) {
    if (!drawn.has(`rows/${row.label}`)) {
      problems.push(
        Problem.make("omitted", `/rows/${JsonPointer.escapeToken(row.label)}`, `${row.label} has no value to draw`)
      )
    }
  }
  return Kernel.done(Chart.finish({
    env: context,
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

/** How its parts are keyed, which a page with no catalog cannot guess. */
const collections = [{ key: "series" }, { key: "rows", id: "label" }] as const

/** The Schema-free members: `Diagram.draw(drawable)` draws an XY chart; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<XyChart> = {
  name: "xychart",
  describe,
  drawing,
  forms,
  engines: [],
  lint,
  collections
}
