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

/** What the layouts share: the sheet, the rows in order, the series and their paint, the value axis, and the legend. */
const chartOf = (model: XyChart, attempt: Diagram.DrawAttempt) => {
  const { settings, style } = attempt
  const name = Option.getOrElse(Array.findFirst(LAYOUTS, (l) => l === settings.engine), () => "columns" as const)
  const engines = [name, ...Array.filter(LAYOUTS, (l) => l !== name)]
  const honors = ["Order", "Size", "Gap"] as const
  const s = S.sheet("xychart", model, attempt, { honors, engines, collections, names: ["plot", "legend"] })
  const { g, m } = s
  const vertical = name === "columns" && model.orientation !== "horizontal"
  // The author's width, held to the room and to 320 px at least.
  const full = s.room + s.frame[0]
  const least = Math.max(80 * g, model.width ?? (full < Infinity ? full : m.readingWidth))
  const width = Math.min(full, least)
  if (model.width !== undefined && Math.abs(model.width - width) > 0.5) {
    const why = model.width > width ? "to fit its room" : "the narrowest an XY chart is drawn"
    const message = `the chart asks for ${model.width} px; drawn ${Math.round(width)} px wide, ${why}`
    s.say("xychart/resized", "/width", message, { severity: "info" })
  }

  const rows = s.order(Array.map(s.keyed("rows", model.rows), ([part, row], i) => ({
    part,
    label: row.label,
    value: drawnOf(model, row)[0] ?? -Infinity,
    row,
    of: { part, key: row.label, row: i }
  })))
  const base = s.ink.series(Array.map(model.series, (x) => x.kind))
  const series = Array.map(s.keyed("series", model.series), ([part, { kind, title }], i) => {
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
    return { i, kind, title, part, key, name: String.replace(key, /^#/, ""), colour, dash, opacity }
  })
  type Row = (typeof rows)[number]
  type Series = (typeof series)[number]
  /** A series' value on a row, or none for a gap. */
  const valueOf = ({ row }: Row, { i }: Series) => {
    const v = row.values[i] ?? null
    return v === null ? undefined : held(v)
  }
  const cell = ({ of }: Row, { part }: Series) => ({ ...of, parts: [part] })
  /** A row's mark goes where the author moves the row, and its series. */
  const moved = (row: Row, x?: Series): S.At => {
    const [dx, dy] = s.nudge(row.part)
    const [ex, ey] = x === undefined ? [0, 0] : s.nudge(x.part)
    return [dx + ex, dy + ey]
  }
  const paintOf = (row: Row, x: Series) => {
    const own = style(row.part, "series")
    const opacity = own.opacity ?? x.opacity
    const paint = s.ink.outline(Chart.colourOf(x.kind, own, undefined, x.colour))
    return opacity === undefined ? paint : { ...paint, opacity }
  }
  const bars = Array.filter(series, (x) => x.kind === "bar")
  const lines = Array.filter(series, (x) => x.kind === "line")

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
  const nice = !exact && Math.max(Math.abs(lo), Math.abs(hi)) < LARGEST / 10
  const inner = width - s.frame[0]
  const step: D.Step = vertical ? "caption" : "body"
  const axis = { weight: 600, fill: "text2" } as const
  const titled = Array.filter(series, (x) => Boolean(x.title) && model.legend !== false)
  return {
    s,
    name,
    vertical,
    inner,
    rows,
    series,
    bars,
    lines,
    valueOf,
    cell,
    moved,
    paintOf,
    legend: s.legend(
      Array.map(titled, ({ colour, dash, kind, key, part, title = "" }) => {
        const line = kind === "line"
        const paint = line ? { stroke: colour, ...(dash && { dash }) } : s.ink.outline(colour)
        return { of: { part, key }, text: title, paint, line }
      }),
      inner
    ),
    valueTitle: s.words(model.y?.title, "caption", { ...axis, width: inner / 2 }),
    categoryTitle: s.words(model.x?.title, "caption", { ...axis, width: inner }),
    /** A row's or a value's words, in its own step. */
    step,
    /** A category's label in a width, never broken inside a word. */
    label: ({ label }: Row, room: number, fill = "text") => s.words(label, step, { fill, keep: "pieces", width: room }),
    scale: (range: S.At) => Scale.make({ kind: "linear", domain: [lo, hi], range, nice }),
    /** Bars start at 0, which a bar chart's axis holds; a line chart's axis line lies at 0 or the plot's low edge. */
    baseOf: ({ domain: [low = 0, high = 0] }: Scale.Scale) => {
      const ends = { minimum: globalThis.Number(low), maximum: globalThis.Number(high) }
      return Number.between(0, ends) ? 0 : ends.minimum
    },
    /** An axis's ticks with their words; the labels it left out are said. */
    ticks: (at: string, { problems, ticks }: Scale.Ticked) => {
      for (const { code, expected, message, related } of problems) {
        s.say(code, at, message, { ...(related && { related }), ...(expected === undefined ? {} : { expected }) })
      }
      return Array.map(ticks, (t) => ({ value: t.value, words: s.words(t.label, "caption", { fill: "text2" }) }))
    },
    /** The extra room the author's gaps ask for before a row, from one before it. */
    before: Array.map(rows, ({ part }, k) =>
      Array.some(settings.rules ?? [], Predicate.isTagged("Gap"))
        ? Math.max(0, ...Array.map(rows.slice(0, k), (from) => s.gap(from.part, part, 0)))
        : 0),
    /** How thick a row's bars are, `own` unless the author says. */
    thickness: (part: string, own: number) => {
      const [across, up] = s.size(part, [own, own], [1, 50 * g], true)
      const [thick, long] = vertical ? [across, up] : [up, across]
      const side = vertical ? "height" : "width"
      for (const r of long === own ? [] : settings.rules ?? []) {
        const plot = Predicate.isTagged(r, "Size") && Array.isArray(r.targets) && r.targets.includes("plot")
        if (Predicate.isTagged(r, "Size") && !plot && r[side] !== undefined) s.unmet(r, `a bar's ${side} is its value`)
      }
      return thick
    }
  }
}
type Chart_ = ReturnType<typeof chartOf>
type Row = Chart_["rows"][number]
type Series = Chart_["series"][number]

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

const drawBar = ({ cell, moved, paintOf, s }: Chart_, row: Row, x: Series, [left, top, w, h]: S.Box) => {
  const [dx, dy] = moved(row, x)
  const o = { role: "series", radius: Math.min(s.m.radius.bar, w / 2, h / 2) } as const
  s.rect(cell(row, x), x.name, [left + dx, top + dy, w, h], paintOf(row, x), o)
}

/** Words of a row, or of one of its values, over the marks. */
const write = ({ moved, s }: Chart_, row: Row, name: string, words: S.Words, [x, y]: S.At, o: {
  readonly halo?: boolean
  readonly anchor?: "start" | "middle" | "end"
}) => {
  const [dx, dy] = moved(row)
  s.over.text(row.of, name, words, [x + dx, y + dy], o)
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

/** Categories down the page, the value axis across with its labels at the top: horizontal columns, compact, rows. */
const across = (c: Chart_): Laid => {
  const { bars, before, inner, legend, lines, name, rows, s, step, valueOf, valueTitle } = c
  const { g, m } = s
  // Each row's values as written beside it: the first series' set heavier, the others after a slash.
  const written = Array.map(rows, (row) => {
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
    return { words, width: Number.sumAll(Array.map(words, (p) => p.words.width + g)) - g }
  })
  const values = Math.max(0, ...Array.map(written, (w) => w.width))
  let width = inner
  let y = 0
  const head = Math.max(legend.height, valueTitle.height)
  const titleTop = Math.max(0, legend.height - valueTitle.height)
  s.under.text(undefined, "axis.value.title", valueTitle, [inner, titleTop], { role: "axis", anchor: "end" })
  if (head > 0) y += head + s.gap("legend", "plot", 4 * g)

  // The label column, as wide as the widest label on one line: up to a third of the room, then two lines; compact keeps
  // every label on one line and gives the plot less room. The rail has no column.
  const rail = name === "rows"
  const column = rail ?
    0 :
    Math.max(
      0,
      ...Array.map(rows, (row) => columnFor((room) => c.label(row, room), name === "compact" ? Infinity : inner / 3))
    )
  const x0 = rail ? 0 : column + 3 * g
  const room = inner - x0 - (rail || values <= 0 ? 0 : values + 2 * g)
  const least = rail ? 0 : name === "compact" ? 30 * g : Math.max(40 * g, column)
  const [wide] = s.size("plot", [room, 0], [0, 500 * g, room], true)
  width += Math.max(0, least - room, wide - room)
  const scale = c.scale([x0, x0 + Math.min(wide, room)])
  const x = scale.map
  const zero = x(c.baseOf(scale))
  const tickTop = y
  const top = y + m.type.caption.line + 2 * g
  y = top
  Array.forEach(rows, (row, k) => {
    const value = written[k] ?? { words: [], width: 0 }
    const thick = c.thickness(row.part, 3 * g)
    const block = Math.max(1, bars.length) * (thick + g / 2) - g / 2
    y += before[k] ?? 0
    /** The row's marks: its bars from `from`, its lines' ticks `past` it at each end; and how far right they reach. */
    const draw = (from: number, [tickFrom, tall]: S.At) => {
      const ends = [
        ...Array.map(bars, (b, j) => {
          const v = valueOf(row, b)
          if (v === undefined) return zero
          drawBar(c, row, b, [Math.min(zero, x(v)), from + j * (thick + g / 2), Math.abs(x(v) - zero), thick])
          return x(v)
        }),
        ...Array.map(lines, (l) => {
          const v = valueOf(row, l)
          if (v === undefined) return zero
          const [dx, dy] = c.moved(row, l)
          const at = [x(v) - m.stroke.emphasis / 2 + dx, tickFrom + dy, m.stroke.emphasis, tall] as const
          s.rect(c.cell(row, l), l.name, at, { fill: c.paintOf(row, l).fill ?? "accent" }, { role: "series" })
          return x(v) + m.stroke.emphasis / 2
        })
      ]
      return Math.max(zero, ...ends)
    }
    const put = (left: number, middle: number) => {
      for (const { words, x } of value.words) {
        write(c, row, `${x.name}#value`, words, [left, middle - words.height / 2], { halo: true })
        left += words.width + g
      }
    }
    if (rail) {
      const beside = value.width > 0 ? value.width + 4 * g : 0
      const words = c.label(row, inner - beside)
      width = Math.max(width, words.width + beside - 0.5 > inner ? words.width + beside : 0)
      // Grid lines run through the label rows.
      write(c, row, "label", words, [0, y], { halo: true })
      put(Math.max(words.width + 4 * g, inner - value.width), y + (value.words[0]?.words.height ?? 0) / 2)
      y += words.height + g
      draw(y, [y - g, block + 2 * g])
      y += block + 4 * g
      return
    }
    const words = c.label(row, name === "compact" ? Infinity : column)
    const band = Math.max(words.height, m.type.body.line, block) + 2 * g
    write(c, row, "label", words, [column, y + (band - words.height) / 2], { anchor: "end" })
    put(draw(y + (band - block) / 2, [y + g, band - 2 * g]) + 2 * g, y + band / 2)
    y += band
  })
  const bottom = y - (rail ? 3 * g : 0)
  const [start = 0, end = 0] = scale.range
  const ticks = Scale.ticks(scale, { room: end - start, width: (l) => s.words(l, "caption").width, format: tick })
  const margin = s.frame[0] / 2
  const marks = Array.map(c.ticks("/y", ticks), ({ value, words }) => {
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
  const listed = Array.flatMap(lines, (l) => notesOf(c, l))
  return { width, height: bottom + under, listed }
}

/** A line's point labels, each with its row; one on a gap has no point. */
const notesOf = ({ rows, valueOf }: Chart_, l: Series) =>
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
  for (const { colour, dash, key, opacity, part, ...l } of lines) {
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
    s.paths({ part, key }, "", runs, paint, { role: "series" })
  }
}

/** Vertical columns: categories across under the plot, the value axis up the left. */
const upright = (c: Chart_, model: XyChart): Laid => {
  const { bars, before, inner, legend, lines, rows, s, step: size, valueOf } = c
  const { g, m } = s
  const margin = s.frame[0] / 2
  const titleTop = legend.height > 0 ? legend.height + 2 * g : 0
  s.under.text(undefined, "axis.value.title", c.valueTitle, [0, titleTop], { role: "axis" })
  const top = titleTop + c.valueTitle.height + s.gap("legend", "plot", 3 * g)
  const above = s.frame[1] - margin + top
  const natural = model.height === undefined ? 80 * g : Math.max(40 * g, model.height - above - 24 * g)
  // The value axis and the plot settle together: ticks for the plot's height, the axis as wide as their labels, the
  // plot's height from the width that leaves (an aspect rule's), then ticks once more for that height.
  const settle = (height: number) => {
    const scale = c.scale([top + height, top])
    const ticks = Scale.ticks(scale, { room: height, width: () => m.type.caption.line + g, format: tick })
    const x0 = Math.max(0, ...Array.map(ticks.ticks, (t) => s.words(t.label, "caption").width)) + 2 * g
    const [wide, tall] = s.size("plot", [inner - x0, natural], [10 * g, 500 * g, inner - x0], true)
    return { ticks, x0, wide, tall }
  }
  const first = settle(natural)
  const { tall, ticks, wide, x0 } = Math.abs(first.tall - natural) < 0.01 ? first : settle(first.tall)
  const x1 = Math.min(x0 + wide, inner)
  const scale = c.scale([top + tall, top])
  const y = scale.map
  const base = c.baseOf(scale)
  const zero = y(base)

  // Bands (points for lines only), with the extra room gap rules ask for.
  const n = rows.length
  const padding = bars.length > 0 ? 0.3 : 0.5
  const slots = Math.max(1, n + padding)
  const step = (x1 - x0 - Number.sumAll(before)) / slots
  const band = step * (1 - padding)
  const numeric = numericAxis(model, [x0, x1])
  const middles = numeric === undefined
    ? Array.map(
      before,
      (_, k) => x0 + step * (padding + k) + Number.sumAll(before.slice(0, k + 1)) + band / 2
    )
    : Array.map(rows, (_, k) => x0 + (n <= 1 ? 0 : ((x1 - x0) * k) / (n - 1)))
  const at = (k: number) => middles[k] ?? 0

  // Every category label wraps to its step on at most two lines; a word wider than that needs a wider chart.
  const room = step - g
  const labels = Array.map(numeric === undefined ? rows : [], (row) => c.label(row, room, "text2"))
  let need = Math.max(
    0,
    ...Array.map(labels, ({ box, width }, k) => {
      const row = rows[k]
      return row === undefined || (width <= room && box.lines.length <= 2)
        ? 0
        : columnFor((w) => c.label(row, w), 0) + g
    })
  )
  const slot = band / Math.max(1, bars.length)
  const taken: Array<S.Box> = []
  Array.forEach(rows, (row, k) => {
    const thick = Math.min(slot, c.thickness(row.part, slot))
    Array.forEach(bars, (b, j) => {
      const v = valueOf(row, b)
      if (v === undefined) return
      const middle = at(k) - band / 2 + (j + 0.5) * slot
      drawBar(c, row, b, [middle - thick / 2, Math.min(zero, y(v)), thick, Math.abs(y(v) - zero)])
      if (model.showValues !== true) return
      const words = s.words(Chart.formatNumber(v), size, { weight: 600 })
      // A value stays over its own bar, and half the gap beside its group: one wider needs a wider chart. Bars side by
      // side have no gap between them, so there a value is no wider than its bar's slot.
      const several = bars.length > 1
      if (words.width > (several ? slot : slot + step * padding) - g) {
        need = Math.max(need, (words.width + g) / (several ? (1 - padding) / bars.length : 1))
      }
      const box: S.Box = [
        middle - words.width / 2,
        v >= base ? y(v) - g - words.height : y(v) + g,
        words.width,
        words.height
      ]
      taken.push(box)
      write(c, row, `${b.name}#value`, words, [box[0], box[1]], { halo: true })
    })
  })
  const width = inner + (need > step + 0.01 ? (need - step) * slots : 0) + Math.max(0, wide - (inner - x0))

  // Each line, then a dot at each value, bare where points sit closer than a press target: a line draws its dots only
  // where they are told apart.
  drawLines(c, at, y)
  const r = m.stroke.emphasis * 1.5
  const bare = n > 1 && Math.abs(at(1) - at(0)) < PRESS
  const listed: Array<readonly [Row, Series, string]> = []
  for (const l of lines) {
    Array.forEach(rows, (row, k) => {
      const v = valueOf(row, l)
      if (v === undefined) return
      const [dx, dy] = c.moved(row, l)
      const fill = c.paintOf(row, l).fill ?? "accent"
      const paint = bare ? { fill: "none" } : { fill, stroke: "canvas", strokeWidth: m.stroke.border }
      s.circle(c.cell(row, l), l.name, [at(k) + dx, y(v) + dy, r], paint, { role: "series" })
    })
  }
  // A line's point labels: above the point, else below, else listed under the chart.
  for (const [row, l, note] of Array.flatMap(lines, (l) => notesOf(c, l))) {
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
    if (Option.isNone(spot)) {
      listed.push([row, l, note])
      continue
    }
    taken.push(spot.value)
    write(c, row, `${l.name}#note`, words, [left, spot.value[1]], { halo: true })
  }

  const marks = Array.map(c.ticks("/y", ticks), ({ value, words }) => {
    const line: D.Seg = [x0, y(value), x1, y(value)]
    return { words, line, at: [x0 - 2 * g, y(value) - words.height / 2] as const }
  })
  drawAxis(c, marks, "end", [x0, zero, x1, zero])
  const foot = top + tall + 2 * g
  if (numeric !== undefined) {
    const across = { room: x1 - x0, width: (l: string) => s.words(l, "caption").width, format: tick }
    Array.forEach(
      c.ticks("/x", Scale.ticks(numeric, across)),
      ({ value, words }, i) =>
        s.under.text(undefined, `axis.category.${i}`, words, [numeric.map(value), foot], {
          role: "axis",
          anchor: "middle"
        })
    )
  }
  for (const [k, [row, words]] of Array.zip(rows, labels).entries()) {
    write(c, row, "label", words, [at(k), foot], { anchor: "middle" })
  }
  const bottom = foot +
    (numeric === undefined ? Math.max(0, ...Array.map(labels, (l) => l.height)) : m.type.caption.line)
  const title = { role: "axis", anchor: "middle" } as const
  s.under.text(undefined, "axis.category.title", c.categoryTitle, [(x0 + x1) / 2, bottom + 2 * g], title)
  return { width, height: bottom + (c.categoryTitle.height > 0 ? 2 * g + c.categoryTitle.height : 0), listed }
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
      const text = `${note}: ${Chart.formatNumber(c.valueOf(row, l) ?? 0)} (${row.label})`
      const words = s.words(text, "caption", { fill: "text2", width: inner })
      const [dx, dy] = c.moved(row)
      s.over.text(row.of, `${l.name}#note`, words, [dx, height + dy], { role: "note" })
      height += words.height + g
    }
    const k = laid.listed.length
    const [is, its] = k === 1 ? [" is", "its"] : ["s are", "their"]
    const related = Array.map(laid.listed, ([row]) => row.label)
    s.say("moved-label", "/rows", `${k} point label${is} listed under the chart, with ${its} value`, { related })
  }
  const shown = (row: Row, x: Series) => c.valueOf(row, x) !== undefined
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
  return s.done(describe(model), {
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
