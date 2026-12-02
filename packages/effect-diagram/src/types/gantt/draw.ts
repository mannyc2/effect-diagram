/**
 * Gantt, part 2 of 3: the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Rows are tracks: one y line per task row and per section heading, solved by `Track.solve`, so `Order`, `Size`,
 * `Gap` and `Nudge` rules work as in every track type and the rest come back as `unhonored`. Times map through a
 * `Scale` of kind time on plain epoch ms; ticks fit the room and thinning is reported.
 *
 * Sizes come from the look and the settings, not from constants here: the row gap is `layout.spacing.node`
 * (default four grid steps), a bar is as tall as a label line (wide) or three grid steps (narrow) unless a `Size`
 * rule sets its height, and a `Gap` rule holds two rows apart.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): labels beside their bars (right, else left), the axis on top; at most the look's
 *   `maxWidth.gantt` wide.
 * - `narrow` (`direction: TB`), gantt's rail: each label above its bar at the room's width, bars on a shared axis
 *   repeated at the foot.
 *
 * `drawable` holds the Schema-free members (and the lint): `Diagram.drawSync(drawable)` is the plain door, for pages
 * that only draw, and `index.ts` builds the type from it. `draw` is the same door as one function.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { picks, type Selector } from "../../internal/keys.ts"
import * as Pipeline from "../../internal/pipeline.ts"
import * as Run from "../../internal/run.ts"
import * as Time from "../../internal/time.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import * as Scale from "../../Scale.ts"
import * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import * as Track from "../../Track.ts"
import * as Dates from "./dates.ts"
import type { Gantt } from "./model.ts"
import { lint, plan, TICK_INTERVAL } from "./plan.ts"

const fontOf = (m: Look.Metrics, step: keyof Look.Metrics["type"], weight?: number): Text.Font => {
  const s = m.type[step]
  return { ...m.font, size: s.size, weight: weight ?? s.weight, lineHeight: s.line / s.size }
}

const WEEK_STARTS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

type Row =
  | { readonly kind: "section"; readonly line: string; readonly key: string; readonly name: string }
  | { readonly kind: "tasks"; readonly line: string; readonly tasks: Array<number> }

/** Rows in order: tasks with no section, then each section's heading and tasks; compact packs a section's tasks. */
const rowsOf = (
  model: Gantt,
  starts: ReadonlyArray<number | undefined>,
  ends: ReadonlyArray<number | undefined>,
  keys: ReadonlyArray<string>
): Array<Row> => {
  const sections = model.sections ?? []
  const known = new Set(sections.map((s) => s.id))
  const groups: Array<{ readonly key: string | undefined; readonly name: string; readonly tasks: Array<number> }> = [{
    key: undefined,
    name: "",
    tasks: []
  }]
  for (const s of sections) groups.push({ key: s.id, name: s.name, tasks: [] })
  model.tasks.forEach((t, i) => {
    if (t.vert === true) return
    const g = t.section !== undefined && known.has(t.section) ? groups.find((x) => x.key === t.section) : groups[0]
    g!.tasks.push(i)
  })
  const rows: Array<Row> = []
  for (const g of groups) {
    if (g.key !== undefined) {
      rows.push({ kind: "section", line: `sections/${g.key}`, key: `sections/${g.key}`, name: g.name })
    }
    if (model.compact !== true) {
      for (const i of g.tasks) rows.push({ kind: "tasks", line: `tasks/${keys[i]}`, tasks: [i] })
      continue
    }
    const packed: Array<{ end: number; tasks: Array<number> }> = []
    for (const i of g.tasks) {
      const [s, e] = [starts[i], ends[i]]
      const free = s === undefined ? undefined : packed.find((r) => r.end <= s)
      if (free !== undefined && e !== undefined) (free.end = e), free.tasks.push(i)
      else packed.push({ end: e ?? Infinity, tasks: [i] })
    }
    packed.forEach((r, n) => rows.push({ kind: "tasks", line: `rows/${g.key ?? ""}/${n}`, tasks: r.tasks }))
  }
  return rows
}

