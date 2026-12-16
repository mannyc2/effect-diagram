/**
 * Gantt, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Rows are tracks: one y line per task row and per section heading, solved by `Track.solve` with the author's rules
 * as written (targets named by task and section ids or selectors, `Nudge` in em), so `Order`, `Size`, `Gap` and
 * `Nudge` work as in every track type and the rest come back as `unhonored`. Times map through a `Scale` of kind
 * time on plain epoch ms; ticks fit the room, and a coarser step or a dropped authored tick is `thinned-ticks`.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Sizes come from the look and the settings: the row gap is `layout.spacing.node` (default four grid steps), a bar
 * is as tall as a label line (wide) or three grid steps (narrow) unless a `Size` rule sets its height.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): labels beside their bars (right, else left, else inside), the axis on top; at most
 *   the look's `maxWidth.gantt` wide.
 * - `narrow` (`direction: TB`), gantt's rail: each label above its bar at the room's width, the axis repeated at
 *   the foot.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import * as Scale from "@effect-diagram/scale/Scale"
import * as Time from "@effect-diagram/scale/Time"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Dates from "./dates.ts"
import type { Gantt, Task } from "./model.ts"
import { lint, type Plan, plan, TICK_INTERVAL } from "./plan.ts"

type Fonts = {
  readonly label: Text.Font
  readonly section: Text.Font
  readonly axis: Text.Font
}
/** What every part of the drawing reads, and the marks and problems it adds to. */
type G = { readonly model: Gantt; readonly context: Diagram.DrawEnv; readonly p: Plan; readonly m: Look.Metrics } & {
  readonly fonts: Fonts
  readonly stacked: boolean
  readonly margin: number
  readonly W: number
  readonly inner: number
  readonly grid: number
  readonly marks: Array<Scene.Mark>
  readonly behind: Array<Scene.Mark>
  readonly problems: Array<Problem.Problem>
  needed: number
}
type Axis = { readonly x: (t: number) => number; readonly px0: number; readonly px1: number } & {
  readonly d0: number
  readonly d1: number
  readonly dated: boolean
  readonly ticks: ReadonlyArray<Scale.Tick>
}
/** A row: a section's heading (`head`), or the tasks on one line. */
type Row = { readonly line: string; readonly head?: string; readonly tasks: ReadonlyArray<number> }
type Span = readonly [number, number]
type Rows = { readonly rows: ReadonlyArray<Row>; readonly labels: ReadonlyMap<number, K.Measured> } & {
  readonly box: (id: string) => D.Box
  readonly top: number
  readonly bottom: number
  readonly barH: number
  readonly headH: number
}

const WEEK_STARTS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const UNITS = ["millisecond", "second", "minute", "hour", "day", "week", "month"] as const

const label = (G: G, text: string, font: Text.Font, maxWidth?: number): K.Measured => ({
  box: G.context.measure(maxWidth === undefined ? { text, font } : { text, font, maxWidth }),
  font
})

/** A label on a canvas-coloured halo, so the lines behind it stop short of its words. */
const haloed = (G: G, part: string, lab: K.Measured, at: readonly [number, number], ink = "text") => {
  G.marks.push(
    ...D.halo(`${part}/label`, part, lab.box, lab.font, at, {
      fill: ink,
      px: 2,
      py: 0,
      radius: 2,
      backId: `${part}/halo`
    })
  )
}

/** Whether a run across meets one taken, within `pad`. */
const meets = (taken: ReadonlyArray<Span>, [a, b]: Span, pad: number) =>
  Array.some(taken, ([u, v]) => a < v + pad && u < b + pad)

/** A task's bar across, none while it is unscheduled; a milestone is a diamond `h` wide. */
const spanOf = (G: G, A: Axis, i: number, h: number, dx = 0): Span | undefined => {
  const q = G.p.tasks[i]
  if (q?.start === undefined || q.end === undefined) return undefined
  const [s, e, mid] = [A.x(q.start) + dx, A.x(q.shownEnd ?? q.end) + dx, (A.x(q.start) + A.x(q.end)) / 2 + dx]
  return G.model.tasks[i]?.milestone === true ? [mid - h / 2, mid + h / 2] : [s, Math.max(e, s + 2)]
}

