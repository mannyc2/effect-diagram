/**
 * Gantt, the drawing: a row to each task under its section's name, its bar across the times it takes (`plan.ts` works
 * them out), a milestone a diamond, a `vert` task a line down the chart named under it; the time axis on top, a line
 * down from each tick, excluded days shaded, today a line. Wide, a label lies right of its bar, else left, else in it,
 * and compact tasks share a row where bars and labels meet nothing. Narrow, each label lies above its bar and the axis
 * comes again at the foot. Rows are tracks, so `Order`, `Size` (a bar's height), `Gap` and `Nudge` place them.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import * as Scale from "@effect-diagram/scale/Scale"
import * as Time from "@effect-diagram/scale/Time"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Dates from "./dates.ts"
import type { Gantt, Task } from "./model.ts"
import { lint, type Plan, plan, TICK_INTERVAL } from "./plan.ts"

type Span = readonly [from: number, to: number]
/** A bar's place on its row. */
type Tall = readonly [y: number, height: number]
interface Bar {
  readonly part: string
  readonly t: Task
  readonly words: S.Words
  /** Its ends across; none while the task has no dates. */
  readonly span: Span | undefined
}
/** A section's name, or the tasks on one line. */
interface Row {
  readonly line: string
  readonly name?: string
  readonly bars: ReadonlyArray<Bar>
}

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const UNITS = ["millisecond", "second", "minute", "hour", "day", "week", "month"] as const
const collections = [{ key: "tasks", id: "id" }, { key: "sections" }]

const timesOf = (p: Plan) =>
  Array.flatMap(p.tasks, (t) => (t.start === undefined || t.end === undefined ? [] : [t.start, t.end]))
/** The first and last of some times, a day apart at least. */
const spanOf = (times: ReadonlyArray<number>): Span | undefined => {
  if (times.length === 0) return undefined
  const from = Number.ReducerMin.combineAll(times)
  const to = Number.ReducerMax.combineAll(times)
  return [from, to > from ? to : from + Time.DAY]
}

/** The times a gantt's tasks span, for siblings to share: none when no task is scheduled. */
export const timeSpan = (model: Gantt): Span | undefined => spanOf(timesOf(plan(model)))

/** Alt text: the title, the counts, the span, and the first tasks. */
export const describe = (model: Gantt): string => {
  const p = plan(model)
  const day = Time.format("%Y-%m-%d")
  const times = timesOf(p)
  const within = model.sections?.length ?? 0
  return D.says({
    title: model.title,
    kind: "Gantt chart",
    counts: [[model.tasks.length, "task", "tasks"]],
    within: within > 0 ? [within, "section", "sections"] : undefined,
    detail: times.length === 0
      ? ""
      : `, from ${day(Number.ReducerMin.combineAll(times))} to ${day(Number.ReducerMax.combineAll(times))}`,
    items: Array.map(model.tasks, ({ name }, i) => {
      const start = p.tasks[i]?.start
      return start === undefined ? `${name} (no date)` : `${name} ${day(start)}`
    })
  })
}

