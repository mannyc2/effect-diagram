// The periodic table as a type of its own. Each element is pinned where its period and group put it (`row`,
// `column`; the two f-block rows are 8 and 9), and names its category with `Part.ref`, so an element in a category
// that isn't there is a `dangling-ref` before anything draws. The type paints no category itself: the look's rules
// pick elements by their `category` field and set a colour, which the drawing washes with `Look.tint` so the words
// on it read in light and in dark. Wide, it is the familiar 18 columns; where they would crowd, it turns, periods
// across and groups down.
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Category = Schema.Struct({ id: Part.Id, label: Schema.String })
const Element = Schema.Struct({
  /** The symbol. */
  id: Part.Id,
  number: Schema.Int,
  name: Schema.String,
  category: Part.ref("categories"),
  /** The period, 1 to 7, or 8 and 9 for the lanthanide and actinide rows. */
  row: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9 })),
  /** The group, 1 to 18 (the f-block rows run under groups 3 to 17). */
  column: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 18 }))
})

export const Model = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  categories: Part.collection(Category, { role: "item", label: "label" }),
  elements: Part.collection(Element, { role: "item", label: "name" })
})
export type Model = typeof Model.Type

/**
 * Where an element sits, from its electron configuration and its category. The period is one past its core's, the
 * noble gas in brackets (`[Kr]4d10` is period 5), and the noble gases in the order of their numbers are periods 1 to
 * 7 (`cores`); with no core it is 1. Lanthanides and actinides take the rows below, in the order of their numbers,
 * under groups 3 to 17; a noble gas is group 18; else the group counts the period's s and p electrons (p-block: 10
 * more) and the d electrons of the shell below.
 */
export const placeOf = (
  configuration: string,
  category: string,
  number: number,
  fBlockFirst: number,
  cores: ReadonlyArray<string>
) => {
  const orbitals = Array.map(Array.fromIterable(String.matchAll(configuration, /(\d)([spdf])(\d+)/g)), (m) => ({
    n: globalThis.Number(m[1]),
    kind: m[2],
    count: globalThis.Number(m[3])
  }))
  const core = /^\[(\w+)\]/.exec(configuration)?.[1]
  const period = core === undefined ? 1 : cores.indexOf(core) + 2
  if (category === "Lanthanide" || category === "Actinide") {
    return { row: category === "Lanthanide" ? 8 : 9, column: 3 + number - fBlockFirst }
  }
  if (category === "Noble gas") return { row: period, column: 18 }
  const count = (n: number, kind: string) =>
    Array.findFirst(orbitals, (o) => o.n === n && o.kind === kind).pipe(
      Option.map((o) => o.count),
      Option.getOrElse(() => 0)
    )
  const s = count(period, "s")
  const p = count(period, "p")
  const d = count(period - 1, "d")
  return { row: period, column: p > 0 ? 10 + s + p : s + d }
}