export const drawing: Diagram.Drawing<Gantt> = (model, context) => {
  const look = context.look
  const m = look.metrics
  const grid = m.space.grid
  const stacked = context.settings.direction === "TB" || context.settings.direction === "BT"
  const room = context.width
  const margin = room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const W = Math.min(room ?? Infinity, m.maxWidth["gantt"] ?? 1200)
  const inner = Math.max(1, W - 2 * margin)
  const problems: Array<Problem.Problem> = []
  const marks: Array<Scene.Mark> = []
  const behind: Array<Scene.Mark> = []
  const tokens = new Set<string>(["canvas"])
  const use = (c: string) => (tokens.add(c), c)
  const fonts = {
    title: fontOf(m, "title"),
    label: fontOf(m, "body"),
    section: fontOf(m, "caption", 600),
    axis: fontOf(m, "caption")
  }
  const text = (
    id: string,
    part: string | undefined,
    role: Scene.Role,
    box: Text.Box,
    font: Text.Font,
    x: number,
    top: number,
    fill: string,
    anchor: Scene.Text["anchor"] = "start"
  ): Scene.Text => ({
    _tag: "Text",
    id,
    role,
    ...(part === undefined ? {} : { part }),
    x,
    y: top + box.ascent,
    lines: box.lines,
    widths: box.widths,
    font,
    anchor,
    paint: { fill: use(fill) }
  })

  // Title, top left, wrapped to the room.
  const title = model.title === undefined || model.title === ""
    ? undefined
    : context.measure({ text: model.title, font: fonts.title, maxWidth: inner })
  if (title !== undefined) marks.push(text("title", undefined, "title", title, fonts.title, margin, margin, "text"))
  const top = margin + (title === undefined ? 0 : title.height + 4 * grid)
  let needed = Math.max(W, title === undefined ? 0 : title.width + 2 * margin)

  // Plan and domain.
  const p = plan(model)
  const keys = p.keys
  const starts = p.tasks.map((t) => t.start)
  const ends = p.tasks.map((t) => t.end)
  let d0 = Infinity
  let d1 = -Infinity
  p.tasks.forEach((t) => {
    if (t.start === undefined || t.end === undefined) return
    d0 = Math.min(d0, t.start, t.end)
    d1 = Math.max(d1, t.start, t.end)
  })
  const dated = Number.isFinite(d0)
  if (!dated) (d0 = p.today), (d1 = p.today + Time.DAY)
  if (d1 <= d0) d1 = d0 + Time.DAY
  const fmt = model.axisFormat !== undefined && model.axisFormat.trim() !== ""
    ? Time.format(model.axisFormat)
    : Time.multiFormat
  const axisWidth = (label: string) => context.measure({ text: label, font: fonts.axis }).width
  const inset = Math.ceil(Math.max(axisWidth(fmt(d0)), axisWidth(fmt(d1))) / 2)
  const [px0, px1] = [margin + inset, Math.max(margin + inset + 1, W - margin - inset)]
  const scale = Scale.make({ kind: "time", domain: [d0, d1], range: [px0, px1] })
  const x = (t: number) => scale.map(t)

  // Ticks: every tickInterval unit (thinned to fit, and said), else round steps that fit.
  let ticks: ReadonlyArray<{ readonly value: number | string; readonly label: string }> = []
  const interval = model.tickInterval === undefined ? null : TICK_INTERVAL.exec(model.tickInterval.trim())
  if (interval !== null) {
    const unit = interval[2] as Time.Unit
    const every = Time.every(
      d0,
      d1,
      unit,
      Number(interval[1]),
      Math.max(0, WEEK_STARTS.indexOf(model.weekday ?? "sunday"))
    )
    if (every === undefined) {
      problems.push({
        code: "thinned-ticks",
        severity: "info",
        at: "/tickInterval",
        message: `tickInterval ${model.tickInterval} gives too many ticks for this chart; round steps are drawn`
      })
    } else {
      const thinned = Scale.thin(scale, every.map((v) => ({ value: v, label: fmt(v) })), axisWidth)
      ticks = thinned.ticks
      problems.push(...thinned.problems.map((q) => ({ ...q, at: "/tickInterval" })))
    }
  }
  if (ticks.length === 0 && dated) {
    const auto = Scale.ticks(scale, { room: px1 - px0, width: axisWidth, format: fmt })
    ticks = auto.ticks
    problems.push(...auto.problems)
  }

  // Sizes from the look and the settings; rules go to the tracks, selectors resolved to task keys first.
  const gap = context.settings.spacing?.node ?? 4 * grid
  const barH = stacked ? 3 * grid : fonts.label.size * (fonts.label.lineHeight ?? 1.4)
  const rules = (context.settings.rules ?? []).map((r): Layout.Rule => {
    if (!("targets" in r) || Array.isArray(r.targets)) return r
    const sel = r.targets as Selector
    return {
      ...r,
      targets: model.tasks.flatMap((t, i) => (picks(sel, "gantt", "tasks", keys[i]!, t) ? [keys[i]!] : []))
    }
  })
  const rows = rowsOf(model, starts, ends, keys)
  const labels = new Map<number, Text.Box>()
  const items: Array<Track.Item> = []
  const headH = fonts.section.size * (fonts.section.lineHeight ?? 1.4)
  for (const row of rows) {
    if (row.kind === "section") {
      items.push({ id: row.key, x: { on: "plot" }, y: { on: row.line }, width: 0, height: headH + 2 * grid })
      continue
    }
    for (const i of row.tasks) {
      const task = model.tasks[i]!
      const box = context.measure({ text: task.name, font: fonts.label, ...(stacked ? { maxWidth: inner } : {}) })
      labels.set(i, box)
      items.push({ id: `tasks/${keys[i]}`, x: { on: "plot" }, y: { on: row.line }, width: 0, height: barH })
      if (stacked) {
        items.push({
          id: `tasks/${keys[i]}/label`,
          x: { on: "plot" },
          y: { on: row.line, side: "before", gap: barH / 2 + grid },
          width: box.width,
          height: box.height
        })
      }
    }
  }
  const solved = Track.solve(
    { x: ["plot"], y: rows.map((r) => r.line), gap: { x: 0, y: gap }, em: fonts.label.size },
    items,
    rules
  )
  for (const r of solved.unhonored) {
    problems.push({
      code: "unhonored",
      severity: "warning",
      at: "/layout/rules",
      message: `a gantt chart does not honour ${r._tag} rules${
        r._tag === "Order" || r._tag === "Size" || r._tag === "Nudge" ? " given as a selector" : ""
      }`,
      related: [JSON.stringify(r)]
    })
  }
  for (const r of solved.unmet) {
    problems.push({
      code: "unmet",
      severity: "warning",
      at: "/layout/rules",
      message: `the ${r._tag} rule from ${"from" in r ? r.from : ""} to ${
        "to" in r ? r.to : ""
      } names a row before its start or no row`,
      related: [JSON.stringify(r)]
    })
  }
  for (const r of rules) {
    if (r._tag === "Size" && (r.width !== undefined || r.minWidth !== undefined || r.aspect !== undefined)) {
      problems.push({
        code: "unmet",
        severity: "info",
        at: "/layout/rules",
        message: "a bar's width is its time; only a Size rule's height is drawn",
        related: [JSON.stringify(r)]
      })
    }
  }

  // Axis band on top, rows below it.
  const axisH = fonts.axis.size * (fonts.axis.lineHeight ?? 1.4)
  const rowsTop = top + axisH + 4 * grid
  // A box's x is its nudge: bars take x from the scale, so only the offset from the plot line is kept.
  const plotX = solved.lines.x.get("plot") ?? 0
  const box = (id: string) => {
    const b = solved.boxes.get(id)!
    return { x: b.x + b.width / 2 - plotX, y: b.y + rowsTop, width: b.width, height: b.height }
  }
  let bottom = rowsTop + solved.height

  // Bars, milestones, labels and press targets.
  const occupied = new Map<string, Array<readonly [number, number]>>()
  const free = (line: string, a: number, b: number) =>
    !(occupied.get(line) ?? []).some(([u, v]) => a < v + grid && u < b + grid)
  const take = (line: string, a: number, b: number) => occupied.set(line, [...(occupied.get(line) ?? []), [a, b]])
  for (const row of rows) {
    if (row.kind !== "tasks") continue
    for (const i of row.tasks) {
      const t = p.tasks[i]!
      if (t.start === undefined || t.end === undefined) continue
      const mid = (x(t.start) + x(t.end)) / 2
      if (model.tasks[i]!.milestone === true) take(row.line, mid - barH / 2, mid + barH / 2)
      else take(row.line, x(t.start), x(t.shownEnd ?? t.end))
    }
  }
  for (const row of rows) {
    if (row.kind === "section") {
      const b = box(row.key)
      const lab = context.measure({ text: row.name, font: fonts.section, maxWidth: inner })
      marks.push(
        text(`${row.key}/label`, row.key, "label", lab, fonts.section, margin, b.y + b.height - headH, "text2")
      )
      continue
    }
    for (const i of row.tasks) {
      const task = model.tasks[i]!
      const key = `tasks/${keys[i]}`
      const lab = labels.get(i)!
      const b = box(key)
      const t = p.tasks[i]!
      const cy = b.y + b.height / 2
      const scheduled = t.start !== undefined && t.end !== undefined
      let [x0, x1] = scheduled ? [x(t.start!), Math.max(x(t.shownEnd ?? t.end!), x(t.start!) + 2)] : [px0, px0]
      x0 += b.x
      x1 += b.x
      const link = task.link === undefined ? {} : { key: task.link }
      let ink = scheduled ? "text" : "text2"
      if (task.milestone === true && scheduled) {
        const mid = (x(t.start!) + x(t.end!)) / 2 + b.x
        const r = b.height / 2
        ;[x0, x1] = [mid - r, mid + r]
        marks.push({
          _tag: "Path",
          id: `${key}/bar`,
          role: "series",
          part: key,
          ...link,
          outline: {
            points: [
              mid,
              cy - r,
              mid,
              cy - r,
              mid + r,
              cy,
              mid + r,
              cy,
              mid + r,
              cy,
              mid,
              cy + r,
              mid,
              cy + r,
              mid,
              cy + r,
              mid - r,
              cy,
              mid - r,
              cy,
              mid - r,
              cy,
              mid,
              cy - r,
              mid,
              cy - r
            ],
            closed: true
          },
          paint: { fill: use("strong") }
        })
      } else if (scheduled) {
        const paint: Scene.Paint = task.crit === true
          ? task.done === true || task.active === true
            ? { fill: use("dangerTint"), stroke: use("danger"), strokeWidth: m.stroke.emphasis }
            : { fill: use("danger") }
          : task.done === true ?
          { fill: use("border") }
          : task.active === true ?
          { fill: use("accentTint"), stroke: use("accentLine"), strokeWidth: m.stroke.emphasis }
          : { fill: use("accent") }
        marks.push({
          _tag: "Rect",
          id: `${key}/bar`,
          role: "series",
          part: key,
          ...link,
          x: x0,
          y: b.y,
          width: x1 - x0,
          height: b.height,
          radius: m.radius.bar,
          paint
        })
      }
      // Label: above the bar (narrow), else beside it (right, then left), else inside a bar long enough to hold it.
      let lx: number
      let ly: number
      if (stacked) {
        lx = margin
        ly = b.y - grid - lab.height
        needed = Math.max(needed, Math.ceil(lx + lab.width + margin))
      } else {
        ly = cy - lab.height / 2
        const pad = m.space.nodePadding[0]
        const right = x1 + pad
        const left = x0 - pad - lab.width
        const inside = task.milestone !== true && task.done !== true && x1 - x0 >= lab.width + 2 * pad
        let halo = true
        if (!scheduled) lx = px0
        else if (right + lab.width <= W - margin && free(row.line, right, right + lab.width)) lx = right
        else if (left >= margin && free(row.line, left, left + lab.width)) lx = left
        else if (inside) {
          lx = x0 + pad
          halo = false
          ink = task.active === true ? "text" : "textOnAccent"
        } else lx = right
        if (halo) take(row.line, lx, lx + lab.width)
        needed = Math.max(needed, Math.ceil(lx + lab.width + margin))
        if (halo) {
          marks.push({
            _tag: "Rect",
            id: `${key}/halo`,
            role: "label",
            part: key,
            x: lx - 2,
            y: ly,
            width: lab.width + 4,
            height: lab.height,
            radius: 2,
            paint: { fill: use("canvas") }
          })
        }
      }
      marks.push(text(`${key}/label`, key, "label", lab, fonts.label, lx, ly, ink))
      // A press target of at least 24 px around the bar and its label.
      const tx0 = Math.min(x0, lx)
      const tx1 = Math.max(x1, lx + lab.width)
      const ty0 = Math.min(b.y, ly)
      const ty1 = Math.max(b.y + b.height, ly + lab.height)
      const [tw, th] = [Math.max(24, tx1 - tx0), Math.max(24, ty1 - ty0)]
      behind.push({
        _tag: "Rect",
        id: key,
        role: "node",
        part: key,
        ...link,
        x: (tx0 + tx1 - tw) / 2,
        y: (ty0 + ty1 - th) / 2,
        width: tw,
        height: th
      })
    }
  }

  // Lines down the chart (vert tasks), labelled under the rows without overlap.
  const vertEnds: Array<number> = []
  model.tasks.forEach((task, i) => {
    const t = p.tasks[i]!
    if (task.vert !== true || t.start === undefined) return
    const key = `tasks/${keys[i]}`
    const vx = x(t.start)
    const lab = context.measure({ text: task.name, font: fonts.axis })
    const lx = Math.min(Math.max(vx - lab.width / 2, margin), W - margin - lab.width)
    let line = 0
    while (line < vertEnds.length && lx < vertEnds[line]! + 2 * grid) line++
    vertEnds[line] = lx + lab.width
    marks.push({
      _tag: "Path",
      id: `${key}/bar`,
      role: "series",
      part: key,
      outline: { points: [vx, top + axisH + grid, vx, top + axisH + grid, vx, bottom, vx, bottom], closed: false },
      paint: { stroke: use("edge"), strokeWidth: m.stroke.emphasis, dash: [4, 3] }
    })
    marks.push(text(`${key}/label`, key, "label", lab, fonts.axis, lx, bottom + grid + line * axisH, "text"))
    behind.push({
      _tag: "Rect",
      id: key,
      role: "node",
      part: key,
      x: vx - 12,
      y: top + axisH + grid,
      width: 24,
      height: bottom - top - axisH - grid
    })
  })
  if (vertEnds.length > 0) bottom += grid + vertEnds.length * axisH

  // Axis: gridlines and labels on top, and at the foot in the narrow form or with topAxis.
  const foot = stacked || model.topAxis === true
  const gridBottom = rowsTop + solved.height
  const axisMarks = (y: number, at: string) =>
    ticks.map((tk, n) => {
      const lab = context.measure({ text: tk.label, font: fonts.axis })
      const cx = Math.min(Math.max(x(Number(tk.value)), margin + lab.width / 2), W - margin - lab.width / 2)
      return text(`axis/${at}/${n}`, undefined, "axis", lab, fonts.axis, cx, y, "text2", "middle")
    })
  for (const [n, tk] of ticks.entries()) {
    const gx = Math.round(x(Number(tk.value))) + 0.5
    behind.push({
      _tag: "Path",
      id: `grid/${n}`,
      role: "grid",
      outline: {
        points: [gx, top + axisH + grid, gx, top + axisH + grid, gx, gridBottom, gx, gridBottom],
        closed: false
      },
      paint: { stroke: use("grid"), strokeWidth: m.stroke.grid }
    })
  }
  marks.push(...axisMarks(top, "top"))
  if (foot && ticks.length > 0) {
    marks.push(...axisMarks(bottom + 2 * grid, "foot"))
    bottom += 2 * grid + axisH
  }

  // Excluded days, shaded behind; the today line.
  if (model.excludes !== undefined && model.excludes.length > 0 && dated) {
    const excluded = Dates.excluder({
      excludes: model.excludes,
      includes: model.includes ?? [],
      weekend: model.weekend ?? "saturday",
      template: p.template
    })
    if ((d1 - d0) / Time.DAY > 366 * 6) {
      problems.push({
        code: "omitted",
        severity: "info",
        at: "/excludes",
        message: "excluded days are not shaded on a chart of six years or more"
      })
    } else if (excluded !== undefined) {
      let run: number | undefined
      for (let day = Time.floor(d0, "day"); day <= d1 + Time.DAY; day += Time.DAY) {
        const off = day <= d1 && excluded(day)
        if (off && run === undefined) run = day
        if (!off && run !== undefined) {
          const [a, b] = [Math.max(px0, x(run)), Math.min(px1, x(day))]
          if (b > a) {
            behind.unshift({
              _tag: "Rect",
              id: `excluded/${run}`,
              role: "grid",
              x: a,
              y: top + axisH + grid,
              width: b - a,
              height: gridBottom - top - axisH - grid,
              paint: { fill: use("subtle") }
            })
          }
          run = undefined
        }
      }
    }
  }
  const marker = model.todayMarker?.trim()
  if (marker !== undefined && marker !== "off") {
    problems.push({
      code: "unhonored",
      severity: "info",
      at: "/todayMarker",
      message: `the today line takes the look's colour; the style "${
        marker.slice(0, 60)
      }" is Mermaid's, kept in the model and not drawn`
    })
  }
  if (model.today !== undefined && marker !== "off" && dated) {
    const tx = x(p.today)
    if (tx >= px0 && tx <= px1) {
      marks.unshift({
        _tag: "Path",
        id: "today",
        role: "decoration",
        outline: {
          points: [tx, top + axisH + grid, tx, top + axisH + grid, tx, gridBottom, tx, gridBottom],
          closed: false
        },
        paint: { stroke: use("danger"), strokeWidth: m.stroke.emphasis }
      })
    }
  }
  const height = Math.ceil(bottom + margin)
  const width = Math.ceil(stacked ? Math.max(W, needed) : needed)
  return Run.done({
    type: "gantt",
    width,
    height,
    marks: [...behind, ...marks],
    title: model.title ?? "",
    description: model.description ?? describe(model),
    provisional: false,
    fit: {
      form: "as-is",
      tried: [],
      given: room,
      needed: width,
      scale: 1,
      smallestText: fonts.axis.size,
      changes: [],
      problems: []
    },
    look: look.name,
    palette: Scene.paletteOf(look, tokens),
    engine: "tracks",
    layout: problems,
    points: {}
  })
}