/** The time axis across `room`, over the tasks and the model's `domain`: `tickInterval`'s ticks, else round steps. */
const axisOf = (s: S.Sheet, model: Gantt, p: Plan, room: number) => {
  const span = spanOf([...timesOf(p), ...(model.domain ?? [])])
  const [from, to] = span ?? [p.today, p.today + Time.DAY]
  const format = String.hasNonWhitespace(model.axisFormat ?? "")
    ? Time.format(model.axisFormat ?? "")
    : Time.multiFormat
  const width = (text: string) => s.words(text, "caption").width
  const inset = Math.ceil(Math.max(width(format(from)), width(format(to))) / 2)
  const ends: Span = [inset, Math.max(inset + 1, room - inset)]
  const scale = Scale.make({ kind: "time", domain: [from, to], range: ends })
  const [, count, named] = TICK_INTERVAL.exec(String.trim(model.tickInterval ?? "")) ?? []
  const unit = Option.getOrUndefined(Array.findFirst(UNITS, (u) => u === named))
  // Weeks start on `weekday`: Sunday weeks of the times as many days earlier, moved back.
  const shift = unit === "week" ? Math.max(0, WEEK.indexOf(model.weekday ?? "sunday")) * Time.DAY : 0
  const every = unit && Option.getOrUndefined(Time.every(from - shift, to - shift, unit, globalThis.Number(count)))
  if (unit !== undefined && every === undefined) {
    const message = `tickInterval ${model.tickInterval} gives too many ticks for this chart; round steps are drawn`
    s.say("thinned-ticks", "/tickInterval", message)
  }
  const asked = Array.map(every ?? [], (t) => ({ value: t + shift, label: format(t + shift) }))
  const found = asked.length > 0
    ? Scale.thin(scale, asked, width)
    : span && Scale.ticks(scale, { room: ends[1] - ends[0], width, format })
  Array.forEach(found?.problems ?? [], (q) => s.say(q.code, asked.length > 0 ? "/tickInterval" : q.at, q.message))
  return { x: (t: number) => scale.map(t), from, to, ends, dated: span !== undefined, ticks: found?.ticks ?? [] }
}

const paintOf = ({ active, crit, done }: Task, m: Look.Metrics): Scene.Paint => {
  const ring = (fill: string, stroke: string) => ({ fill, stroke, strokeWidth: m.stroke.emphasis })
  if (crit === true) return done === true || active === true ? ring("dangerTint", "danger") : { fill: "danger" }
  if (done === true) return { fill: "border" }
  return active === true ? ring("accentTint", "accentLine") : { fill: "accent" }
}

/** What the marks share: the sheet, the tasks' times, the time axis, and the heights that the rows are made of. */
const chartOf = (s: S.Sheet, model: Gantt, direction: Layout.Direction | undefined) => {
  const { g, m } = s
  const p = plan(model)
  const room = D.clamp(s.room, 1, 1200)
  const axis = axisOf(s, model, p, room)
  /** Narrow: each label above its bar. */
  const stacked = direction === "TB" || direction === "BT"
  const barH = stacked ? 3 * g : s.words(" ", "body").height
  const line = s.words(" ", "caption").height
  const head = s.words(" ", "caption", { weight: 600 }).height
  const pad = m.space.nodePadding[0]
  // The rows start under the axis's labels; its lines run from there to the last row's foot.
  return { s, model, p, room, axis, stacked, barH, line, head, pad, start: line + g, top: line + 4 * g }
}
type Chart = ReturnType<typeof chartOf>

const down = (x: number, start: number, bottom: number) => D.poly([x, start, x, bottom])

/** Each task's bar at its times, but for the lines down. */
const barsOf = ({ axis, barH, model, p, room, s, stacked }: Chart) =>
  Array.flatMap(model.tasks, (t, i): Array<Bar> => {
    const { end, shownEnd = end, start } = p.tasks[i] ?? {}
    const words = s.words(t.name, "body", { width: stacked ? room : undefined })
    const own = { part: `tasks/${p.keys[i]}`, t, words }
    if (t.vert === true) return []
    if (start === undefined || end === undefined || shownEnd === undefined) return [{ ...own, span: undefined }]
    const x0 = axis.x(start)
    const x1 = axis.x(shownEnd)
    const middle = (axis.x(start) + axis.x(end)) / 2
    const span: Span = t.milestone === true ? [middle - barH / 2, middle + barH / 2] : [x0, Math.max(x1, x0 + 2)]
    return [{ ...own, span }]
  })

