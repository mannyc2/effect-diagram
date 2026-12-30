/**
 * XY chart. Three layouts, each a form, widest first:
 *
 * - `columns`: the chart as written. Vertical: bars up, categories across, each category label wrapped to its band on
 *   at most two lines, never inside a word. Horizontal: categories down a label column (a third of the room at most,
 *   two lines), bars across, line series as ticks, values at the bar's end ("47.1 / 47.8").
 * - `compact`: one line per category, label and value on it with the bar between: the horizontal layout with each label
 *   on one line.
 * - `rows`, the rail: a label row (name left, values right) above each bar, on a shared value axis.
 *
 * A layout that cannot hold every label asks for the width it needs, so fitting moves to the next form; nothing is
 * thinned or dropped. Bars in the accent first, lines only in colours that pass 3:1 on the canvas, light fills outlined,
 * values and point labels on the canvas's colour where they cross grid lines, a line over bars on a casing of it.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import * as Scale from "@effect-diagram/scale/Scale"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import type { XyChart } from "./model.ts"
import { drawnOf, held, LARGEST, span, valueRange } from "./range.ts"

const LAYOUTS = ["columns", "compact", "rows"] as const
/** A press target's least size, as the board's (WCAG 2.5.8). */
const PRESS = 24
/** A plot's least width, in grid steps: what is left beside labels as wide as the chart. */
const LEAST = 10

const collections: ReadonlyArray<Part.Keying> = [{ key: "series" }, { key: "rows", id: "label" }]