/** Where a label `w` wide goes, wide: right of its bar, else left, meeting nothing taken; else inside; else none. */
const beside = (G: G, taken: ReadonlyArray<Span>, [x0, x1]: Span, w: number, t: Task | undefined) => {
  const [pad, free] = [G.m.space.nodePadding[0], (a: number) => !meets(taken, [a, a + w], G.grid)]
  if (x1 + pad + w <= G.W - G.margin && free(x1 + pad)) return x1 + pad
  if (x0 - pad - w >= G.margin && free(x0 - pad - w)) return x0 - pad - w
  return t?.milestone !== true && t?.done !== true && x1 - x0 >= w + 2 * pad ? x0 + pad : undefined
}

/**
 * Rows in order: tasks with no section, then each section's heading and tasks. Compact, in the wide form only (narrow,
 * each label has the room's width above its own bar), puts a task on the first row where its bar meets no bar and
 * every label of the row still goes beside or inside its bar meeting nothing, placed as `bars` places them (every bar
 * first, then each label in turn); else on a row of its own.
 */
const rowsOf = (G: G, A: Axis, labels: ReadonlyMap<number, K.Measured>, h: number): Array<Row> => {
  const { model, p, stacked } = G
  const fits = (spans: ReadonlyArray<Span>, tasks: ReadonlyArray<number>) => {
    const taken = [...spans]
    return Array.every(tasks, (i, k) => {
      const [span, w] = [spans[k] ?? ([0, 0] as const), labels.get(i)?.box.width ?? 0]
      const lx = beside(G, taken, span, w, model.tasks[i])
      if (lx !== undefined && lx !== span[0] + G.m.space.nodePadding[0]) taken.push([lx, lx + w])
      return lx !== undefined
    })
  }
  const groups: Array<{ readonly id?: string; readonly name: string; readonly tasks: Array<number> }> = [
    { name: "", tasks: [] },
    ...Array.map(model.sections ?? [], (s) => ({ id: s.id, name: s.name, tasks: [] }))
  ]
  Array.forEach(model.tasks, (t, i) => {
    if (t.vert === true) return
    const own = Array.findFirst(groups, (g) => g.id !== undefined && g.id === t.section)
    Option.getOrElse(own, () => groups[0])?.tasks.push(i)
  })
  return Array.flatMap(groups, (g) => {
    const head: Array<Row> = g.id === undefined ? [] : [{ line: `sections/${g.id}`, head: g.name, tasks: [] }]
    if (model.compact !== true || stacked) {
      return [...head, ...Array.map(g.tasks, (i) => ({ line: `tasks/${p.keys[i]}`, tasks: [i] }))]
    }
    const packed: Array<{ spans: Array<Span>; tasks: Array<number> }> = []
    for (const i of g.tasks) {
      const span = spanOf(G, A, i, h)
      const row = span === undefined
        ? Option.none()
        : Array.findFirst(packed, (r) => !meets(r.spans, span, 0) && fits([...r.spans, span], [...r.tasks, i]))
      if (span !== undefined && Option.isSome(row)) {
        row.value.spans.push(span)
        row.value.tasks.push(i)
      } else packed.push({ spans: [span ?? ([-Infinity, Infinity] as const)], tasks: [i] }) // unscheduled: shares nothing
    }
    return [...head, ...Array.map(packed, (r, n) => ({ line: `rows/${g.id ?? ""}/${n}`, tasks: r.tasks }))]
  })
}

/** The times the scheduled tasks span, a day at least, and whether any is scheduled (else today, for a day). */
const tasksSpan = (p: Plan): readonly [number, number, boolean] => {
  const times = Array.flatMap(p.tasks, (t) => (t.start === undefined || t.end === undefined ? [] : [t.start, t.end]))
  const dated = times.length > 0
  const d0 = dated ? Number.ReducerMin.combineAll(times) : p.today
  const hi = dated ? Number.ReducerMax.combineAll(times) : d0
  return [d0, hi <= d0 ? d0 + Time.DAY : hi, dated]
}