/** Where a row's labels go: right of its bar, else left, meeting no bar or label before it; else in it; else none. */
const beside = ({ axis, pad, room, s: { g } }: Chart, row: ReadonlyArray<Bar>) => {
  const taken = Array.flatMap(row, (b) => (b.span === undefined ? [] : [b.span]))
  return Array.map(row, ({ span, t, words: { width: w } }) => {
    if (span === undefined) return axis.ends[0]
    const free = (a: number) => a >= 0 && a + w <= room && !Array.some(taken, ([u, v]) => a < v + g && u < a + w + g)
    const at = Option.getOrUndefined(Array.findFirst([span[1] + pad, span[0] - pad - w], free))
    if (at !== undefined) taken.push([at, at + w])
    const holds = t.milestone !== true && t.done !== true && span[1] - span[0] >= w + 2 * pad
    return at ?? (holds ? span[0] + pad : undefined)
  })
}

/** Each task on a row of its own; compact, on the first where its bar meets no other and every label has a place. */
const pack = (chart: Chart, own: ReadonlyArray<Bar>) =>
  Array.reduce(own, Array.empty<Array<Bar>>(), (rows, b) => {
    const clear = ({ span }: Bar) => !!span && !!b.span && (span[1] <= b.span[0] || b.span[1] <= span[0])
    const shares = (row: ReadonlyArray<Bar>) =>
      Array.every(row, clear) && !beside(chart, [...row, b]).includes(undefined)
    const row = Array.findFirst(chart.model.compact === true && !chart.stacked ? rows : [], shares)
    if (Option.isNone(row)) rows.push([b])
    else row.value.push(b)
    return rows
  })

/** Rows in order: tasks with no section, then each section's name and tasks. */
const rowsOf = (chart: Chart): ReadonlyArray<Row> => {
  const { sections = [] } = chart.model
  const bars = barsOf(chart)
  const known = new Set(Array.map(sections, (x) => x.id))
  const lines = (id: string | undefined) => {
    const own = Array.filter(bars, ({ t: { section } }) => (known.has(section ?? "") ? section : undefined) === id)
    return Array.map(
      pack(chart, own),
      (bars, n) => ({ line: bars.length === 1 ? bars[0]?.part ?? "" : `rows/${id}/${n}`, bars })
    )
  }
  const named = Array.flatMap(sections, ({ id, name }) => [{ line: `sections/${id}`, name, bars: [] }, ...lines(id)])
  return [...lines(undefined), ...named]
}

/** What the tracks place on a row: the section's name, or each bar and, narrow, the label above it. */
const itemsOf = ({ barH, head, s: { g }, stacked }: Chart, { bars, line, name }: Row): Array<Track.Item> => {
  const at = { x: { on: "plot" }, y: { on: line }, width: 0 }
  const above = { on: line, side: "before" as const, gap: barH / 2 + g }
  if (name !== undefined) return [{ ...at, id: line, height: head + 2 * g }]
  return Array.flatMap(bars, ({ part, words }) => [
    { ...at, id: part, height: barH },
    ...(stacked ? [{ ...at, id: `${part}/label`, y: above, height: words.height }] : [])
  ])
}

/** The days that `excludes` leaves out, each run of them one shade. */
const shadeDays = ({ axis, model, p, s, start }: Chart, bottom: number) => {
  const excluded = axis.dated ? Dates.excluder(model, p.template) : undefined
  const days = (axis.to - axis.from) / Time.DAY
  if (excluded === undefined) return
  if (days > 366 * 6) {
    return s.say("omitted", "/excludes", "excluded days are not shaded on a chart of six years or more")
  }
  const off = (day: number) => day <= axis.to && excluded(day)
  const every = Array.makeBy(Math.floor(days) + 3, (i) => Time.floor(axis.from, "day") + i * Time.DAY)
  Array.forEach(Array.filter(every, (d, i) => off(d) && (i === 0 || !off(d - Time.DAY))), (day) => {
    const next = Option.getOrElse(Array.findFirst(every, (d) => d > day && !off(d)), () => axis.to)
    const a = Math.max(axis.ends[0], axis.x(day))
    const b = Math.min(axis.ends[1], axis.x(next))
    const paint = { fill: "subtle" }
    if (b > a) s.under.rect(undefined, `excluded/${day}`, [a, start, b - a, bottom - start], paint, { role: "grid" })
  })
}