const lint: ReadonlyArray<Diagram.Lint<XyChart>> = [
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
        ? `${Array.join(Array.map(v.slice(n), (x) => (x === null ? "" : `${x}`)), ", ")} are not drawn`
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
const describe = (model: XyChart): string => {
  const bars = Array.countBy(model.series, (s) => s.kind === "bar")
  const lines = model.series.length - bars
  const counts = [
    ...(bars > 0 ? [[bars, "bar series", "bar series"] as const] : []),
    ...(lines > 0 ? [[lines, "line series", "line series"] as const] : [])
  ]
  const up = model.y?.title === undefined ? "" : `, ${model.y.title} up`
  return D.says({
    title: model.title,
    kind: "chart",
    counts,
    within: model.rows.length === 0 ? undefined : [model.rows.length, "category", "categories"],
    detail: `${counts.length === 0 ? " of no series" : ""}${up}`,
    items: Array.map(model.rows, (r) => r.label)
  })
}

/** A tick that is a whole number under 10,000 has no separator: a year reads 1960, not 1,960. */
const tick = (v: number) =>
  globalThis.Number.isInteger(v) && Math.abs(v) < 10_000 ? globalThis.String(v + 0) : Chart.formatNumber(v)

/** The author's width, held to the room and to 320 px at least; said where it is not what was asked for. */
const widthOf = (s: S.Sheet, { width: asked }: XyChart) => {
  const full = s.room + s.frame[0]
  const least = Math.max(80 * s.g, asked ?? (full < Infinity ? full : s.m.readingWidth))
  const width = Math.min(full, least)
  if (asked !== undefined && Math.abs(asked - width) > 0.5) {
    const why = asked > width ? "to fit its room" : "the narrowest an XY chart is drawn"
    const message = `the chart asks for ${asked} px; drawn ${Math.round(width)} px wide, ${why}`
    s.say("xychart/resized", "/width", message, { severity: "info" })
  }
  return width
}

/** The series and their paint; a line too pale for the canvas is said. */
const seriesOf = (s: S.Sheet, model: XyChart, style: Diagram.DrawAttempt["style"]) => {
  const base = s.ink.series(Array.map(model.series, (x) => x.kind))
  return Array.map(s.keyed("series", model.series), ([part, { kind, title }], i) => {
    const own = style(part, "series")
    const key = String.slice(part, 7)
    const colour = Chart.colourOf(kind, own, undefined, base[i]?.colour)
    const { ratio, scheme } = s.ink.worst(colour, "canvas")
    if (kind === "line" && ratio < 3) {
      const message = `line ${title ?? key} in ${colour} is ${ratio.toFixed(2)}:1 on the ${scheme} canvas`
      s.say("low-contrast", `/series/${i}`, `${message}; a line needs 3:1`)
    }
    const { dash = base[i]?.dash, opacity } = own
    // Its marks on a row are named by its key, `rows/jan#0` for the first when it has no id.
    const made = Chart.madeOf(i, colour, base[i]?.colour)
    return { i, kind, title, part, key, name: String.replace(key, /^#/, ""), colour, dash, opacity, made }
  })
}

/** The value axis's ends, and whether they are rounded; values it cannot hold, and a range they widen, are said. */
const domainOf = (s: S.Sheet, model: XyChart) => {
  const { asked, hi, lo, outside } = valueRange(model)
  if (Array.some(model.rows, (row) => Array.some(drawnOf(model, row), (v) => held(v) !== v))) {
    s.say("xychart/range", "/rows", "values past ±10³⁰⁰ are drawn at ±10³⁰⁰")
  }
  if (outside.length > 0) {
    const was = `the value axis (${asked.minimum} to ${asked.maximum})`
    s.say("xychart/range", "/y", `${was} is widened to hold ${Array.join(outside, ", ")}`, { related: outside })
  }
  // Round ends, unless the author's range holds every value, or rounding would pass the largest number.
  const exact = model.y?.min !== undefined && model.y.max !== undefined && outside.length === 0
  return { domain: [lo, hi] as const, nice: !exact && Math.max(Math.abs(lo), Math.abs(hi)) < LARGEST / 10 }
}

/** What the layouts share: the sheet, the rows in order, the series and their paint, the value axis, and the legend. */
const chartOf = (model: XyChart, attempt: Diagram.DrawAttempt) => {
  const { settings: { engine, rules = [] }, style } = attempt
  const name = Option.getOrElse(Array.findFirst(LAYOUTS, (l) => l === engine), () => "columns" as const)
  const engines = [name, ...Array.filter(LAYOUTS, (l) => l !== name)]
  const honors = ["Order", "Size", "Gap"] as const
  const s = S.sheet("xychart", model, attempt, { honors, engines, collections, names: ["plot", "legend"] })
  const vertical = name === "columns" && model.orientation !== "horizontal"
  const inner = widthOf(s, model) - s.frame[0]
  const rows = s.order(Array.map(s.keyed("rows", model.rows), ([part, row], i) => ({
    part,
    label: row.label,
    value: drawnOf(model, row)[0] ?? -Infinity,
    row,
    of: { part, key: row.label, row: i }
  })))
  const series = seriesOf(s, model, style)
  const values = domainOf(s, model)
  /** A row's or a value's words, in its own step. */
  const step: D.Step = vertical ? "caption" : "body"
  const axis = { weight: 600, fill: "text2" } as const
  const titled = Array.filter(series, (x) => Boolean(x.title) && model.legend !== false)
  return {
    s,
    style,
    rules,
    name,
    vertical,
    inner,
    rows,
    series,
    bars: Array.filter(series, (x) => x.kind === "bar"),
    lines: Array.filter(series, (x) => x.kind === "line"),
    legend: s.legend(
      Array.map(titled, ({ colour, dash, kind, key, made, part, title = "" }) => {
        const line = kind === "line"
        const paint = line ? { stroke: colour, ...(dash && { dash }) } : s.ink.outline(colour)
        return { of: { part, key }, text: title, paint, line, ...made }
      }),
      inner
    ),
    valueTitle: s.words(model.y?.title, "caption", { ...axis, width: inner / 2 }),
    categoryTitle: s.words(model.x?.title, "caption", { ...axis, width: inner }),
    step,
    /** A category's label in a width, never broken inside a word. */
    label: ({ label }: { readonly label: string }, room: number, fill = "text") =>
      s.words(label, step, { fill, keep: "pieces", width: room }),
    scale: (range: S.At) => Scale.make({ kind: "linear", ...values, range }),
    /** The extra room the author's gaps ask for before a row, from one before it. */
    before: Array.map(rows, ({ part }, k) =>
      Array.some(rules, Predicate.isTagged("Gap"))
        ? Math.max(0, ...Array.map(rows.slice(0, k), (from) => s.gap(from.part, part, 0)))
        : 0)
  }
}
type Chart_ = ReturnType<typeof chartOf>
type Row = Chart_["rows"][number]
type Series = Chart_["series"][number]

/** A series' value on a row, or none for a gap. */
const valueOf = ({ row }: Row, { i }: Series) => {
  const v = row.values[i] ?? null
  return v === null ? undefined : held(v)
}
const cell = ({ of }: Row, { part }: Series) => ({ ...of, parts: [part] })
/** A row's mark goes where the author moves the row, and its series. */
const moved = ({ s }: Chart_, row: Row, x?: Series): S.At => {
  const [dx, dy] = s.nudge(row.part)
  const [ex, ey] = x === undefined ? [0, 0] : s.nudge(x.part)
  return [dx + ex, dy + ey]
}
const paintOf = ({ s, style }: Chart_, row: Row, x: Series) => {
  const own = style(row.part, "series")
  const opacity = own.opacity ?? x.opacity
  const paint = s.ink.outline(Chart.colourOf(x.kind, own, undefined, x.colour))
  return opacity === undefined ? paint : { ...paint, opacity }
}
/** What a row's mark of a series is made of: its series, unless an author gave the row a colour of its own. */
const madeOf = ({ style }: Chart_, row: Row, x: Series) => {
  const { fill, stroke } = style(row.part, "series")
  return fill === undefined && stroke === undefined ? x.made : {}
}
/** Bars start at 0, which a bar chart's axis holds; a line chart's axis line lies at 0 or the plot's low edge. */
const baseOf = ({ domain: [low = 0, high = 0] }: Scale.Scale) => {
  const ends = { minimum: globalThis.Number(low), maximum: globalThis.Number(high) }
  return Number.between(0, ends) ? 0 : ends.minimum
}
/** An axis's ticks with their words; the labels it left out are said. */
const ticksOf = ({ s }: Chart_, at: string, { problems, ticks }: Scale.Ticked) => {
  for (const { code, expected, message, related } of problems) {
    s.say(code, at, message, { ...(related && { related }), ...(expected === undefined ? {} : { expected }) })
  }
  return Array.map(ticks, (t) => ({ value: t.value, words: s.words(t.label, "caption", { fill: "text2" }) }))
}
/** How thick a row's bars are, `own` unless the author says. */
const thickness = ({ rules, s, vertical }: Chart_, part: string, own: number) => {
  const [across, up] = s.size(part, [own, own], [1, 50 * s.g], true)
  const [thick, long] = vertical ? [across, up] : [up, across]
  const side = vertical ? "height" : "width"
  for (const r of long === own ? [] : rules) {
    const plot = Predicate.isTagged(r, "Size") && Array.isArray(r.targets) && r.targets.includes("plot")
    if (Predicate.isTagged(r, "Size") && !plot && r[side] !== undefined) s.unmet(r, `a bar's ${side} is its value`)
  }
  return thick
}

/** What a layout leaves: its size, and the point labels it had no room for. */
interface Laid {
  readonly width: number
  readonly height: number
  readonly listed: ReadonlyArray<readonly [Row, Series, note: string]>
}

/** Draws an axis's grid lines and their labels, and the line the values start from. */
const drawAxis = (
  { s }: Chart_,
  ticks: ReadonlyArray<{ readonly words: S.Words; readonly line: D.Seg; readonly at: S.At }>,
  anchor: "end" | "middle",
  base: D.Seg
) => {
  const { stroke } = s.m
  Array.forEach(ticks, ({ at, line, words }, i) => {
    s.under.path(undefined, `grid.${i}`, D.poly(line), { stroke: "grid", strokeWidth: stroke.grid }, { role: "grid" })
    s.under.text(undefined, `axis.${i}`, words, at, { role: "axis", anchor })
  })
  s.under.path(undefined, "axis.base", D.poly(base), { stroke: "border", strokeWidth: stroke.border }, { role: "axis" })
}

const drawBar = (c: Chart_, row: Row, x: Series, [left, top, w, h]: S.Box) => {
  const [dx, dy] = moved(c, row, x)
  const o = { role: "series", radius: Math.min(c.s.m.radius.bar, w / 2, h / 2), ...madeOf(c, row, x) } as const
  c.s.rect(cell(row, x), x.name, [left + dx, top + dy, w, h], paintOf(c, row, x), o)
}

/** Words of a row, or of one of its values, over the marks. */
const write = (c: Chart_, row: Row, name: string, words: S.Words, [x, y]: S.At, o: {
  readonly halo?: boolean
  readonly anchor?: "start" | "middle" | "end"
}) => {
  const [dx, dy] = moved(c, row)
  c.s.over.text(row.of, name, words, [x + dx, y + dy], o)
}

/** The narrowest column that holds a label on at most two lines without breaking a word, or `least` when that is more. */
const columnFor = (label: (room: number) => S.Words, least: number): number => {
  let hi = label(Infinity).width
  let lo = Math.max(least, label(0).width)
  if (hi <= lo) return hi
  if (label(lo).box.lines.length <= 2) return lo
  for (let i = 0; i < 12 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2
    if (label(mid).box.lines.length <= 2) hi = mid
    else lo = mid
  }
  return hi
}

/** Each row's values as written beside it: the first series' set heavier, the others after a slash. */
const valuesOf = ({ bars, lines, rows, s, step }: Chart_) =>
  Array.map(rows, (row) => {
    const pieces = Array.flatMap([...bars, ...lines], (x) => {
      const v = valueOf(row, x)
      return v === undefined ? [] : [{ x, text: Chart.formatNumber(v) }]
    })
    const words = Array.map(pieces, ({ text, x }, k) => ({
      x,
      words: k === 0
        ? s.words(text, step, { weight: 600 })
        : s.words(`/ ${text}`, step, { weight: 400, fill: "text2" })
    }))
    return { row, words, width: Number.sumAll(Array.map(words, (p) => p.words.width + s.g)) - s.g }
  })
type Written = ReturnType<typeof valuesOf>[number]

/** A chart whose rows go down the page: its label column's width, where a value lies across, and where bars start. */
interface Down {
  readonly c: Chart_
  readonly column: number
  readonly x: (value: number) => number
  readonly zero: number
}

/** A row's bars from `from` down, its lines' ticks `tall` from `tickFrom`; and how far right they reach. */
const drawMarks = ({ c, x, zero }: Down, row: Row, thick: number, from: number, [tickFrom, tall]: S.At) => {
  const { g, m, rect } = c.s
  const ends = [
    ...Array.map(c.bars, (b, j) => {
      const v = valueOf(row, b)
      if (v === undefined) return zero
      drawBar(c, row, b, [Math.min(zero, x(v)), from + j * (thick + g / 2), Math.abs(x(v) - zero), thick])
      return x(v)
    }),
    ...Array.map(c.lines, (l) => {
      const v = valueOf(row, l)
      if (v === undefined) return zero
      const [dx, dy] = moved(c, row, l)
      const at = [x(v) - m.stroke.emphasis / 2 + dx, tickFrom + dy, m.stroke.emphasis, tall] as const
      rect(cell(row, l), l.name, at, { fill: paintOf(c, row, l).fill ?? "accent" }, {
        role: "series",
        ...madeOf(c, row, l)
      })
      return x(v) + m.stroke.emphasis / 2
    })
  ]
  return Math.max(zero, ...ends)
}

/** A row's values from `left` on, about `middle`. */
const drawValues = (c: Chart_, { row, words: values }: Written, left: number, middle: number) => {
  for (const { words, x } of values) {
    write(c, row, `${x.name}#value`, words, [left, middle - words.height / 2], { halo: true })
    left += words.width + c.s.g
  }
}

/** A row from `y` down, its bars `thick`: where the next one starts, and the width it takes past the chart's. */
const drawRow = (p: Down, written: Written, thick: number, y: number): S.At => {
  const { c, column } = p
  const { inner, s: { g, m } } = c
  const { row, width, words: values } = written
  const block = Math.max(1, c.bars.length) * (thick + g / 2) - g / 2
  if (c.name === "rows") {
    const beside = width > 0 ? width + 4 * g : 0
    const words = c.label(row, inner - beside)
    // Grid lines run through the label rows.
    write(c, row, "label", words, [0, y], { halo: true })
    drawValues(c, written, Math.max(words.width + 4 * g, inner - width), y + (values[0]?.words.height ?? 0) / 2)
    const from = y + (words.height + g)
    drawMarks(p, row, thick, from, [from - g, block + 2 * g])
    return [from + (block + 4 * g), words.width + beside - 0.5 > inner ? words.width + beside : 0]
  }
  const words = c.label(row, c.name === "compact" ? Infinity : column)
  const band = Math.max(words.height, m.type.body.line, block) + 2 * g
  write(c, row, "label", words, [column, y + (band - words.height) / 2], { anchor: "end" })
  const end = drawMarks(p, row, thick, y + (band - block) / 2, [y + g, band - 2 * g])
  drawValues(c, written, end + 2 * g, y + band / 2)
  return [y + band, 0]
}

/** Categories down the page, the value axis across with its labels at the top: horizontal columns, compact, rows. */
const across = (c: Chart_): Laid => {
  const { before, inner, legend, lines, name, rows, s, valueTitle } = c
  const { g, m } = s
  const written = valuesOf(c)
  const values = Math.max(0, ...Array.map(written, (w) => w.width))
  const head = Math.max(legend.height, valueTitle.height)
  const titleTop = Math.max(0, legend.height - valueTitle.height)
  s.under.text(undefined, "axis.value.title", valueTitle, [inner, titleTop], { role: "axis", anchor: "end" })
  const tickTop = head > 0 ? head + s.gap("legend", "plot", 4 * g) : 0

  // The label column, as wide as the widest label on one line: up to a third of the room, then two lines; compact keeps
  // every label on one line and gives the plot less room. The rail has no column.
  const rail = name === "rows"
  const most = name === "compact" ? Infinity : inner / 3
  const column = rail ? 0 : Math.max(0, ...Array.map(rows, (row) => columnFor((room) => c.label(row, room), most)))
  const x0 = rail ? 0 : column + 3 * g
  const room = inner - x0 - (rail || values <= 0 ? 0 : values + 2 * g)
  const least = rail ? 0 : name === "compact" ? 30 * g : Math.max(40 * g, column)
  const [wide] = s.size("plot", [room, 0], [0, 500 * g, room], true)
  const scale = c.scale([x0, x0 + Math.min(wide, room)])
  const x = scale.map
  const zero = x(baseOf(scale))
  const top = tickTop + m.type.caption.line + 2 * g
  let width = inner + Math.max(0, least - room, wide - room)
  let y = top
  Array.forEach(written, (w, k) => {
    const [next, taken] = drawRow({ c, column, x, zero }, w, thickness(c, w.row.part, 3 * g), y + (before[k] ?? 0))
    width = Math.max(width, taken)
    y = next
  })
  const bottom = y - (rail ? 3 * g : 0)
  const [start, end] = scale.range
  const ticks = Scale.ticks(scale, { room: end - start, width: (l) => s.words(l, "caption").width, format: tick })
  const margin = s.frame[0] / 2
  const marks = Array.map(ticksOf(c, "/y", ticks), ({ value, words }) => {
    const half = words.width / 2
    // Labels centre on their line; the first and last stay inside the drawing.
    const ends = { minimum: half - margin / 2, maximum: width + margin / 2 - half }
    const line: D.Seg = [x(value), top - g, x(value), bottom]
    return { words, line, at: [Number.clamp(x(value), ends), tickTop] as const }
  })
  drawAxis(c, marks, "middle", [zero, top - g, zero, bottom])
  s.under.text(undefined, "axis.category.title", c.categoryTitle, [0, bottom + 3 * g], { role: "axis" })
  const under = c.categoryTitle.height > 0 ? 3 * g + c.categoryTitle.height : 0
  // A line's point labels have no point to sit by across.
  return { width, height: bottom + under, listed: Array.flatMap(lines, (l) => notesOf(c, l)) }
}

/** A line's point labels, each with its row; one on a gap has no point. */
const notesOf = ({ rows }: Chart_, l: Series) =>
  Array.flatMap(rows, (row) => {
    const note = row.row.notes?.[l.i] ?? ""
    return note === "" || valueOf(row, l) === undefined ? [] : [[row, l, note] as const]
  })

/** The scale of a category axis the author gives as numbers, from its first category to its last. */
const numericAxis = ({ x }: XyChart, range: S.At) =>
  x?.min === undefined || x.max === undefined
    ? undefined
    : Scale.make({ kind: "linear", domain: span(x.min, x.max), range })

/** Each line, cut at its gaps, over a casing of the canvas's where it crosses bars. */
const drawLines = ({ bars, lines, rows, s }: Chart_, at: (k: number) => number, y: (v: number) => number) => {
  const { border, emphasis } = s.m.stroke
  for (const { colour, dash, key, made, opacity, part, ...l } of lines) {
    const [dx, dy] = s.nudge(part)
    const points = Array.map(rows, (row, k) => {
      const v = row.row.values[l.i] ?? null
      return v === null ? undefined : [at(k) + dx, y(held(v)) + dy]
    })
    const runs = Array.map(Array.filter(cut(points), (run) => run.length >= 4), D.poly)
    if (runs.length === 0) continue
    const casing = { stroke: "canvas", strokeWidth: emphasis + 2 * border }
    const paint = {
      stroke: colour,
      strokeWidth: emphasis,
      ...(dash && { dash }),
      ...(opacity === undefined ? {} : { opacity })
    }
    if (bars.length > 0) s.paths({ part, key }, "casing", runs, casing, { role: "series" })
    s.paths({ part, key }, "", runs, paint, { role: "series", ...made })
  }
}

/**
 * The value axis and the plot settle together: ticks for the plot's height, the axis as wide as their labels, the plot's
 * height from the width that leaves (an aspect rule's), then ticks once more for that height.
 */
const settled = (c: Chart_, top: number, natural: number) => {
  const { inner, s } = c
  const { g, m } = s
  const settle = (height: number) => {
    const scale = c.scale([top + height, top])
    const ticks = Scale.ticks(scale, { room: height, width: () => m.type.caption.line + g, format: tick })
    const x0 = Math.max(0, ...Array.map(ticks.ticks, (t) => s.words(t.label, "caption").width)) + 2 * g
    const [wide, tall] = s.size("plot", [inner - x0, natural], [LEAST * g, 500 * g, inner - x0], true)
    return { ticks, x0, wide, tall }
  }
  const first = settle(natural)
  return Math.abs(first.tall - natural) < 0.01 ? first : settle(first.tall)
}

/** A chart whose rows go across: its plot's sides, where a value lies down, and the band each row has. */
const plotOf = (c: Chart_, model: XyChart) => {
  const { bars, before, inner, legend, rows, s } = c
  const { g } = s
  const margin = s.frame[0] / 2
  const titleTop = legend.height > 0 ? legend.height + 2 * g : 0
  s.under.text(undefined, "axis.value.title", c.valueTitle, [0, titleTop], { role: "axis" })
  const top = titleTop + c.valueTitle.height + s.gap("legend", "plot", 3 * g)
  const above = s.frame[1] - margin + top
  const natural = model.height === undefined ? 80 * g : Math.max(40 * g, model.height - above - 24 * g)
  const { tall, ticks, wide, x0 } = settled(c, top, natural)
  const scale = c.scale([top + tall, top])

  // Bands (points for lines only), with the extra room gap rules ask for. Gaps that leave a band less than a grid step
  // widen the plot past the room, and the chart asks for that width.
  const n = rows.length
  const padding = bars.length > 0 ? 0.3 : 0.5
  const slots = Math.max(1, n + padding)
  const gaps = Number.sumAll(before)
  const end = inner - x0 < LEAST * g ? x0 + LEAST * g : Math.min(x0 + wide, inner)
  const x1 = end + Math.max(0, gaps + Math.min(slots * g, end - x0) - (end - x0))
  const step = (x1 - x0 - gaps) / slots
  const band = step * (1 - padding)
  const numeric = numericAxis(model, [x0, x1])
  const middles = numeric === undefined
    ? Array.map(before, (_, k) => x0 + step * (padding + k) + Number.sumAll(before.slice(0, k + 1)) + band / 2)
    : Array.map(rows, (_, k) => x0 + (n <= 1 ? 0 : ((x1 - x0) * k) / (n - 1)))
  const at = (k: number) => middles[k] ?? 0
  /** The boxes of the words over the plot, for a point's label to keep clear of. */
  const taken: Array<S.Box> = []
  return {
    c,
    margin,
    top,
    tall,
    x0,
    x1,
    wide,
    ticks,
    y: scale.map,
    base: baseOf(scale),
    padding,
    slots,
    step,
    band,
    numeric,
    at,
    taken
  }
}
type Plot = ReturnType<typeof plotOf>

/** Every category's label, wrapped to its step on at most two lines; and the step that one with a wider word needs. */
const labelsOf = ({ c, numeric, step }: Plot) => {
  const { g } = c.s
  const labels = Array.map(numeric === undefined ? c.rows : [], (row) => {
    const words = c.label(row, step - g, "text2")
    const fits = words.width <= step - g && words.box.lines.length <= 2
    return { row, words, need: fits ? 0 : columnFor((w) => c.label(row, w), 0) + g }
  })
  return { labels, need: Math.max(0, ...Array.map(labels, (l) => l.need)) }
}

/** A row's bars, their values over them or, below 0, under them when shown; and the step that the widest value needs. */
const drawBars = ({ at, band, base, c, padding, step, taken, y }: Plot, row: Row, k: number, shown: boolean) => {
  const { bars, s } = c
  const { g } = s
  const slot = band / Math.max(1, bars.length)
  const thick = Math.min(slot, thickness(c, row.part, slot))
  // A value stays over its own bar, and half the gap beside its group: one wider needs a wider chart. Bars side by side
  // have no gap between them, so there a value is no wider than its bar's slot.
  const [room, share] = bars.length > 1 ? [slot, (1 - padding) / bars.length] : [slot + step * padding, 1]
  const needs = Array.map(bars, (b, j) => {
    const v = valueOf(row, b)
    if (v === undefined) return 0
    const middle = at(k) - band / 2 + (j + 0.5) * slot
    drawBar(c, row, b, [middle - thick / 2, Math.min(y(base), y(v)), thick, Math.abs(y(v) - y(base))])
    if (!shown) return 0
    const words = s.words(Chart.formatNumber(v), c.step, { weight: 600 })
    const from: S.At = [middle - words.width / 2, v >= base ? y(v) - g - words.height : y(v) + g]
    taken.push([...from, words.width, words.height])
    write(c, row, `${b.name}#value`, words, from, { halo: true })
    return words.width > room - g ? (words.width + g) / share : 0
  })
  return Math.max(0, ...needs)
}

/** A dot of a radius at each value of a line, bare where points sit closer than a press target, not told apart. */
const drawPoints = ({ at, c, y }: Plot, r: number) => {
  const { lines, rows, s } = c
  const bare = rows.length > 1 && Math.abs(at(1) - at(0)) < PRESS
  for (const l of lines) {
    Array.forEach(rows, (row, k) => {
      const v = valueOf(row, l)
      if (v === undefined) return
      const [dx, dy] = moved(c, row, l)
      const fill = paintOf(c, row, l).fill ?? "accent"
      const paint = bare ? { fill: "none" } : { fill, stroke: "canvas", strokeWidth: s.m.stroke.border }
      s.circle(cell(row, l), l.name, [at(k) + dx, y(v) + dy, r], paint, {
        role: "series",
        ...(!bare && madeOf(c, row, l))
      })
    })
  }
}

/** The lines' point labels: above the point, else below; those with room at neither, to be listed under the chart. */
const drawNotes = ({ at, c, margin, tall, taken, top, y }: Plot, width: number, r: number): Laid["listed"] => {
  const { lines, rows, s } = c
  const { g } = s
  return Array.filter(Array.flatMap(lines, (l) => notesOf(c, l)), ([row, l, note]) => {
    const words = s.words(note, "caption", { fill: "text2" })
    const v = y(valueOf(row, l) ?? 0)
    const left = D.clamp(at(rows.indexOf(row)) - words.width / 2, -margin / 2, width + margin / 2 - words.width)
    const spots = Array.map([v - r - g - words.height, v + r + g], (t): S.Box => [left, t, words.width, words.height])
    const spot = Array.findFirst(
      spots,
      (b) =>
        b[1] >= top - 2 * g && b[1] + b[3] <= top + tall && left + words.width <= width + margin / 2 + 1e-6 &&
        !Array.some(taken, (t) => D.meets(b, t))
    )
    if (Option.isNone(spot)) return true
    taken.push(spot.value)
    write(c, row, `${l.name}#note`, words, [left, spot.value[1]], { halo: true })
    return false
  })
}

/** What stands under the plot: a numeric axis's ticks or the categories' labels, then the axis's title; the y below. */
const drawFoot = ({ at, c, numeric, tall, top, x0, x1 }: Plot, { labels }: ReturnType<typeof labelsOf>) => {
  const { categoryTitle, s } = c
  const { g, m } = s
  const foot = top + tall + 2 * g
  const middle = { role: "axis", anchor: "middle" } as const
  if (numeric !== undefined) {
    const across = { room: x1 - x0, width: (l: string) => s.words(l, "caption").width, format: tick }
    Array.forEach(ticksOf(c, "/x", Scale.ticks(numeric, across)), ({ value, words }, i) => {
      s.under.text(undefined, `axis.category.${i}`, words, [numeric.map(value), foot], middle)
    })
  }
  Array.forEach(labels, ({ row, words }, k) => write(c, row, "label", words, [at(k), foot], { anchor: "middle" }))
  const tallest = Math.max(0, ...Array.map(labels, (l) => l.words.height))
  const bottom = foot + (numeric === undefined ? tallest : m.type.caption.line)
  s.under.text(undefined, "axis.category.title", categoryTitle, [(x0 + x1) / 2, bottom + 2 * g], middle)
  return bottom + (categoryTitle.height > 0 ? 2 * g + categoryTitle.height : 0)
}

/** Vertical columns: categories across under the plot, the value axis up the left. */
const upright = (c: Chart_, model: XyChart): Laid => {
  const p = plotOf(c, model)
  const { at, base, slots, step, wide, x0, x1, y } = p
  const { inner, rows, s } = c
  const labels = labelsOf(p)
  const need = Math.max(labels.need, ...Array.map(rows, (row, k) => drawBars(p, row, k, model.showValues === true)))
  const past = Math.max(0, wide - (inner - x0), x1 - inner)
  const width = inner + (need > step + 0.01 ? (need - step) * slots : 0) + past
  // Each line, then its dots.
  const r = s.m.stroke.emphasis * 1.5
  drawLines(c, at, y)
  drawPoints(p, r)
  const listed = drawNotes(p, width, r)
  const marks = Array.map(ticksOf(c, "/y", p.ticks), ({ value, words }) => {
    const line: D.Seg = [x0, y(value), x1, y(value)]
    return { words, line, at: [x0 - 2 * s.g, y(value) - words.height / 2] as const }
  })
  drawAxis(c, marks, "end", [x0, y(base), x1, y(base)])
  return { width, height: drawFoot(p, labels), listed }
}

/** Points as runs of numbers, a new run after each gap. */
const cut = (points: ReadonlyArray<ReadonlyArray<number> | undefined>): Array<Array<number>> =>
  Array.reduce(points, Array.of<Array<number>>([]), (runs, p) => {
    if (p === undefined) runs.push([])
    else runs.at(-1)?.push(...p)
    return runs
  })

const drawing: Diagram.Drawing<XyChart> = (model, attempt) => {
  const c = chartOf(model, attempt)
  const { inner, legend, rows, s, series } = c
  const { g } = s
  legend.draw([0, 0])
  const laid = c.vertical ? upright(c, model) : across(c)
  let { height } = laid
  if (laid.listed.length > 0) {
    height += 3 * g
    for (const [row, l, note] of laid.listed) {
      const text = `${note}: ${Chart.formatNumber(valueOf(row, l) ?? 0)} (${row.label})`
      const words = s.words(text, "caption", { fill: "text2", width: inner })
      const [dx, dy] = moved(c, row)
      s.over.text(row.of, `${l.name}#note`, words, [dx, height + dy], { role: "note" })
      height += words.height + g
    }
    const k = laid.listed.length
    const [is, its] = k === 1 ? [" is", "its"] : ["s are", "their"]
    const related = Array.map(laid.listed, ([row]) => row.label)
    s.say("moved-label", "/rows", `${k} point label${is} listed under the chart, with ${its} value`, { related })
  }
  const shown = (row: Row, x: Series) => valueOf(row, x) !== undefined
  for (const x of series) {
    const named = model.legend !== false && Boolean(x.title)
    if (named || Array.some(rows, (row) => shown(row, x))) continue
    const at = `/series/${JsonPointer.escapeToken(x.key)}`
    s.say("omitted", at, `the ${x.kind} series ${x.title ?? x.key} has no value to draw`)
  }
  const labelled = !c.vertical || model.x?.min === undefined || model.x.max === undefined
  for (const row of labelled ? [] : rows) {
    if (Array.some(series, (x) => shown(row, x))) continue
    s.say("omitted", `/rows/${JsonPointer.escapeToken(row.label)}`, `${row.label} has no value to draw`)
  }
  return s.done({
    gap: s.gap("title", "legend", s.gap("title", "plot", 4 * g)),
    plot: [0, 0, laid.width, height]
  })
}

export const drawable: Diagram.Drawable<XyChart> = {
  name: "xychart",
  describe,
  drawing,
  // Widest first: the chart as written, then a line per category, then the rail: a label row above each bar.
  forms: [
    { name: "columns", settings: () => ({ engine: "columns" }), tight: false },
    { name: "compact", settings: () => ({ engine: "compact" }), tight: false },
    { name: "rows", settings: () => ({ engine: "rows" }), tight: false }
  ],
  engines: [],
  lint,
  collections
}