/**
 * The time axis's ends: the tasks' span, widened to the model's `domain` where it has one (a shared scale's), whose
 * ends are read low first. With no task scheduled the domain alone, a day at least: not today's day.
 */
const domainOf = (p: Plan, domain: Gantt["domain"]): readonly [number, number, boolean] => {
  const [d0, d1, dated] = tasksSpan(p)
  if (domain === undefined) return [d0, d1, dated]
  const [lo, hi] = domain[0] <= domain[1] ? domain : [domain[1], domain[0]]
  return dated ? [Math.min(d0, lo), Math.max(d1, hi), true] : [lo, hi <= lo ? lo + Time.DAY : hi, true]
}

/**
 * The times a gantt's tasks span, as its time axis shows them before any shared scale: what siblings share. None
 * when no task is scheduled, as its axis would be its today's day, which no sibling shares.
 */
export const timeSpan = (model: Gantt): readonly [number, number] | undefined => {
  const [d0, d1, dated] = tasksSpan(plan(model))
  return dated ? [d0, d1] : undefined
}

/** `tickInterval`'s ticks over the times, weeks starting on `weekday`; undefined for none, or too many (reported). */
const intervalOf = (G: G, d0: number, end: number): ReadonlyArray<number> | undefined => {
  const { model, problems } = G
  const interval = TICK_INTERVAL.exec(String.trim(model.tickInterval ?? ""))
  const unit = Option.getOrUndefined(Array.findFirst(UNITS, (u) => u === interval?.[2]))
  if (unit === undefined) return undefined
  // Weeks start on `weekday`: Sunday weeks of the times as many days earlier, moved back.
  const shift = unit === "week" ? Math.max(0, WEEK_STARTS.indexOf(model.weekday ?? "sunday")) * Time.DAY : 0
  const every = Option.getOrUndefined(
    Option.map(
      Time.every(d0 - shift, end - shift, unit, globalThis.Number(interval?.[1])),
      (ts) => Array.map(ts, (t) => t + shift)
    )
  )
  if (every === undefined) {
    const message = `tickInterval ${model.tickInterval} gives too many ticks for this chart; round steps are drawn`
    problems.push(Problem.make("thinned-ticks", "/tickInterval", message))
  }
  return every
}

/** The time axis: the scale over every scheduled task, and its ticks (`tickInterval`'s, thinned, else round steps). */
const axisOf = (G: G): Axis => {
  const { model, p, margin, W, problems } = G
  const [d0, end, dated] = domainOf(p, model.domain)
  const fmt = String.hasNonWhitespace(model.axisFormat ?? "") ? Time.format(model.axisFormat ?? "") : Time.multiFormat
  const wide = (text: string) => G.context.measure({ text, font: G.fonts.axis }).width
  const inset = Math.ceil(Math.max(wide(fmt(d0)), wide(fmt(end))) / 2)
  const [px0, px1] = [margin + inset, Math.max(margin + inset + 1, W - margin - inset)]
  const scale = Scale.make({ kind: "time", domain: [d0, end], range: [px0, px1] })
  const every = intervalOf(G, d0, end)
  const given = every === undefined
    ? undefined
    : Scale.thin(scale, Array.map(every, (v) => ({ value: v, label: fmt(v) })), wide)
  problems.push(...Array.map(given?.problems ?? [], (q) => ({ ...q, at: "/tickInterval" })))
  const auto = given !== undefined && given.ticks.length > 0 || !dated
    ? undefined
    : Scale.ticks(scale, { room: px1 - px0, width: wide, format: fmt })
  problems.push(...(auto?.problems ?? []))
  return { x: (t) => scale.map(t), px0, px1, d0, d1: end, dated, ticks: auto?.ticks ?? given?.ticks ?? [] }
}

