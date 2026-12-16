// A grid of counts as a type: rows down the side, columns across, each cell's number written in it and its fill a
// step of the accent's scale, so the colour repeats what the number says instead of standing in for it.
// `Part.collection` marks the rows, the columns and the cells, and `Part.ref` each cell's row and column, so a cell
// in a column that isn't there is a `dangling-ref` before anything draws. A column without a label sits under the
// labelled one before it (a calendar's month over its weeks); where the labels don't fit above their columns, the
// columns are numbered and a key below names them.
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Row = Schema.Struct({ id: Part.Id, label: Schema.String })
const Column = Schema.Struct({ id: Part.Id, label: Schema.optionalKey(Schema.String) })
const Cell = Schema.Struct({ id: Part.Id, row: Part.ref("rows"), column: Part.ref("columns"), value: Schema.Finite })

export const Model = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  /** What a cell counts, for the legend: "commits", "rows". */
  unit: Schema.String,
  rows: Part.collection(Row, { role: "item", label: "label" }),
  columns: Part.collection(Column, { role: "item", label: "label" }),
  cells: Part.collection(Cell, { role: "item" })
})
export type Model = typeof Model.Type

// The scale: nothing, then each third of the largest count. Every fill is a pair the look's audit promises.
const steps = [
  { fill: "subtle", text: "text2" },
  { fill: "accentTint", text: "text" },
  { fill: "accent", text: "textOnAccent" },
  { fill: "accentText", text: "textOnAccent" }
] as const
const stepOf = (value: number, max: number): number =>
  value <= 0 ? 0 : Math.min(3, 1 + Math.floor((3 * (value - 1)) / Math.max(1, max)))

