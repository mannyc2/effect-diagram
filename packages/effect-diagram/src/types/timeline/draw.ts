/**
 * Timeline, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Periods are tracks: a line per period, solved by `Track.solve` with the author's rules as written (targets named
 * by period and section ids or selectors), so `Order` sorts periods, `Gap` and `Size` widen them and `Nudge` moves
 * them; the rest come back `unhonored`. Periods and events are boxes of one width: the widest words, between 10 em
 * and the look's label wrap, so a long event wraps instead of widening its period.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): periods across under their sections, the arrow of time under them and each period's
 *   events stacked below, as Mermaid draws it.
 * - `narrow` (`direction: TB`): periods down, a section's name across the row before its periods, and each period's
 *   events at its right, past the arrow.
 *
 * A section outlines itself and its periods in a categorical colour; without sections each period takes its own.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { keysOf } from "../../internal/keys.ts"
import * as K from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Track from "../../Track.ts"
import type { Timeline } from "./model.ts"

type Run = { readonly section: string; readonly line: string; readonly at: Array<number>; name?: K.Measured }

export const drawing: Diagram.Drawing<Timeline> = (model, context) => {
  const [m, room, stacked] = [context.look.metrics, context.width, context.settings.direction === "TB"]
  const margin = room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const [grid, marks, behind]: [number, Array<Scene.Mark>, Array<Scene.Mark>] = [m.space.grid, [], []]
  const [px, py, gap] = [3 * grid, 2 * grid, { x: (stacked ? 8 : 3) * grid, y: (stacked ? 3 : 8) * grid }]
  const fonts = { period: K.fontOf(m, "body", 600), event: K.fontOf(m, "caption") }
  const [em, ps, sections, measure] = [
    fonts.period.size,
    model.periods,
    model.sections ?? [],
    K.measurer(context.measure)
  ]
  const [title, top] = K.heading(measure, m, model.title, [margin, room], marks)
  const keys = keysOf(ps, { key: "periods", id: "id" })
  const lineOf = (i: number) => `periods/${keys[i]}`
  // Words at their own width first; every box takes the widest, from 10 em to the look's wrap (half the room, down).
  const texts = ps.map((p) => [p.name, ...(p.events ?? [])])
  const natural = texts.map((row) => row.map((t, j) => measure(t, j === 0 ? fonts.period : fonts.event)))
  const half = room === undefined || !stacked ? Infinity : (room - 2 * margin - gap.x) / 2 - 2 * px
  const W = Math.max(
    6 * em,
    Math.min(m.label.wrap * em, half, Math.max(10 * em, ...natural.flat().map((t) => t.box.width)))
  )
  const words = natural.map((row, i) =>
    row.map((t, j) => (t.box.width <= W ? t : measure(texts[i]?.[j] ?? "", t.font, W)))
  )
  const [colW, boxH, runs] = [W + 2 * px, (t: K.Measured) => t.box.height + 2 * py, new Array<Run>()]
  for (const [i, p] of ps.entries()) {
    const [last, again] = [runs.at(-1), runs.some((r) => r.section === p.section)]
    if (p.section === undefined) continue
    if (last?.section === p.section && last.at.at(-1) === i - 1) last.at.push(i)
    else runs.push({ section: p.section, line: `sections/${p.section}${again ? `/${i}` : ""}`, at: [i] })
  }
  for (const r of runs) {
    const span = stacked ? 2 * colW + gap.x : r.at.length * (colW + gap.x) - gap.x
    r.name = measure(sections.find((s) => s.id === r.section)?.name ?? r.section, fonts.period, span - 2 * px)
  }
  const ph = Math.max(0, ...words.map(([w]) => (w === undefined ? 0 : boxH(w))))
  const sh = Math.max(0, ...runs.map((r) => (r.name === undefined ? 0 : boxH(r.name))))
  const on = (major: string, minor: string): Pick<Track.Item, "x" | "y"> =>
    stacked
      ? { x: { on: minor }, y: { on: major, side: "after" } }
      : { x: { on: major }, y: { on: minor, side: "after" } }
  const [items, major]: [Array<Track.Item>, Array<string>] = [[], []]
  for (const [i, [, ...evs]] of words.entries()) {
    const run = runs.find((r) => r.at[0] === i)
    if (run !== undefined && stacked) major.push(run.line)
    if (run !== undefined) {
      items.push({
        id: run.line,
        ...(stacked ? on(run.line, "periods") : on(lineOf(i), "sections")),
        width: 0,
        height: sh
      })
    }
    major.push(lineOf(i))
    items.push({ id: lineOf(i), ...on(lineOf(i), "periods"), width: colW, height: ph })
    const height = evs.reduce((a, t) => a + boxH(t) + 2 * grid, -2 * grid)
    if (evs.length > 0) items.push({ id: `${lineOf(i)}/events`, ...on(lineOf(i), "events"), width: colW, height })
  }
  const ids = (id: string) => {
    const [i, own] = [keys.indexOf(id), runs.filter((r) => r.section === id).map((r) => r.line)]
    return i >= 0 ? [lineOf(i)] : own.length > 0 ? own : /^(periods|sections)\//.test(id) ? [id] : []
  }
  const names = K.namer("timeline", ids, [
    ...sections.map((s) => ["sections", s.id, s, `sections/${s.id}`] as const),
    ...ps.map((p, i) => ["periods", keys[i] ?? "", p, lineOf(i)] as const)
  ])
  const tracks: Track.Tracks = stacked
    ? { x: ["periods", "events"], y: major, gap }
    : { x: major, y: [...(runs.length > 0 ? ["sections"] : []), "periods", "events"], gap }
  const rules = context.settings.rules ?? []
  const { solved, problems } = K.solve(tracks, items, rules, { type: "timeline", names, em })
  const X = (l: string) => margin + (solved.lines.x.get(l) ?? 0)
  const at = (id: string): K.Box => {
    const b = solved.boxes.get(id) ?? { x: 0, y: 0, width: 0, height: 0 }
    return [margin + b.x, top + b.y, b.width, b.height]
  }
  const ink = (i: number, s = ps[i]?.section) => {
    const k = s === undefined ? (sections.length === 0 ? i : -1) : sections.findIndex((x) => x.id === s)
    return k < 0 ? "border" : `categorical.${k % 8}`
  }
  const chip = (id: string, part: string, [x, y, w, h]: K.Box, paint: Scene.Paint, t?: K.Measured, fill = "text") => {
    marks.push(K.rect(`${id}/box`, part.startsWith("s") ? "group" : "node", part, [x, y, w, h], paint, m.radius.node))
    if (t !== undefined) {
      marks.push(K.text(id, part, "label", t, [x + w / 2, y + (h - t.box.height) / 2], fill, "middle"))
    }
  }
  // The arrow of time: under the periods, or between them and their events.
  const [s, L, H] = [
    m.stroke.edge,
    m.arrowhead.lengthPerStroke * m.stroke.edge,
    m.arrowhead.halfWidthPerStroke * m.stroke.edge
  ]
  const [x0, y0] = stacked
    ? [X("periods") + (colW + gap.x) / 2, top]
    : [margin, top + (solved.lines.y.get("events") ?? 0) - gap.y / 2]
  const [x1, y1, dx, dy] = stacked
    ? [x0, top + solved.height + 4 * grid, 0, 1]
    : [margin + solved.width + 4 * grid, y0, 1, 0]
  const [bx, by] = [x1 - dx * L, y1 - dy * L]
  if (ps.length > 0) {
    behind.push(K.path("axis", "edge", undefined, K.poly([x0, y0, bx, by]), { stroke: "edge", strokeWidth: s }))
    behind.push(
      K.path(
        "axis/head",
        "edge",
        undefined,
        K.poly([x1, y1, bx + dy * H, by + dx * H, bx - dy * H, by - dx * H, x1, y1]),
        { fill: "edge" },
        true
      )
    )
  }
  for (const r of runs) {
    const xs = r.at.map((i) => X(lineOf(i)))
    const [a, b] = stacked
      ? [X("periods") - colW / 2, X("events") + colW / 2]
      : [Math.min(...xs) - colW / 2, Math.max(...xs) + colW / 2]
    const paint = { fill: "subtle", stroke: ink(-1, r.section), strokeWidth: m.stroke.emphasis }
    chip(r.line, `sections/${r.section}`, [a, at(r.line)[1], b - a, sh], paint, r.name)
  }
  for (const [i, [own, ...evs]] of words.entries()) {
    const [part, [x, y], [ex, ey, , eh]] = [lineOf(i), at(lineOf(i)), at(`${lineOf(i)}/events`)]
    chip(part, part, [x, y, colW, ph], { fill: "surface", stroke: ink(i), strokeWidth: m.stroke.emphasis }, own)
    const [cy, line] = [y + Math.min(ph, evs[0] === undefined ? 0 : boxH(evs[0])) / 2, {
      stroke: "border",
      strokeWidth: m.stroke.grid
    }]
    const pts = stacked ? [x + colW, cy, ex, cy] : [x + colW / 2, y + ph, x + colW / 2, ey + eh]
    if (evs.length > 0) behind.push(K.path(`${part}/spine`, "edge", part, K.poly(pts), line))
    let top = ey
    for (const [j, t] of evs.entries()) {
      chip(
        `${part}/events/${j}`,
        part,
        [ex, top, colW, boxH(t)],
        { fill: "canvas", stroke: "border", strokeWidth: m.stroke.border },
        t,
        "text2"
      )
      top += boxH(t) + 2 * grid
    }
  }
  const width = Math.max(solved.width + (stacked ? 0 : 4 * grid), title?.box.width ?? 0) + 2 * margin
  return Run.done(
    K.scene("timeline", [width, top + solved.height + (stacked ? 4 * grid : 0) + margin], [...behind, ...marks], {
      title: model.title,
      description: model.description ?? describe(model),
      given: room,
      engine: "tracks",
      problems
    })
  )
}

/** A section with no periods: nothing of it is drawn. */
export const lint = (model: Timeline): ReadonlyArray<Problem.Problem> =>
  (model.sections ?? []).flatMap((s) =>
    model.periods.some((p) => p.section === s.id)
      ? []
      : [K.problem("omitted", "warning", `/sections/${s.id}`, `section ${s.name} has no periods, so it is not drawn`)]
  )

/** Alt text: the title, the counts, the first and last periods. */
export const describe = (model: Timeline): string => {
  const head = model.title === undefined ? "A timeline" : `${model.title}: a timeline`
  const [n, k, first, last] = [
    model.periods.length,
    model.sections?.length ?? 0,
    model.periods[0],
    model.periods.at(-1)
  ]
  const span = first === undefined || last === undefined
    ? ""
    : first === last
    ? `, ${first.name}`
    : ` from ${first.name} to ${last.name}`
  return `${head} of ${n} periods${k > 0 ? ` in ${k} sections` : ""}${span}.`
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<Timeline>> = [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** None: a timeline lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members, the lint with them: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Timeline> = { name: "timeline", drawing, forms, engines, lint: [lint] }