/** The rows as tracks: one line per row, the bars and (narrow) the labels above them as items, the rules solved. */
const tracksOf = (G: G, A: Axis, top: number): Rows => {
  const { model, p, fonts, grid, stacked } = G
  const [barH, headH] = [stacked ? 3 * grid : K.lineHeight(fonts.label), K.lineHeight(fonts.section)]
  const labels = new Map(
    Array.map(model.tasks, (t, i) => [i, label(G, t.name, fonts.label, stacked ? G.inner : undefined)])
  )
  const rows = rowsOf(G, A, labels, barH)
  const items = Array.flatMap(rows, (row): Array<Track.Item> => {
    if (row.head !== undefined) {
      return [{ id: row.line, x: { on: "plot" }, y: { on: row.line }, width: 0, height: headH + 2 * grid }]
    }
    return Array.flatMap(row.tasks, (i): Array<Track.Item> => {
      const [lab = label(G, "", fonts.label), id] = [labels.get(i), `tasks/${p.keys[i]}`]
      const bar: Track.Item = { id, x: { on: "plot" }, y: { on: row.line }, width: 0, height: barH }
      if (!stacked) return [bar]
      const y = { on: row.line, side: "before" as const, gap: barH / 2 + grid }
      return [bar, { id: `${id}/label`, x: { on: "plot" }, y, width: lab.box.width, height: lab.box.height }]
    })
  })
  const names = K.namer("gantt", keyedOf(G))
  const rules = G.context.settings.rules ?? []
  const gap = { x: 0, y: Number.clamp(G.context.settings.spacing?.node ?? 4 * grid, { minimum: 0, maximum: 240 }) }
  const { solved, problems } = K.solve({ x: ["plot"], y: Array.map(rows, (r) => r.line), gap }, items, rules, {
    type: "gantt",
    names,
    em: fonts.label.size
  })
  G.problems.push(...problems)
  Array.forEach(rules, (r, i) => {
    const at = `/layout/rules/${i}`
    if (
      r._tag !== "Size" || (r.width === undefined && r.minWidth === undefined && r.aspect === undefined) ||
      Array.some(problems, (q) => q.code === "unmet" && q.at === at)
    ) return
    G.problems.push(Problem.removable("unmet", at, "a bar's width is its time; only a Size rule's height is drawn"))
  })
  const rowsTop = top + K.lineHeight(fonts.axis) + 4 * grid
  const plotX = solved.lines.x.get("plot") ?? 0
  const box = (id: string): D.Box => {
    const b = solved.boxes.get(id) ?? { x: plotX, y: 0, width: 0, height: 0 }
    return [b.x + b.width / 2 - plotX, b.y + rowsTop, b.width, b.height]
  }
  return { rows, labels, box, top: rowsTop, bottom: rowsTop + solved.height, barH, headH }
}

/** Each task and section as rules and the look name it. */
const keyedOf = ({ model, p }: G): ReadonlyArray<D.Named> => [
  ...Array.map(model.tasks, (t, i) => ["tasks", p.keys[i] ?? "", t, `tasks/${p.keys[i]}`] as const),
  ...Array.map(model.sections ?? [], (s) => ["sections", s.id, s, `sections/${s.id}`] as const)
]

const paintOf = (t: Task, m: Look.Metrics): Scene.Paint => {
  const ring = (fill: string, stroke: string) => ({ fill, stroke, strokeWidth: m.stroke.emphasis })
  if (t.crit === true) return t.done === true || t.active === true ? ring("dangerTint", "danger") : { fill: "danger" }
  return t.done === true
    ? { fill: "border" }
    : t.active === true
    ? ring("accentTint", "accentLine")
    : { fill: "accent" }
}

/** A task's bar, in its paint, or a diamond for a milestone; nothing for a task with no dates. */
const barMarks = (
  G: G,
  [key, t, span]: readonly [string, Task, Span | undefined],
  [y, h]: readonly [number, number],
  link: { readonly key?: string }
): Array<Scene.Mark> => {
  if (span === undefined) return []
  const [x0, x1] = span
  if (t.milestone === true) {
    const [c, r, cy] = [(x0 + x1) / 2, h / 2, y + h / 2]
    const diamond = D.poly([c, cy - r, x1, cy, c, cy + r, x0, cy, c, cy - r])
    return [{ ...D.path(`${key}/bar`, "series", key, diamond, { fill: "strong" }, true), ...link }]
  }
  return [{ ...D.rect(`${key}/bar`, "series", key, [x0, y, x1 - x0, h], paintOf(t, G.m), G.m.radius.bar), ...link }]
}