const drawing: Diagram.Drawing<Model> = (model, cx) => {
  const { font: base, space, type } = cx.look.metrics
  const number = { ...base, size: type.caption.size, weight: type.caption.weight }
  const symbol = { ...base, size: type.label.size, weight: 600 as const }
  const small = { ...base, size: type.caption.size, weight: type.caption.weight }
  const heading = { ...base, size: type.heading.size, weight: type.heading.weight }
  const W = cx.width ?? 1440
  const margin = W < 600 ? space.margin.narrow : space.margin.wide
  const marks: Array<Scene.Mark> = []
  const palette: Record<string, Scene.Swatch> = {}
  const text = (part: string | undefined, id: string, x: number, y: number, m: Text.Box, font: Text.Font, more = {}) =>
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
  // A category's colour, as the look's rules set it, washed so the look's words read on it in both schemes.
  const wash = (fill: string | undefined): string => {
    if (fill === undefined) return "subtle"
    const token = `tint-${String.replace(fill, /\W/g, "")}`
    palette[token] ??= Look.tint(cx.look, fill).swatch
    return token
  }

  let top = margin
  if (model.title !== undefined && model.title !== "") {
    const m = cx.measure({ text: model.title, font: heading, maxWidth: W - 2 * margin })
    text(undefined, "title", margin, top, m, heading, { role: "title" })
    top += m.height + 12
  }
  // The table, 18 columns, while a cell holds a three-digit number; else turned: periods across, groups down.
  const room = W - 2 * margin
  const label =
    Number.ReducerMax.combineAll(Array.map(["18", "9"], (t) => cx.measure({ text: t, font: small }).width)) + 6
  const wide = Math.floor((room - label) / 18)
  const fits = wide >= cx.measure({ text: "118", font: number }).width + 8
  const turned = !fits
  const across = turned ? 9 : 18
  const cell = Math.min(60, Math.floor((room - label - (turned ? 8 : 0)) / across))
  const tall = Math.round(Math.max(type.caption.line + type.label.line + 4, cell * (turned ? 0.9 : 1.1)))
  const gap = Math.round((turned ? cell : tall) / 3)
  const left = margin + label
  // Rows 1 to 7 are the periods, 8 and 9 the f-block rows, set off by a gap.
  const at = (row: number, column: number) => {
    const [r, c] = turned ? [column - 1, row - 1] : [row - 1, column - 1]
    const off = row > 7 ? gap : 0
    return turned
      ? { x: left + c * cell + off, y: top + type.caption.line + r * tall }
      : { x: left + c * cell, y: top + type.caption.line + r * tall + off }
  }
  // Group and period numbers along the edges.
  for (let g = 1; g <= 18; g++) {
    const m = cx.measure({ text: `${g}`, font: small })
    const p = at(1, g)
    if (turned) {
      text(undefined, `group:${g}`, left - 6 - m.width, p.y + (tall - m.height) / 2, m, small, {
        paint: { fill: "text2" }
      })
    } else text(undefined, `group:${g}`, p.x + (cell - m.width) / 2, top, m, small, { paint: { fill: "text2" } })
  }
  for (let r = 1; r <= 7; r++) {
    const m = cx.measure({ text: `${r}`, font: small })
    const p = at(r, 1)
    if (turned) text(undefined, `period:${r}`, p.x + (cell - m.width) / 2, top, m, small, { paint: { fill: "text2" } })
    else {text(undefined, `period:${r}`, left - 6 - m.width, p.y + (tall - m.height) / 2, m, small, {
        paint: { fill: "text2" }
      })}
  }
  const used = new Map<string, string>()
  let bottom = top
  for (const e of model.elements) {
    const part = `elements/${e.id}`
    const { x, y } = at(e.row, e.column)
    const fill = wash(cx.style(part, "node").fill)
    used.set(e.category, fill)
    marks.push({
      _tag: "Rect",
      id: part,
      part,
      role: "node",
      x: x + 1,
      y: y + 1,
      width: cell - 2,
      height: tall - 2,
      radius: 3,
      paint: { fill }
    })
    const n = cx.measure({ text: `${e.number}`, font: number })
    text(part, `${part}:number`, x + 4, y + 3, n, number, { paint: { fill: "text2" } })
    const s = cx.measure({ text: e.id, font: symbol })
    text(part, `${part}:symbol`, x + (cell - s.width) / 2, y + tall - s.height - 3, s, symbol)
    bottom = Math.max(bottom, y + tall)
  }
  const extent = left + (turned ? 9 * cell + gap : 18 * cell)

  // The categories as the look paints them, one swatch each, flowing in lines.
  let x = margin
  let y = bottom + 16
  for (const c of model.categories) {
    const m = cx.measure({ text: c.label, font: small })
    if (x > margin && x + 16 + m.width > margin + room) {
      x = margin
      y = y + type.caption.line + 6
    }
    const part = `categories/${c.id}`
    marks.push({
      _tag: "Rect",
      id: part,
      part,
      role: "legend",
      x,
      y: y + 2,
      width: 12,
      height: 12,
      radius: 2,
      paint: { fill: used.get(c.id) ?? "subtle", stroke: "border", strokeWidth: 1 }
    })
    text(part, `${part}:label`, x + 16, y, m, small)
    x += 16 + m.width + 16
  }
  return Kernel.done({
    ...Scene.empty(Math.min(W, Math.max(extent, x) + margin), y + type.caption.line + margin),
    type: "periodic",
    title: model.title ?? "",
    description: describe(model),
    marks,
    palette
  })
}

/** The table in words: the drawing's description, and what `Diagram.describe` says of a model (a card's alt). */
const describe = (model: Model): string => {
  const counts = Array.map(
    model.categories,
    (c) => `${String.toLowerCase(c.label)} ${Array.filter(model.elements, (e) => e.category === c.id).length}`
  )
  return `The periodic table, ${model.elements.length} elements in 7 periods and two f-block rows, by category: ${
    Array.join(counts, ", ")
  }.`
}

const example: Model = {
  categories: [{ id: "gas", label: "Noble gas" }],
  elements: [
    { id: "He", number: 2, name: "Helium", category: "gas", row: 1, column: 18 },
    { id: "Ne", number: 10, name: "Neon", category: "gas", row: 2, column: 18 }
  ]
}

export const PeriodicTable = Diagram.make(Model, {
  name: "periodic",
  drawing,
  // It washes a rule's fill itself, so the draw leaves the fill as washed.
  draws: ["fill"],
  describe,
  guide: {
    use: "Elements placed by period and group, coloured by category.",
    avoid: "Values over time: an XY chart draws those.",
    example
  }
})