/** Alt text: the title, the counts, the span, and the first tasks. */
export const describe = (model: Gantt): string => {
  const p = plan(model)
  const head = model.title === undefined ? "A Gantt chart" : `${model.title}: a Gantt chart`
  const dated = p.tasks.filter((t) => t.start !== undefined && t.end !== undefined)
  const day = (t: number) => Time.format("%Y-%m-%d")(t)
  const span = dated.length === 0
    ? ""
    : ` from ${day(Math.min(...dated.map((t) => t.start!)))} to ${day(Math.max(...dated.map((t) => t.end!)))}`
  const sections = model.sections?.length ?? 0
  const first = model.tasks.slice(0, 4).map((t, i) => {
    const q = p.tasks[i]!
    return q.start === undefined ? `${t.name} (no date)` : `${t.name} ${day(q.start)}`
  }).join("; ")
  return `${head} of ${model.tasks.length} tasks${sections > 0 ? ` in ${sections} sections` : ""}${span}${
    first === "" ? "" : `: ${first}`
  }.`
}

export const forms: ReadonlyArray<Fit.Form<Gantt>> = [
  { name: "wide", settings: () => ({ direction: "LR" }) },
  { name: "narrow", settings: () => ({ direction: "TB" }) }
]

/** Tracks are not an engine of the layered kind: a gantt chart offers none. */
export const engines: ReadonlyArray<Layout.Engine> = []

export const lints: ReadonlyArray<Diagram.Lint<Gantt>> = [lint]

/** The Schema-free members, the lint with them: `Diagram.drawSync(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Gantt> = { name: "gantt", drawing, forms, engines, lint: lints }

/** The plain door, Schema-free: what `Diagram.drawSync(drawable)` does. */
export const draw = (
  model: Gantt,
  options?: Diagram.DrawOptions & { readonly measure?: Text.Measure | undefined }
): Diagram.Drawn => Pipeline.drawSync(drawable, model, options)