/**
 * Where a label goes across the wide form, its ink, and whether it is haloed: beside its bar where nothing is, in
 * it when it fits there (on the bar's own ink, no halo), else after it, reported when it meets another there.
 */
const besideBar = (
  G: G,
  A: Axis,
  [key, t, span]: readonly [string, Task, Span | undefined],
  mine: ReadonlyArray<Span>,
  w: number
): readonly [number, string, boolean] => {
  if (span === undefined) return [A.px0, "text2", true]
  const pad = G.m.space.nodePadding[0]
  const lx = beside(G, mine, span, w, t) ?? span[1] + pad
  if (lx === span[0] + pad) return [lx, t.active === true ? "text" : "textOnAccent", false]
  if (meets(mine, [lx, lx + w], 0)) {
    const message = `${key}'s label meets another bar or label on its row, with no room beside its bar`
    G.problems.push(Problem.make("overlap", `/${key}/label`, message))
  }
  return [lx, "text", true]
}

/** Bars and milestones, each label beside its bar (narrow: above it) where nothing else is, and a press target. */
const bars = (G: G, A: Axis, R: Rows) => {
  const { model, p, grid, margin, stacked, fonts } = G
  const taken = new Map<string, Array<Span>>()
  const take = (line: string, a: number, b: number) => {
    const held = taken.get(line)
    if (held === undefined) taken.set(line, [[a, b]])
    else held.push([a, b])
  }
  const spans = new Map<number, Span>()
  for (const row of R.rows) {
    for (const i of row.tasks) {
      const [dx, , , h] = R.box(`tasks/${p.keys[i]}`)
      const span = spanOf(G, A, i, h, dx)
      if (span === undefined) continue
      spans.set(i, span)
      take(row.line, ...span)
    }
  }
  for (const row of R.rows) {
    if (row.head !== undefined) {
      const [, y, , h] = R.box(row.line)
      haloed(G, row.line, label(G, row.head, fonts.section, G.inner), [margin, y + h - R.headH], "text2")
    }
    for (const i of row.tasks) {
      const [t, lab, span] = [model.tasks[i], R.labels.get(i), spans.get(i)]
      const key = `tasks/${p.keys[i]}`
      const [, y, , h] = R.box(key)
      if (t === undefined || lab === undefined) continue
      const [x0, x1] = span ?? [A.px0, A.px0]
      const [cy, link, w] = [y + h / 2, t.link === undefined ? {} : { key: t.link }, lab.box.width]
      G.marks.push(...barMarks(G, [key, t, span], [y, h], link))
      let [lx, ly, ink, halo] = [margin, y - grid - lab.box.height, span === undefined ? "text2" : "text", true]
      if (!stacked) {
        ly = cy - lab.box.height / 2
        ;[lx, ink, halo] = besideBar(G, A, [key, t, span], taken.get(row.line) ?? [], w)
      }
      if (halo) take(row.line, lx, lx + w)
      G.needed = Math.max(G.needed, Math.ceil(lx + w + margin))
      if (halo) haloed(G, key, lab, [lx, ly], ink)
      else G.marks.push(K.text(`${key}/label`, key, "label", lab, [lx, ly], ink))
      const [tx0, tx1, ty0, ty1] = [
        Math.min(x0, lx),
        Math.max(x1, lx + w),
        Math.min(y, ly),
        Math.max(y + h, ly + lab.box.height)
      ]
      const [tw, th] = [Math.max(24, tx1 - tx0), Math.max(24, ty1 - ty0)]
      G.behind.push({ ...D.rect(key, "node", key, [(tx0 + tx1 - tw) / 2, (ty0 + ty1 - th) / 2, tw, th]), ...link })
    }
  }
}