const todayLine = ({ axis, model, p, s, start }: Chart, bottom: number) => {
  const marker = String.trim(model.todayMarker ?? "off")
  if (marker !== "off") {
    const message = `the today line takes the look's colour; the style "${String.slice(marker, 0, 60)}" is Mermaid's`
    s.say("unhonored", "/todayMarker", `${message}, kept and not drawn`)
  }
  const today = axis.x(p.today)
  if (model.today !== undefined && model.todayMarker !== "off" && today >= axis.ends[0] && today <= axis.ends[1]) {
    const paint = { stroke: "danger", strokeWidth: s.m.stroke.emphasis }
    s.path(undefined, "today", down(today, start, bottom), paint, { role: "decoration" })
  }
}

/** A task's bar, `h` high from `y` down; a milestone's is a diamond. */
const drawBar = ({ m, path, rect }: S.Sheet, of: S.Of, t: Task, [x0, x1]: Span, [y, h]: Tall) => {
  if (t.milestone !== true) {
    // A done bar has the grey of a border, and is no line.
    const made = t.done === true && t.crit !== true ? { made: { of: "muted" } } : {}
    return rect(of, "bar", [x0, y, x1 - x0, h], paintOf(t, m), { role: "series", radius: m.radius.bar, ...made })
  }
  const c = (x0 + x1) / 2
  const r = h / 2
  const cy = y + r
  const diamond = D.poly([c, cy - r, c + r, cy, c, cy + r, c - r, cy, c, cy - r])
  path(of, "bar", diamond, { fill: "strong" }, { role: "series", closed: true })
}

/** A task: its bar, its label at `place` (without one, right of the bar all the same), and the area to press. */
const drawTask = (chart: Chart, { part, span, t, words }: Bar, [y, h]: Tall, place: number | undefined) => {
  const { axis, pad, s, stacked } = chart
  const of = t.link === undefined ? part : { part, key: t.link }
  if (span !== undefined) drawBar(s, of, t, span, [y, h])
  const [x0, x1] = span ?? [axis.ends[0], axis.ends[0]]
  const inside = !stacked && span !== undefined && place === x0 + pad
  const [lx, ly] = stacked ? [0, y - s.g - words.height] : [place ?? x1 + pad, y + (h - words.height) / 2]
  const fill = span === undefined ? "text2" : inside && t.active !== true ? "textOnAccent" : "text"
  s.text(part, "label", { ...words, fill }, [lx, ly], { halo: !inside })
  const left = Math.min(x0, lx)
  const high = Math.min(y, ly)
  s.press(of, [left, high, Math.max(x1, lx + words.width) - left, Math.max(y + h, ly + words.height) - high])
}

/** A section's name, or a row's tasks where the tracks put them. */
const drawRow = (chart: Chart, box: (id: string) => D.Box, { bars, line, name }: Row) => {
  const { head, room, s, top } = chart
  if (name !== undefined) {
    const [, y, , h] = box(line)
    const words = s.words(name, "caption", { weight: 600, width: room, fill: "text2" })
    s.text(line, "label", words, [0, top + y + h - head], { halo: true })
  }
  const moved = Array.map(bars, (b): Bar => {
    const [x, , w] = box(b.part)
    const dx = x + w / 2 - box("plot")[0]
    return { ...b, span: b.span && [b.span[0] + dx, b.span[1] + dx] }
  })
  const places = beside(chart, moved)
  Array.forEach(moved, (b, i) => {
    const [, y, , h] = box(b.part)
    drawTask(chart, b, [top + y, h], places[i])
    if (places[i] === undefined && bars.length > 1) {
      s.say("overlap", `/${b.part}/label`, `${b.part}'s label meets another on its row, with no room beside its bar`)
    }
  })
}

