/**
 * Journey, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Tasks are tracks: a line per task, solved by `Track.solve` with the author's rules as written (targets named by
 * task and section ids or selectors), so `Order` sorts tasks, `Gap` and `Size` widen them and `Nudge` moves them;
 * the rest come back `unhonored`. A task is a card with its actors under its name, all cards one width (the widest
 * words, from 8 em to the look's label wrap); its score is a chip on a band of five steps, the chips joined by the
 * journey's line.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): tasks across under their sections, the band under them, higher for a better score.
 * - `narrow` (`direction: TB`): tasks down, a section's name across the row before its tasks, the band at the
 *   right, further right for a better score.
 *
 * A section outlines itself and its tasks in a categorical colour; a chip is ringed in the accent from 4 up and in
 * danger from 2 down.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted, keysOf, pointer } from "../../internal/keys.ts"
import * as K from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Track from "../../Track.ts"
import type { Journey } from "./model.ts"

export const drawing: Diagram.Drawing<Journey> = (model, context) => {
  const [m, room, stacked] = [context.look.metrics, context.width, context.settings.direction === "TB"]
  const margin = room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const [grid, marks, behind]: [number, Array<Scene.Mark>, Array<Scene.Mark>] = [m.space.grid, [], []]
  const [px, py, step, gap] = [3 * grid, 2 * grid, 5 * grid, { x: (stacked ? 6 : 3) * grid, y: 4 * grid }]
  const fonts = { name: K.fontOf(m, "body", 600), small: K.fontOf(m, "caption") }
  const [em, ts, sections, measure] = [fonts.name.size, model.tasks, model.sections ?? [], K.measurer(context.measure)]
  const [title, top] = K.heading(measure, m, model.title, [margin, room], marks)
  const keys = keysOf(ts, { key: "tasks", id: "id" })
  const lineOf = (i: number) => `tasks/${keys[i]}`
  const chips = ts.map((t) => measure(String(t.score), fonts.small))
  const [cw, chh] = [Math.max(em, ...chips.map((c) => c.box.width)) + 2 * grid, K.lineHeight(fonts.small) + grid]
  const band = 4 * step + (stacked ? cw : chh)
  // Names and actors at their own width first; every card takes the widest, from 8 em to the look's wrap.
  const texts = ts.map((t) => [t.name, (t.actors ?? []).join(", ")])
  const natural = texts.map(([n = "", a = ""]) => [measure(n, fonts.name), measure(a, fonts.small)])
  const room1 = room === undefined || !stacked ? Infinity : room - 2 * margin - gap.x - band - 2 * px
  const widest = Math.max(8 * em, ...natural.flat().map((t) => t.box.width))
  const W = Math.max(6 * em, Math.min(m.label.wrap * em, room1, widest))
  const words = natural.map((row, i) =>
    row.map((t, j) => (t.box.width <= W ? t : measure(texts[i]?.[j] ?? "", t.font, W)))
  )
  const tall = (i: number, [n, a] = words[i] ?? []) =>
    (n?.box.height ?? 0) + (texts[i]?.[1] ? grid + (a?.box.height ?? 0) : 0)
  const [colW, ch] = [W + 2 * px, Math.max(0, ...ts.map((_, i) => tall(i))) + 2 * py]
  const runs = K.runs(ts.map((t) => t.section)).map((r) => {
    const span = stacked ? colW + gap.x + band : r.at.length * (colW + gap.x) - gap.x
    return {
      ...r,
      name: measure(sections.find((s) => s.id === r.section)?.name ?? r.section, fonts.name, span - 2 * px)
    }
  })
  const sh = Math.max(0, ...runs.map((r) => r.name.box.height + 2 * py))
  const on = (a: string, b: string): Pick<Track.Item, "x" | "y"> =>
    stacked ? { x: { on: b }, y: { on: a, side: "after" } } : { x: { on: a }, y: { on: b, side: "after" } }
  const [items, major]: [Array<Track.Item>, Array<string>] = [[], []]
  for (const i of ts.keys()) {
    const run = runs.find((r) => r.at[0] === i)
    if (run !== undefined) {
      if (stacked) major.push(run.line)
      items.push({
        id: run.line,
        ...(stacked ? on(run.line, "tasks") : on(lineOf(i), "sections")),
        width: 0,
        height: sh
      })
    }
    major.push(lineOf(i))
    items.push({ id: lineOf(i), ...on(lineOf(i), "tasks"), width: colW, height: ch })
    const size = stacked ? { width: band, height: ch } : { width: colW, height: band }
    items.push({ id: `${lineOf(i)}/score`, ...on(lineOf(i), "mood"), ...size })
  }
  const ids = (id: string) => {
    const [i, own] = [keys.indexOf(id), runs.filter((r) => r.section === id).map((r) => r.line)]
    return i >= 0 ? [lineOf(i)] : own.length > 0 ? own : /^(tasks|sections)\//.test(id) ? [id] : []
  }
  const keyed: K.Keyed = [
    ...sections.map((s) => ["sections", s.id, s, `sections/${s.id}`] as const),
    ...ts.map((t, i) => ["tasks", keys[i] ?? "", t, lineOf(i)] as const)
  ]
  const names = K.namer("journey", ids, keyed)
  const tracks: Track.Tracks = stacked
    ? { x: ["tasks", "mood"], y: major, gap }
    : { x: major, y: [...(runs.length > 0 ? ["sections"] : []), "tasks", "mood"], gap }
  const { solved, problems } = K.solve(tracks, items, context.settings.rules ?? [], { type: "journey", names, em })
  const X = (l: string) => margin + (solved.lines.x.get(l) ?? 0)
  const at = (id: string): K.Box => {
    const b = solved.boxes.get(id) ?? { x: 0, y: 0, width: 0, height: 0 }
    return [margin + b.x, top + b.y, b.width, b.height]
  }
  const ink = (i: number, s = ts[i]?.section) => {
    const k = s === undefined ? (sections.length === 0 ? i : -1) : sections.findIndex((x) => x.id === s)
    return k < 0 ? "border" : `categorical.${k % 8}`
  }
  for (const r of runs) {
    const xs = r.at.map((i) => X(lineOf(i)))
    const [u, v] = stacked
      ? [X("tasks") - colW / 2, X("mood") + band / 2]
      : [Math.min(...xs) - colW / 2, Math.max(...xs) + colW / 2]
    const [, y] = at(r.line)
    const paint = { fill: "subtle", stroke: ink(-1, r.section), strokeWidth: m.stroke.emphasis }
    marks.push(K.rect(`${r.line}/box`, "group", `sections/${r.section}`, [u, y, v - u, sh], paint, m.radius.node))
    marks.push(K.text(r.line, `sections/${r.section}`, "label", r.name, [(u + v) / 2, y + py], "text", "middle"))
  }
  const path: Array<number> = []
  for (const [i, [name, who]] of words.entries()) {
    const [part, [x, y], [bx, by], c = chips[0]] = [lineOf(i), at(lineOf(i)), at(`${lineOf(i)}/score`), chips[i]]
    const paint = { fill: "surface", stroke: ink(i), strokeWidth: m.stroke.emphasis }
    marks.push(K.rect(`${part}/box`, "node", part, [x, y, colW, ch], paint, m.radius.node))
    if (name !== undefined) marks.push(K.text(part, part, "label", name, [x + colW / 2, y + py], "text", "middle"))
    if (who !== undefined && texts[i]?.[1]) {
      marks.push(
        K.text(`${part}/actors`, part, "label", who, [x + colW / 2, y + ch - py - who.box.height], "text2", "middle")
      )
    }
    const s = Math.min(5, Math.max(1, ts[i]?.score ?? 3))
    const [cx, cy] = stacked
      ? [bx + cw / 2 + (s - 1) * step, y + ch / 2]
      : [x + colW / 2, by + chh / 2 + (5 - s) * step]
    path.push(cx, cy)
    const ring = {
      fill: "surface",
      stroke: s >= 4 ? "accentLine" : s <= 2 ? "danger" : "border",
      strokeWidth: m.stroke.emphasis
    }
    marks.push(K.rect(`${part}/score/box`, "node", part, [cx - cw / 2, cy - chh / 2, cw, chh], ring, chh / 2))
    if (c !== undefined) {
      marks.push(K.text(`${part}/score`, part, "label", c, [cx, cy - c.box.height / 2], "text", "middle"))
    }
  }
  if (ts.length > 1) {
    behind.push(K.path("line", "edge", undefined, K.poly(path), { stroke: "edge", strokeWidth: m.stroke.edge }))
  }
  const width = Math.max(solved.width, title?.box.width ?? 0) + 2 * margin
  const look = K.styled(context.look, "journey", () => keyed, model.look?.rules)
  return Run.done(
    K.scene("journey", [width, top + solved.height + margin], look.paint([...behind, ...marks]), {
      title: model.title,
      description: model.description ?? describe(model),
      given: room,
      engine: "tracks",
      problems: [...problems, ...look.problems]
    })
  )
}

/** A section with no tasks, and a score outside 1 to 5 (drawn at the nearer end). */
const lint = (model: Journey): ReadonlyArray<Problem.Problem> => {
  const keys = keysOf(model.tasks, { key: "tasks", id: "id" })
  return [
    ...K.unused(model.sections, model.tasks),
    ...model.tasks.flatMap((t, i) => {
      if (t.score >= 1 && t.score <= 5) return []
      const at = pointer(["tasks", keys[i] ?? String(i), "score"])
      const fix = [{ op: "replace" as const, path: at, value: t.score < 1 ? 1 : 5 }]
      return [K.problem("journey/score", "warning", at, `${t.name} scores ${t.score}, outside 1 to 5`, { fix })]
    })
  ]
}

/** Alt text: the title, the counts, the scores and the actors. */
export const describe = (model: Journey): string => {
  const head = model.title === undefined ? "A user journey" : `${model.title}: a user journey`
  const [n, k, scores] = [model.tasks.length, model.sections?.length ?? 0, model.tasks.map((t) => t.score)]
  const actors = [...new Set(model.tasks.flatMap((t) => t.actors ?? []))].slice(0, 6).join(", ")
  const range = n === 0 ? "" : `, scored ${Math.min(...scores)} to ${Math.max(...scores)} of 5`
  const within = k > 0 ? ` in ${counted(k, "section", "sections")}` : ""
  return `${head} of ${counted(n, "task", "tasks")}${within}${range}${actors === "" ? "" : ` (${actors})`}.`
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<Journey>> = [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** None: a journey lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members, the lint with them: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Journey> = { name: "journey", drawing, forms, engines, lint: [lint] }