/** Lines down the chart (vert tasks), labelled under the rows without overlap; returns the new foot. */
const verts = (G: G, A: Axis, R: Rows, y0: number): number => {
  const { model, p, fonts, grid, margin, W } = G
  const ends: Array<number> = []
  const lineH = K.lineHeight(fonts.axis)
  Array.forEach(model.tasks, (t, i) => {
    const s = p.tasks[i]?.start
    if (t.vert === true && s === undefined) {
      G.problems.push(
        Problem.make(
          "omitted",
          `/tasks/${p.keys[i]}`,
          `task ${p.keys[i]} is a line down the chart with no start; not drawn`
        )
      )
    }
    if (t.vert !== true || s === undefined) return
    const [key, vx, lab] = [`tasks/${p.keys[i]}`, A.x(s), label(G, t.name, fonts.axis)]
    const lx = Number.clamp(vx - lab.box.width / 2, { minimum: margin, maximum: W - margin - lab.box.width })
    const n = D.placeLane(ends, lx, lx + lab.box.width, 2 * grid)
    const paint = { stroke: "edge", strokeWidth: G.m.stroke.emphasis, dash: [4, 3] }
    G.behind.push(D.path(`${key}/bar`, "series", key, D.poly([vx, y0, vx, R.bottom]), paint))
    G.marks.push(K.text(`${key}/label`, key, "label", lab, [lx, R.bottom + grid + n * lineH]))
    G.behind.push(D.rect(key, "node", key, [vx - 12, y0, 24, R.bottom - y0]))
  })
  return ends.length > 0 ? R.bottom + grid + ends.length * lineH : R.bottom
}

/** Gridlines, the axis labels on top and (narrow, or `topAxis`) at the foot; returns the new foot. */
const axis = (G: G, A: Axis, R: Rows, [top, y0, bottom]: readonly [number, number, number]): number => {
  const { fonts, margin, W, grid } = G
  const labs = Array.map(A.ticks, (tk) => label(G, tk.label, fonts.axis))
  const at = (y: number, where: string) =>
    Array.map(A.ticks, (tk, n) => {
      const lab = labs[n] ?? label(G, tk.label, fonts.axis)
      const cx = Number.clamp(A.x(globalThis.Number(tk.value)), {
        minimum: margin + lab.box.width / 2,
        maximum: W - margin - lab.box.width / 2
      })
      return K.text(`axis/${where}/${n}`, undefined, "axis", lab, [cx, y], "text2", "middle")
    })
  Array.forEach(A.ticks, (tk, n) => {
    const gx = Math.round(A.x(globalThis.Number(tk.value))) + 0.5
    G.behind.push(
      D.path(`grid/${n}`, "grid", undefined, D.poly([gx, y0, gx, R.bottom]), {
        stroke: "grid",
        strokeWidth: G.m.stroke.grid
      })
    )
  })
  G.marks.push(...at(top, "top"))
  if ((!G.stacked && G.model.topAxis !== true) || A.ticks.length === 0) return bottom
  G.marks.push(...at(bottom + 2 * grid, "foot"))
  return bottom + 2 * grid + K.lineHeight(fonts.axis)
}