/** A line down for each `vert` task, named under the rows; how many lanes the names take. */
const drawLines = ({ axis, line, model, p, room, s, start }: Chart, bottom: number) => {
  const { g, m } = s
  const lanes: Array<number> = []
  Array.forEach(model.tasks, (t, i) => {
    const part = `tasks/${p.keys[i]}`
    const at = p.tasks[i]?.start
    if (t.vert !== true) return
    if (at === undefined) return s.say("omitted", `/${part}`, `${part} is a line down with no start; not drawn`)
    const x = axis.x(at)
    const words = s.words(t.name, "caption")
    const lx = D.clamp(x - words.width / 2, 0, room - words.width)
    const lane = D.placeLane(lanes, lx, lx + words.width, 2 * g)
    const paint = { stroke: "edge", strokeWidth: m.stroke.emphasis, dash: [4, 3] }
    s.under.path(part, "bar", down(x, start, bottom), paint, { role: "series" })
    s.text(part, "label", words, [lx, bottom + g + lane * line])
    s.press(part, [x, start, 0, bottom - line - g])
  })
  return lanes.length
}

/** A line down from each tick, its label on top and, narrow or where the model asks, again at `foot`. */
const drawTicks = ({ axis, model, room, s, stacked, start }: Chart, bottom: number, foot: number) => {
  Array.forEach(axis.ticks, ({ label, value }, n) => {
    const x = axis.x(globalThis.Number(value))
    const words = s.words(label, "caption", { fill: "text2" })
    const cx = D.clamp(x, words.width / 2, room - words.width / 2)
    const paint = { stroke: "grid", strokeWidth: s.m.stroke.grid }
    s.under.path(undefined, `grid/${n}`, down(Math.round(x) + 0.5, start, bottom), paint, { role: "grid" })
    s.text(undefined, `axis/top/${n}`, words, [cx, 0], { role: "axis", anchor: "middle" })
    if (stacked || model.topAxis === true) {
      s.text(undefined, `axis/foot/${n}`, words, [cx, foot], { role: "axis", anchor: "middle" })
    }
  })
}

export const drawing: Diagram.Drawing<Gantt> = (model, attempt) => {
  const s = S.sheet("gantt", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g } = s
  const { direction, rules = [], spacing } = attempt.settings
  const chart = chartOf(s, model, direction)
  const rows = rowsOf(chart)
  const items = Array.flatMap(rows, (row) => itemsOf(chart, row))
  const gap = { x: 0, y: D.clamp(spacing?.node ?? 4 * g, 0, 240) }
  const plot = { id: "plot", x: { on: "plot" }, y: { on: rows[0]?.line ?? "" }, width: 0, height: 0 }
  const box = s.solve({ x: ["plot"], y: Array.map(rows, (r) => r.line), gap }, [plot, ...items])
  Array.forEach(rules, (r) => {
    if (!Predicate.isTagged(r, "Size") || (r.width ?? r.minWidth ?? r.aspect) === undefined) return
    s.unmet(r, "a bar's width is its time; only a Size rule's height is drawn")
  })

  const bottom = chart.top + Math.max(0, ...Array.map(items, ({ id }) => box(id)[1] + box(id)[3]))
  shadeDays(chart, bottom)
  todayLine(chart, bottom)
  Array.forEach(rows, (row) => drawRow(chart, box, row))
  const lanes = drawLines(chart, bottom)
  drawTicks(chart, bottom, bottom + (lanes > 0 ? g + lanes * chart.line : 0) + 2 * g)
  return s.done({ least: chart.room })
}

export const drawable: Diagram.Drawable<Gantt> = {
  name: "gantt",
  describe,
  drawing,
  forms: /*#__PURE__*/ S.wideNarrow(),
  engines: [],
  lint: [lint],
  collections
}
