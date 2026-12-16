/**
 * Timeline, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Periods are tracks: a line per period, solved by `Track.solve` with the author's rules as written (targets named
 * by period and section ids or selectors), so `Order` sorts periods, `Gap` and `Size` widen them and `Nudge` moves
 * them; the rest come back `unhonored`. Periods and events are boxes of one width: the widest words, between 10 em
 * and the look's label wrap, so a long event wraps instead of widening its period.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Section, Timeline } from "./model.ts"

/** A run of a section's periods, named once over them. */
type Run = { readonly section: string; readonly line: string; readonly at: ReadonlyArray<number> } & {
  readonly own: Option.Option<Section>
  readonly name: K.Measured
}

/** How the drawing lies: periods across under their sections, or stacked, a period a line down the page. */
interface Lie {
  readonly stacked: boolean
  readonly lineOf: (i: number) => string
  readonly gap: { readonly x: number; readonly y: number }
}

/** An item on line `a` of the major axis and track `b` of the minor. */
const on = (stacked: boolean, a: string, b: string): Pick<Track.Item, "x" | "y"> =>
  stacked ? { x: { on: b }, y: { on: a, side: "after" } } : { x: { on: a }, y: { on: b, side: "after" } }

/**
 * The tracks and their items: a line per period, its box on the periods' track and its events, if any, on theirs;
 * each run of a section a head before its first period, on a line of its own (stacked) or over the period's.
 */
const tracksOf = (
  { gap, lineOf, stacked }: Lie,
  [words, runs]: readonly [ReadonlyArray<ReadonlyArray<K.Measured>>, ReadonlyArray<Run>],
  [colW, ph, sh, grid]: readonly [number, number, number, number],
  boxH: (t: K.Measured) => number
): readonly [Track.Tracks, Array<Track.Item>] => {
  const items: Array<Track.Item> = []
  const major: Array<string> = []
  for (const [i, [, ...evs]] of words.entries()) {
    const run = Array.findFirst(runs, (r) => r.at[0] === i)
    if (Option.isSome(run)) {
      const { line } = run.value
      if (stacked) major.push(line)
      const place = stacked ? on(stacked, line, "periods") : on(stacked, lineOf(i), "sections")
      items.push({ id: line, ...place, width: 0, height: sh })
    }
    major.push(lineOf(i))
    items.push({ id: lineOf(i), ...on(stacked, lineOf(i), "periods"), width: colW, height: ph })
    const height = Array.reduce(evs, -2 * grid, (a, t) => a + boxH(t) + 2 * grid)
    if (evs.length > 0) {
      items.push({ id: `${lineOf(i)}/events`, ...on(stacked, lineOf(i), "events"), width: colW, height })
    }
  }
  const tracks: Track.Tracks = stacked
    ? { x: ["periods", "events"], y: major, gap }
    : { x: major, y: [...(runs.length > 0 ? ["sections"] : []), "periods", "events"], gap }
  return [tracks, items]
}