/** Excluded days shaded behind the rows, and the today line. */
const shade = (G: G, A: Axis, R: Rows, y0: number) => {
  const { model, p } = G
  const excluded = A.dated ? Dates.excluder(model, p.template) : undefined
  if (excluded !== undefined && (A.d1 - A.d0) / Time.DAY > 366 * 6) {
    G.problems.push(
      Problem.make("omitted", "/excludes", "excluded days are not shaded on a chart of six years or more")
    )
  } else if (excluded !== undefined) {
    let run: number | undefined
    for (let day = Time.floor(A.d0, "day"); day <= A.d1 + Time.DAY; day += Time.DAY) {
      const off = day <= A.d1 && excluded(day)
      if (off && run === undefined) run = day
      if (off || run === undefined) continue
      const [a, b] = [Math.max(A.px0, A.x(run)), Math.min(A.px1, A.x(day))]
      if (b > a) {
        G.behind.unshift(
          D.rect(`excluded/${run}`, "grid", undefined, [a, y0, b - a, R.bottom - y0], { fill: "subtle" })
        )
      }
      run = undefined
    }
  }
  const marker = model.todayMarker === undefined ? undefined : String.trim(model.todayMarker)
  if (marker !== undefined && marker !== "off") {
    const message = `the today line takes the look's colour; the style "${
      String.slice(marker, 0, 60)
    }" is Mermaid's, kept and not drawn`
    G.problems.push(Problem.make("unhonored", "/todayMarker", message))
  }
  const tx = A.x(p.today)
  if (model.today === undefined || marker === "off" || !A.dated || tx < A.px0 || tx > A.px1) return
  G.marks.unshift(
    D.path("today", "decoration", undefined, D.poly([tx, y0, tx, R.bottom]), {
      stroke: "danger",
      strokeWidth: G.m.stroke.emphasis
    })
  )
}

export const drawing: Diagram.Drawing<Gantt> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = D.marginOf(m, room, true)
  const W = Math.min(room ?? Infinity, m.maxWidth["gantt"] ?? 1200)
  const fonts = {
    label: D.fontOf(m, "body"),
    section: D.fontOf(m, "caption", { weight: 600 }),
    axis: D.fontOf(m, "caption")
  }
  const stacked = context.settings.direction === "TB" || context.settings.direction === "BT"
  const base = { model, context, p: plan(model), m, fonts, stacked, margin, W, inner: Math.max(1, W - 2 * margin) }
  const G: G = { ...base, grid: m.space.grid, marks: [], behind: [], problems: [], needed: W }
  const [title, top] = K.heading(K.measurer(context.measure), m, model.title, [margin, W], G.marks)
  G.needed = Math.max(W, title === undefined ? 0 : title.box.width + 2 * margin)
  const A = axisOf(G)
  const R = tracksOf(G, A, top)
  const y0 = top + K.lineHeight(fonts.axis) + G.grid
  bars(G, A, R)
  const bottom = axis(G, A, R, [top, y0, verts(G, A, R, y0)])
  shade(G, A, R, y0)
  const [size, desc] = [
    [stacked ? Math.max(W, G.needed) : G.needed, bottom + margin] as const,
    model.description ?? describe(model)
  ]
  return Kernel.done(
    K.finish("gantt", context, size, [...G.behind, ...G.marks], model, desc, G.problems)
  )
}

/** Alt text: the title, the counts, the span, and the first tasks. */
export const describe = (model: Gantt): string => {
  const p = plan(model)
  const head = model.title === undefined ? "A Gantt chart" : `${model.title}: a Gantt chart`
  const day = Time.format("%Y-%m-%d")
  const starts = Array.flatMap(p.tasks, (t) => (t.start === undefined || t.end === undefined ? [] : [t.start]))
  const ends = Array.flatMap(p.tasks, (t) => (t.start === undefined || t.end === undefined ? [] : [t.end]))
  const span = starts.length === 0
    ? ""
    : ` from ${day(Number.ReducerMin.combineAll(starts))} to ${day(Number.ReducerMax.combineAll(ends))}`
  const sections = model.sections?.length ?? 0
  const first = Array.join(
    Array.map(model.tasks.slice(0, 4), (t, i) => {
      const s = p.tasks[i]?.start
      return s === undefined ? `${t.name} (no date)` : `${t.name} ${day(s)}`
    }),
    "; "
  )
  const within = sections > 0 ? ` in ${D.counted(sections, "section", "sections")}` : ""
  return `${head} of ${D.counted(model.tasks.length, "task", "tasks")}${within}${span}${
    first === "" ? "" : `: ${first}`
  }.`
}

/** Wide, then narrow; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<Gantt>> = /*#__PURE__*/ K.wideNarrow()

/** None: gantt lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members, the lint with them: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Gantt> = { name: "gantt", drawing, forms, engines, lint: [lint] }