const drawing: Diagram.Drawing<Model> = (model, cx) => {
  const { font: base, space, type } = cx.look.metrics
  const label = { ...base, size: type.label.size, weight: type.label.weight }
  const small = { ...base, size: type.caption.size, weight: type.caption.weight }
  const margin = space.margin.narrow
  const room = (cx.width ?? 1440) - 2 * margin
  const marks: Array<Scene.Mark> = []
  const text = (part: string, id: string, x: number, y: number, m: Text.Box, font: typeof small, more = {}) =>
    marks.push({
      _tag: "Text",
      id,
      part,
      role: "label",
      x,
      y: y + m.ascent,
      lines: m.lines,
      widths: m.widths,
      font,
      anchor: "start",
      ...more
    })

  // Columns as wide as their labels' longest word needs (at most 96 px), narrower when the room runs out.
  const names = Array.map(model.rows, (r) => ({ r, m: cx.measure({ text: r.label, font: label }) }))
  const side = Math.max(0, ...Array.map(names, (n) => n.m.width)) + 8
  const labelled = Array.flatMap(model.columns, (c, i) => (c.label === undefined ? [] : [{ c, i, label: c.label }]))
  const words = Array.map(
    Array.flatMap(labelled, (l) => String.split(l.label, /\s+/)),
    (w) => cx.measure({ text: w, font: small }).width
  )
  const n = Math.max(1, model.columns.length)
  const widest = Math.min(96, Math.max(32, ...Array.map(words, (w) => w + 6)))
  const col = Number.clamp(Math.floor((room - side) / n), { minimum: 14, maximum: widest })
  // A row as tall as a column is wide, up to 32 px, and never less than a line of its labels.
  const row = Number.clamp(col, { minimum: type.label.line, maximum: Math.max(32, type.label.line) })
  const left = margin + side

  // Each label takes the room up to the next labelled column, in at most three lines; else the columns are keyed.
  const heads = Array.map(labelled, (l, k) => {
    const span = ((labelled[k + 1]?.i ?? model.columns.length) - l.i) * col - 4
    return { ...l, k, m: cx.measure({ text: l.label, font: small, maxWidth: span }), span }
  })
  const keyed = Array.some(heads, (h) => h.m.width > h.span || h.m.lines.length > 3)
  const head = keyed ? type.caption.line : Math.max(0, ...Array.map(heads, (h) => h.m.lines.length)) * type.caption.line
  for (const h of heads) {
    const part = `columns/${h.c.id}`
    if (!keyed) text(part, `${part}:label`, left + h.i * col + 2, margin, h.m, small, { paint: { fill: "text2" } })
    else {
      const m = cx.measure({ text: `${h.k + 1}`, font: small })
      text(part, `${part}:label`, left + h.i * col + col / 2, margin, m, small, {
        anchor: "middle",
        paint: { fill: "text2" }
      })
    }
  }
  const top = margin + head + 6
  const rowAt = new Map(Array.map(model.rows, (r, i) => [r.id, i]))
  const colAt = new Map(Array.map(model.columns, (c, i) => [c.id, i]))
  for (const [i, { m, r }] of names.entries()) {
    text(`rows/${r.id}`, `rows/${r.id}:label`, left - 8, top + i * row + (row - m.height) / 2, m, label, {
      anchor: "end"
    })
  }

  // The cells: a cell naming a row or column that isn't there is skipped, never thrown (drawing is total).
  const max = Math.max(0, ...Array.map(model.cells, (c) => c.value))
  const seen = new Map<number, { min: number; max: number }>()
  for (const c of model.cells) {
    const ri = rowAt.get(c.row)
    const ci = colAt.get(c.column)
    if (ri === undefined || ci === undefined) continue
    const s = stepOf(c.value, max)
    const band = seen.get(s)
    seen.set(s, { min: Math.min(band?.min ?? c.value, c.value), max: Math.max(band?.max ?? c.value, c.value) })
    const x = left + ci * col
    const y = top + ri * row
    const part = `cells/${c.id}`
    marks.push({
      _tag: "Rect",
      id: part,
      part,
      role: "node",
      x: x + 1,
      y: y + 1,
      width: col - 2,
      height: row - 2,
      radius: 2,
      paint: { fill: steps[s]!.fill }
    })
    const m = cx.measure({ text: `${c.value}`, font: small })
    // A number that doesn't fit its cell is left to the fill and the legend.
    if (c.value > 0 && m.width <= col - 4) {
      text(part, `${part}:value`, x + col / 2, y + (row - m.height) / 2, m, small, {
        anchor: "middle",
        paint: { fill: steps[s]!.text }
      })
    }
  }

  // Below: the legend, one swatch per step drawn, then the key when the columns are numbered. Entries flow in lines.
  let x = margin
  let y = top + model.rows.length * row + 16
  let extent = left + model.columns.length * col
  const flow = (w: number) => {
    if (x > margin && x + w > margin + room) {
      x = margin
      y = y + type.caption.line + 6
    }
    const at = { x, y }
    x += w + 16
    extent = Math.max(extent, x - 16)
    return at
  }
  const unit = cx.measure({ text: `${model.unit}:`, font: small })
  text("legend", "legend:unit", flow(unit.width).x, y, unit, small, { paint: { fill: "text2" } })
  for (const [s, band] of [...seen].sort(([a], [b]) => a - b)) {
    const m = cx.measure({ text: band.min === band.max ? `${band.min}` : `${band.min}–${band.max}`, font: small })
    const at = flow(16 + m.width)
    marks.push({
      _tag: "Rect",
      id: `legend:${s}`,
      part: "legend",
      role: "legend",
      x: at.x,
      y: at.y + 2,
      width: 12,
      height: 12,
      radius: 2,
      paint: { fill: steps[s]!.fill, stroke: "border", strokeWidth: 1 }
    })
    text("legend", `legend:${s}:label`, at.x + 16, at.y, m, small)
  }
  if (keyed) {
    x = margin
    y = y + type.caption.line + 10
    for (const h of heads) {
      const m = cx.measure({ text: `${h.k + 1} ${h.label}`, font: small, maxWidth: room })
      const at = flow(m.width)
      text(`columns/${h.c.id}`, `columns/${h.c.id}:key`, at.x, at.y, m, small)
    }
  }
  const height = y + type.caption.line + margin
  return Kernel.done({ ...Scene.empty(extent + margin, height), type: "grid", title: model.title ?? "", marks })
}

const example: Model = {
  unit: "count",
  rows: [{ id: "a", label: "First" }, { id: "b", label: "Second" }],
  columns: [{ id: "x", label: "One" }, { id: "y", label: "Two" }],
  cells: [{ id: "ax", row: "a", column: "x", value: 3 }, { id: "by", row: "b", column: "y", value: 1 }]
}

export const Grid = Diagram.make(Model, {
  name: "grid",
  drawing,
  guide: {
    use: "Counts at the crossings of two lists: days by week, types by feature.",
    avoid: "Continuous data: an XY chart draws that.",
    example
  }
})
