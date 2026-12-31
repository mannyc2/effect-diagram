/**
 * Kanban. Columns are tracks of one width, 12 em (the room's, down), so `Order` sorts them, `Gap` parts them and
 * `Nudge` moves them. A card shows its words, then its ticket, who it is assigned to and its priority, with a stripe at
 * its left: danger for a high priority, the accent for a low one. A word wider than its card is broken with a hyphen,
 * reported `wrapped`. Forms: `wide`, columns across, then `narrow`, columns down.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import * as Across from "../across.ts"
import type { Card, Kanban } from "./model.ts"
import { placesIn } from "./places.ts"

const collections: ReadonlyArray<Part.Keying> = [{ key: "columns", id: "id" }, { key: "cards", id: "id" }]

/** How many characters some words have besides their spaces: more once measured where a hyphen broke one. */
const inked = (words: string) => String.replace(words, /\s/g, "").length

export const describe = ({ cards, columns, title }: Kanban): string =>
  D.says({
    title,
    kind: "kanban board",
    counts: [[cards.length, "card", "cards"]],
    within: [columns.length, "column", "columns"],
    items: Array.map(columns, (c) => `${c.name} ${Array.countBy(cards, (d) => d.column === c.id)}`)
  })

/** What the board's parts share: the sheet, whether its columns go down, and how wide a card's words and a card are. */
const boardOf = (model: Kanban, attempt: Diagram.DrawAttempt) => {
  const s = S.sheet("kanban", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const stacked = attempt.settings.direction === "TB"
  const em = s.m.type.body.size
  const limits = { minimum: 6 * em, maximum: Math.max(6 * em, 2 * s.m.label.wrap * em) }
  const width = stacked && s.room < Infinity ? Number.clamp(s.room - 8 * s.g, limits) : 12 * em
  return { s, stacked, width, wide: width + 6 * s.g }
}
type Board = ReturnType<typeof boardOf>

/** A card's ticket, assignee and priority on one line, or each on its own: a name is not broken at a dot. */
const metaOf = ({ s, width }: Board, { assigned, priority, ticket }: Card) => {
  const about = Array.filter([ticket ?? "", assigned ?? "", priority ?? ""], String.isNonEmpty)
  const one = s.words(Array.join(about, " · ") || undefined, "caption", { fill: "text2" })
  return one.width <= width ? one : s.words(Array.join(about, " ·\n"), "caption", { width, fill: "text2" })
}

/** A card, measured: its words, then what else is known of it. */
const cardOf = (b: Board, part: string, card: Card) => {
  const { s, width } = b
  const { name, priority = "" } = card
  const words = s.words(name, "body", { width })
  if (inked(Array.join(words.box.lines, "")) > inked(name)) {
    const message = `a word of ${name} is broken with a hyphen to fit ${Math.round(width)} px`
    s.say("wrapped", Part.pointer([...String.split(part, "/"), "name"]), message)
  }
  const stripe = /high/i.test(priority) ? "danger" : /low/i.test(priority) ? "accentLine" : undefined
  return { part, stripe, ...s.card([["", words], ["meta", metaOf(b, card)]]) }
}

/** The columns with their cards, measured; a column's height is its cards', each with the room under it. */
const columnsOf = (b: Board, { cards, columns }: Kanban) => {
  const keyed = b.s.keyed("cards", cards)
  return Array.map(columns, ({ id, name }) => {
    const own = Array.getSomes(Array.map(placesIn(cards, id), (i) => Array.get(keyed, i)))
    const drawn = Array.map(own, ([part, card]) => cardOf(b, part, card))
    return {
      key: `columns/${id}`,
      name: b.s.words(name, "body", { weight: 600, width: b.width }),
      cards: drawn,
      height: Number.sumAll(Array.map(drawn, (c) => c.height + 2 * b.s.g))
    }
  })
}
type Drawn = ReturnType<typeof columnsOf>[number]

/** A column down the page is one item; across it is two, its head and its cards, on rows that all the columns share. */
const tracksOf = ({ s: { g }, stacked, wide: width }: Board, columns: ReadonlyArray<Drawn>, head: number) => {
  const lines = Array.map(columns, (c) => c.key)
  const row = (on: string) => ({ on, side: "after" as const })
  const tracks: Track.Tracks = stacked
    ? { x: ["board"], y: lines, gap: { x: 3 * g, y: 3 * g } }
    : { x: lines, y: ["heads", "cards"], gap: { x: 3 * g, y: 0 } }
  const items = Array.flatMap(columns, ({ height, key }): Array<Track.Item> =>
    stacked
      ? [{ id: key, x: { on: "board" }, y: row(key), width, height: head + height }]
      : [
        { id: key, x: { on: key }, y: row("heads"), width, height: head },
        { id: `${key}/cards`, x: { on: key }, y: row("cards"), width, height }
      ])
  return { tracks, items }
}

/** A column's lane round its box, its name, and its cards from `top` down. */
const drawColumn = ({ s }: Board, { cards, key, name }: Drawn, [x, y, w, h]: S.Box, top: number) => {
  const { g, m } = s
  const lane = [x - g, y - g, w + 2 * g, h + 2 * g] as const
  s.under.rect(key, "lane", lane, { fill: "subtle" }, { role: "lane", radius: m.radius.group })
  s.text(key, "", name, [x + 3 * g, y + 2 * g])
  for (const { draw, height, part, stripe } of cards) {
    draw(part, [x, top, w, height], { fill: "surface", stroke: "border", strokeWidth: m.stroke.border })
    if (stripe !== undefined) {
      const made = { of: stripe === "accentLine" ? "accent" : stripe }
      s.rect(part, "priority", [x, top, g, height], { fill: stripe }, { role: "decoration", made })
    }
    top += height + 2 * g
  }
}

export const drawing: Diagram.Drawing<Kanban> = (model, attempt) => {
  const b = boardOf(model, attempt)
  const { s, stacked, wide } = b
  const columns = columnsOf(b, model)
  const head = Math.max(0, ...Array.map(columns, (c) => c.name.height)) + 4 * s.g
  const { items, tracks } = tracksOf(b, columns, head)
  const at = s.solve(tracks, items)
  const right = Math.max(0, ...Array.map(items, ({ id }) => at(id)[0] + at(id)[2]))
  const bottom = Math.max(0, ...Array.map(items, ({ id }) => at(id)[1] + at(id)[3]))
  for (const column of columns) {
    const [x, y, , tall] = at(column.key)
    const top = stacked ? y + head : at(`${column.key}/cards`)[1] + 2 * s.g
    drawColumn(b, column, [x, y, wide, stacked ? tall : bottom - y], top)
  }
  // The lanes reach into the margin.
  return s.done({ plot: [0, 0, right + 2 * s.g, bottom + 2 * s.g] })
}

/** The columns side by side, or the title over them: no card is measured but for the sizes it is set in. */
const across = (model: Kanban, attempt: Diagram.DrawAttempt): Across.Across => {
  const b = boardOf(model, attempt)
  const { s, wide, width } = b
  const lanes = Array.dedupe(Array.map(model.columns, (c) => c.id))
  const cards = Array.filter(model.cards, (c) => lanes.includes(c.column))
  // The first lane reaches a grid step into the margin, or past it.
  const past = Math.max(0, s.g - s.frame[0] / 2)
  return {
    width: Math.max(lanes.length * (wide + 3 * s.g) - s.g + past, 2 * s.g, s.titled) + s.frame[0],
    sizes: [
      ...Across.sizeOf([model.title], (t) => s.words(t || undefined, "title", { width: s.room })),
      ...Across.sizeOf([...model.columns, ...cards], (c) => s.words(c.name, "body", { width })),
      ...Across.sizeOf(cards, (c) => metaOf(b, c))
    ]
  }
}

export const drawable: Diagram.Drawable<Kanban> = {
  name: "kanban",
  describe,
  drawing,
  forms: /*#__PURE__*/ Across.wideNarrow(across),
  engines: [],
  collections
}