export const drawing: Diagram.Drawing<Timeline> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const stacked = context.settings.direction === "TB"
  const margin = D.marginOf(m, room, true)
  const grid = m.space.grid
  const board = D.board()
  const px = 3 * grid
  const py = 2 * grid
  const gap = { x: (stacked ? 8 : 3) * grid, y: (stacked ? 3 : 8) * grid }
  const fonts = { period: D.fontOf(m, "body", { weight: 600 }), event: D.fontOf(m, "caption") }
  const em = fonts.period.size
  const ps = model.periods
  const sections = model.sections ?? []
  const measure = K.measurer(context.measure)
  const [title, top] = K.heading(measure, m, model.title, [margin, room], board.marks)
  const keys = Part.keysOf(ps, { key: "periods", id: "id" })
  const lineOf = (i: number) => `periods/${keys[i]}`
  // Words at their own width first; every box takes the widest, from 10 em to the look's wrap (half the room, down).
  const texts = Array.map(ps, (p) => [p.name, ...(p.events ?? [])])
  const natural = Array.map(texts, (row) => Array.map(row, (t, j) => measure(t, j === 0 ? fonts.period : fonts.event)))
  const half = room === undefined || !stacked ? Infinity : (room - 2 * margin - gap.x) / 2 - 2 * px
  const widest = Math.max(10 * em, Number.ReducerMax.combineAll(Array.map(natural.flat(), (t) => t.box.width)))
  const W = Math.max(6 * em, Math.min(m.label.wrap * em, half, widest))
  const fit = (t: K.Measured, text = "") => (t.box.width <= W ? t : measure(text, t.font, W))
  const words = Array.map(natural, (row, i) => Array.map(row, (t, j) => fit(t, texts[i]?.[j])))
  const colW = W + 2 * px
  const boxH = (t: K.Measured) => t.box.height + 2 * py
  const runs = Array.map(K.runs(Array.map(ps, (p) => p.section)), (r) => {
    const span = stacked ? 2 * colW + gap.x : r.at.length * (colW + gap.x) - gap.x
    const own = Array.findFirst(sections, (s) => s.id === r.section)
    const name = Option.match(own, { onNone: () => r.section, onSome: (s) => s.name })
    return { ...r, own, name: measure(name, fonts.period, span - 2 * px) }
  })
  const ph = Math.max(0, Number.ReducerMax.combineAll(Array.map(words, ([w]) => (w === undefined ? 0 : boxH(w)))))
  const sh = Math.max(0, Number.ReducerMax.combineAll(Array.map(runs, (r) => boxH(r.name))))
  const [tracks, items] = tracksOf({ stacked, lineOf, gap }, [words, runs], [colW, ph, sh, grid], boxH)
  // A section drawn in runs is named by each.
  const names = K.namer("timeline", [
    ...Array.map(ps, (p, i) => ["periods", keys[i] ?? "", p, lineOf(i)] as const),
    ...Array.map(runs, (r) => ["sections", r.section, Option.getOrUndefined(r.own), r.line] as const)
  ])
  const rules = context.settings.rules ?? []
  const { solved, problems } = K.solve(tracks, items, rules, { type: "timeline", names, em })
  const X = (l: string) => margin + (solved.lines.x.get(l) ?? 0)
  const at = K.boxOf(solved, margin, top)
  // A period's colour is its section's, by the section's place; with no sections, each period's own.
  const ink = (i: number, s = ps[i]?.section) =>
    Option.match(
      s === undefined
        ? sections.length === 0 ? Option.some(i) : Option.none()
        : Array.findFirstIndex(sections, (x) => x.id === s),
      { onNone: () => "border", onSome: (k) => `categorical.${k % 8}` }
    )
  const chip = (id: string, part: string, [x, y, w, h]: D.Box, paint: Scene.Paint, t?: K.Measured, fill = "text") => {
    board.marks.push(
      D.rect(`${id}/box`, String.startsWith(part, "s") ? "group" : "node", part, [x, y, w, h], paint, m.radius.node)
    )
    if (t !== undefined) {
      board.marks.push(K.text(id, part, "label", t, [x + w / 2, y + (h - t.box.height) / 2], fill, "middle"))
    }
  }
  // The arrow of time: under the periods, or between them and their events.
  const tail = 4 * grid
  const ax = X("periods") + (colW + gap.x) / 2
  const ay = top + (solved.lines.y.get("events") ?? 0) - gap.y / 2
  const w = solved.width + tail
  const h = solved.height + tail
  const [run, head] = K.arrow(m, stacked ? [ax, top, ax, top + h] : [margin, ay, margin + w, ay], 0)
  if (ps.length > 0) {
    board.under.push(D.path("axis", "edge", undefined, run, { stroke: "edge", strokeWidth: m.stroke.edge }))
    board.under.push(D.path("axis/head", "edge", undefined, D.poly(head), { fill: "edge" }, true))
  }
  for (const r of runs) {
    const xs = Array.map(r.at, (i) => X(lineOf(i)))
    const [u, v] = stacked
      ? [X("periods"), X("events")]
      : [Number.ReducerMin.combineAll(xs), Number.ReducerMax.combineAll(xs)]
    const paint = { fill: "subtle", stroke: ink(-1, r.section), strokeWidth: m.stroke.emphasis }
    chip(r.line, `sections/${r.section}`, [u - colW / 2, at(r.line)[1], v - u + colW, sh], paint, r.name)
  }
  const thin = { stroke: "border", strokeWidth: m.stroke.grid }
  const event = { fill: "canvas", stroke: "border", strokeWidth: m.stroke.border }
  // Each period's box, and its events on a spine under it (stacked: beside it).
  Array.forEach(words, ([own, ...evs], i) => {
    const part = lineOf(i)
    const [x, y] = at(lineOf(i))
    const [ex, ey, , eh] = at(`${lineOf(i)}/events`)
    chip(part, part, [x, y, colW, ph], { fill: "surface", stroke: ink(i), strokeWidth: m.stroke.emphasis }, own)
    const cy = y + Math.min(ph, evs[0] === undefined ? 0 : boxH(evs[0])) / 2
    const pts = stacked ? [x + colW, cy, ex, cy] : [x + colW / 2, y + ph, x + colW / 2, ey + eh]
    if (evs.length > 0) board.under.push(D.path(`${part}/spine`, "edge", part, D.poly(pts), thin))
    let ty = ey
    for (const [j, t] of evs.entries()) {
      chip(`${part}/events/${j}`, part, [ex, ty, colW, boxH(t)], event, t, "text2")
      ty += boxH(t) + 2 * grid
    }
  })
  const size = [
    Math.max(stacked ? solved.width : w, title?.box.width ?? 0) + 2 * margin,
    top + (stacked ? h : solved.height) + margin
  ] as const
  const desc = model.description ?? describe(model)
  return Kernel.done(
    K.finish("timeline", context, size, D.layered(board), model, desc, problems, K.boxesOf(solved, margin, top))
  )
}

/** A section with no periods: nothing of it is drawn. */
const lint = (model: Timeline): ReadonlyArray<Problem.Problem> => K.unused(model.sections, model.periods)

/** Alt text: the title, the counts, the first and last periods. */
export const describe = (model: Timeline): string => {
  const first = model.periods[0]
  const last = model.periods.at(-1)
  const sections = model.sections?.length ?? 0
  return D.says({
    title: model.title,
    kind: "timeline",
    counts: [[model.periods.length, "period", "periods"]],
    within: sections > 0 ? [sections, "section", "sections"] : undefined,
    detail: first === undefined || last === undefined
      ? ""
      : first === last
      ? `, ${first.name}`
      : `, from ${first.name} to ${last.name}`
  })
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<Timeline>> = /*#__PURE__*/ K.wideNarrow()

/** None: a timeline lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members, the lint with them: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Timeline> = {
  name: "timeline",
  describe,
  drawing,
  forms,
  engines,
  lint: [lint]
}
