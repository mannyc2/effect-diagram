/**
 * Kanban, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Columns are tracks: a line per column, solved by `Track.solve` with the author's rules as written (targets named
 * by column ids or selectors), so `Order` sorts columns, `Gap` and `Size` widen them and `Nudge` moves them; the
 * rest come back `unhonored`. Every column is one width, 12 em (the room's, down): a card's words wrap in it, and
 * a word wider than it is broken with a hyphen, reported `wrapped`.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): columns across, each with its cards stacked under its name, on a lane.
 * - `narrow` (`direction: TB`): columns down, each lane the room's width.
 *
 * A card shows its ticket, who it is assigned to and its priority under its words, with a stripe at its left: danger
 * for a high priority, the accent for a low one.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted, keysOf, pointer } from "../../internal/keys.ts"
import * as K from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Scene from "../../Scene.ts"
import type * as Track from "../../Track.ts"
import type { Card, Kanban } from "./model.ts"

const metaOf = (c: Card) => [c.ticket, c.assigned, c.priority].filter((t) => t !== undefined && t !== "")
/** Whether the measured lines hold more than the text: a hyphen where a word was broken. */
const broken = (text: string, m: K.Measured) =>
  m.box.lines.join("").replace(/\s/g, "").length > text.replace(/\s/g, "").length

export const drawing: Diagram.Drawing<Kanban> = (model, context) => {
  const [m, room, stacked] = [context.look.metrics, context.width, context.settings.direction === "TB"]
  const margin = room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const [grid, marks, behind]: [number, Array<Scene.Mark>, Array<Scene.Mark>] = [m.space.grid, [], []]
  const [px, py, gap] = [3 * grid, 2 * grid, { x: 3 * grid, y: 3 * grid }]
  const fonts = { head: K.fontOf(m, "body", 600), card: K.fontOf(m, "body"), meta: K.fontOf(m, "caption") }
  const [em, cols, cards, measure] = [fonts.head.size, model.columns, model.cards, K.measurer(context.measure)]
  const [title, top] = K.heading(measure, m, model.title, [margin, room], marks)
  const keys = keysOf(cards, { key: "cards", id: "id" })
  const W = stacked && room !== undefined
    ? Math.max(6 * em, Math.min(2 * m.label.wrap * em, room - 2 * (margin + grid + px)))
    : 12 * em
  const [colW, lineOf, problems] = [
    W + 2 * px,
    (id: string) => `columns/${id}`,
    new Array<ReturnType<typeof K.problem>>()
  ]
  const heads = cols.map((c) => measure(c.name, fonts.head, W))
  const hh = Math.max(0, ...heads.map((h) => h.box.height)) + 2 * py
  const shown = cards.map((c, i) => {
    const [words, parts] = [measure(c.name, fonts.card, W), metaOf(c)]
    // The ticket, the assignee and the priority on one line, or each on its own: a name is not broken at a dot.
    const one = parts.length === 0 ? undefined : measure(parts.join(" · "), fonts.meta)
    const meta = one === undefined || one.box.width <= W ? one : measure(parts.join(" ·\n"), fonts.meta, W)
    if (broken(c.name, words)) {
      const at = pointer(["cards", keys[i] ?? String(i), "name"])
      problems.push(
        K.problem("wrapped", "info", at, `a word of ${c.name} is broken with a hyphen to fit ${Math.round(W)} px`)
      )
    }
    return { words, meta, height: words.box.height + (meta === undefined ? 0 : grid + meta.box.height) + 2 * py }
  })
  const items: Array<Track.Item> = []
  for (const c of cols) {
    const height = cards.reduce((a, d, i) => (d.column === c.id ? a + (shown[i]?.height ?? 0) + 2 * grid : a), 0)
    const [x, y] = stacked
      ? [{ on: "board" }, { on: lineOf(c.id), side: "after" as const }]
      : [{ on: lineOf(c.id) }, { on: "heads", side: "after" as const }]
    items.push({ id: lineOf(c.id), x, y, width: colW, height: hh + (stacked ? height : 0) })
    if (!stacked) items.push({ id: `${lineOf(c.id)}/cards`, x, y: { on: "cards", side: "after" }, width: colW, height })
  }
  const ids = (id: string) => (cols.some((c) => c.id === id) ? [lineOf(id)] : /^columns\//.test(id) ? [id] : [])
  const keyed: K.Keyed = [
    ...cols.map((c) => ["columns", c.id, c, lineOf(c.id)] as const),
    ...cards.map((c, i) => ["cards", keys[i] ?? "", c, `cards/${keys[i]}`] as const)
  ]
  const names = K.namer("kanban", ids, keyed.slice(0, cols.length))
  const tracks: Track.Tracks = stacked
    ? { x: ["board"], y: cols.map((c) => lineOf(c.id)), gap }
    : { x: cols.map((c) => lineOf(c.id)), y: ["heads", "cards"], gap: { x: gap.x, y: 0 } }
  const solve = K.solve(tracks, items, context.settings.rules ?? [], { type: "kanban", names, em })
  const at = (id: string): K.Box => {
    const b = solve.solved.boxes.get(id) ?? { x: 0, y: 0, width: 0, height: 0 }
    return [margin + b.x, top + b.y, b.width, b.height]
  }
  const bottom = top + solve.solved.height
  for (const [j, c] of cols.entries()) {
    const [x, y, , h] = at(lineOf(c.id))
    const lane = [x - grid, y - grid, colW + 2 * grid, (stacked ? h : bottom - y) + 2 * grid] as const
    behind.push(K.rect(`${lineOf(c.id)}/lane`, "lane", lineOf(c.id), lane, { fill: "subtle" }, m.radius.group))
    const head = heads[j]
    if (head !== undefined) marks.push(K.text(lineOf(c.id), lineOf(c.id), "label", head, [x + px, y + py]))
    let cy = stacked ? y + hh : at(`${lineOf(c.id)}/cards`)[1] + 2 * grid
    for (const [i, d] of cards.entries()) {
      const s = shown[i]
      if (d.column !== c.id || s === undefined) continue
      const part = `cards/${keys[i]}`
      const paint = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
      marks.push(K.rect(`${part}/box`, "node", part, [x, cy, colW, s.height], paint, m.radius.bar))
      const stripe = /high/i.test(d.priority ?? "")
        ? "danger"
        : /low/i.test(d.priority ?? "")
        ? "accentLine"
        : undefined
      if (stripe !== undefined) {
        marks.push(K.rect(`${part}/priority`, "node", part, [x, cy, grid, s.height], { fill: stripe }))
      }
      marks.push(K.text(part, part, "label", s.words, [x + px, cy + py]))
      if (s.meta !== undefined) {
        marks.push(
          K.text(`${part}/meta`, part, "label", s.meta, [x + px, cy + py + s.words.box.height + grid], "text2")
        )
      }
      cy += s.height + 2 * grid
    }
  }
  const width = Math.max(solve.solved.width + 2 * grid, title?.box.width ?? 0) + 2 * margin
  const look = K.styled(context.look, "kanban", keyed, model.look?.rules)
  return Run.done(
    K.scene("kanban", [width, bottom + 2 * grid + margin], [...behind, ...marks].flatMap(look.paint), {
      title: model.title,
      description: model.description ?? describe(model),
      given: room,
      engine: "tracks",
      problems: [...solve.problems, ...problems, ...look.problems]
    })
  )
}

/** Alt text: the title, the counts, the columns with how many cards each. */
export const describe = (model: Kanban): string => {
  const head = model.title === undefined ? "A kanban board" : `${model.title}: a kanban board`
  const each = model.columns.slice(0, 8).map((c) => `${c.name} ${model.cards.filter((d) => d.column === c.id).length}`)
  return `${head} of ${counted(model.cards.length, "card", "cards")} in ${
    counted(model.columns.length, "column", "columns")
  }${each.length > 0 ? ` (${each.join(", ")})` : ""}.`
}

/**
 * What the wide form needs, before a card is measured: the columns across as the drawing solves them (their one
 * width), the title, and the smallest text it draws. Unknown (0) under layout rules or a direction down the page.
 */
const wide = (model: Kanban, context: Diagram.Context): Fit.Need => {
  const [m, room, { rules = [], direction }] = [context.look.metrics, context.width, context.settings]
  if (rules.length > 0 || direction === "TB") return { width: 0, smallestText: 0 }
  const [margin, grid, cols] = [
    room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide,
    m.space.grid,
    model.columns
  ]
  const [title] = K.heading(K.measurer(context.measure), m, model.title, [margin, room], [])
  const [lineOf, colW] = [(id: string) => `columns/${id}`, 12 * K.fontOf(m, "body", 600).size + 6 * grid]
  const items = cols.flatMap((c): Array<Track.Item> =>
    [lineOf(c.id), `${lineOf(c.id)}/cards`].map((id, k) => ({
      id,
      x: { on: lineOf(c.id) },
      y: { on: k === 0 ? "heads" : "cards", side: "after" },
      width: colW,
      height: 0
    }))
  )
  const tracks = { x: cols.map((c) => lineOf(c.id)), y: ["heads", "cards"], gap: { x: 3 * grid, y: 0 } }
  const { solved } = K.solve(tracks, items, [], { type: "kanban" })
  // The sizes of the texts it draws with a character on a line: the title, the names, and the cards' details.
  const [has, drawn] = [(t: string) => /[^\n]/.test(t), model.cards.filter((d) => cols.some((c) => c.id === d.column))]
  const sizes = [
    ...(title?.box.lines.some((l) => l !== "") === true ? [title.font.size] : []),
    ...(cols.some((c) => has(c.name)) || drawn.some((d) => has(d.name)) ? [K.fontOf(m, "body").size] : []),
    ...(drawn.some((d) => has(metaOf(d).join(" · "))) ? [K.fontOf(m, "caption").size] : [])
  ]
  // As the scene rounds it.
  const width = Math.ceil(Math.max(solved.width + 2 * grid, title?.box.width ?? 0) + 2 * margin)
  return { width, smallestText: sizes.length === 0 ? 0 : Math.min(...sizes) }
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<Kanban>> = [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false, needs: wide },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** None: a board lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<Kanban> = { name: "kanban", drawing, forms, engines }
