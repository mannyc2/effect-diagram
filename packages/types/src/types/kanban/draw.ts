/**
 * Kanban. Columns are tracks of one width, 12 em (the room's, down), so `Order` sorts them, `Gap` parts them and
 * `Nudge` moves them. A card shows its words, then its ticket, who it is assigned to and its priority, with a stripe at
 * its left: danger for a high priority, the accent for a low one. A word wider than its card is broken with a hyphen,
 * reported `wrapped`. Forms: `wide`, columns across, then `narrow`, columns down.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Kanban } from "./model.ts"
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

export const drawing: Diagram.Drawing<Kanban> = (model, attempt) => {
  const s = S.sheet("kanban", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const stacked = attempt.settings.direction === "TB"
  const em = m.type.body.size
  const limits = { minimum: 6 * em, maximum: Math.max(6 * em, 2 * m.label.wrap * em) }
  const width = stacked && s.room < Infinity ? Number.clamp(s.room - 8 * g, limits) : 12 * em
  const wide = width + 6 * g
  const keyed = s.keyed("cards", model.cards)

  const cardsOf = (column: string) =>
    Array.map(Array.getSomes(Array.map(placesIn(model.cards, column), (i) => Array.get(keyed, i))), ([part, c]) => {
      const words = s.words(c.name, "body", { width, breaks: true })
      if (inked(Array.join(words.box.lines, "")) > inked(c.name)) {
        const message = `a word of ${c.name} is broken with a hyphen to fit ${Math.round(width)} px`
        s.say("wrapped", Part.pointer([...String.split(part, "/"), "name"]), message)
      }
      // The ticket, the assignee and the priority on one line, or each on its own: a name is not broken at a dot.
      const about = Array.filter([c.ticket ?? "", c.assigned ?? "", c.priority ?? ""], String.isNonEmpty)
      const one = s.words(Array.join(about, " · "), "caption", { fill: "text2" })
      const meta = one.width <= width
        ? one
        : s.words(Array.join(about, " ·\n"), "caption", { width, fill: "text2", breaks: true })
      const stripe = /high/i.test(c.priority ?? "")
        ? "danger"
        : /low/i.test(c.priority ?? "")
        ? "accentLine"
        : undefined
      return { part, stripe, ...s.card([["", words], ["meta", meta]]) }
    })
  const columns = Array.map(model.columns, ({ id, name }) => {
    const cards = cardsOf(id)
    return {
      key: `columns/${id}`,
      name: s.words(name, "body", { weight: 600, width, breaks: true }),
      cards,
      height: Number.sumAll(Array.map(cards, (c) => c.height + 2 * g))
    }
  })
  const head = Math.max(0, ...Array.map(columns, (c) => c.name.height)) + 4 * g

  const lines = Array.map(columns, (c) => c.key)
  const tracks: Track.Tracks = stacked
    ? { x: ["board"], y: lines, gap: { x: 3 * g, y: 3 * g } }
    : { x: lines, y: ["heads", "cards"], gap: { x: 3 * g, y: 0 } }
  const items = Array.flatMap(columns, ({ height, key }): Array<Track.Item> => {
    const x = { on: stacked ? "board" : key }
    const row = (on: string) => ({ on, side: "after" as const })
    return stacked
      ? [{ id: key, x, y: row(key), width: wide, height: head + height }]
      : [
        { id: key, x, y: row("heads"), width: wide, height: head },
        { id: `${key}/cards`, x, y: row("cards"), width: wide, height }
      ]
  })
  const at = s.solve(tracks, items)
  const right = Math.max(0, ...Array.map(items, ({ id }) => at(id)[0] + at(id)[2]))
  const bottom = Math.max(0, ...Array.map(items, ({ id }) => at(id)[1] + at(id)[3]))
  Array.forEach(columns, ({ cards, key, name }) => {
    const [x, y, , tall] = at(key)
    const lane = [x - g, y - g, wide + 2 * g, (stacked ? tall : bottom - y) + 2 * g] as const
    s.under.rect(key, "lane", lane, { fill: "subtle" }, { role: "lane", radius: m.radius.group })
    s.text(key, "", name, [x + 3 * g, y + 2 * g])
    let top = stacked ? y + head : at(`${key}/cards`)[1] + 2 * g
    Array.forEach(cards, ({ draw, height, part, stripe }) => {
      draw(part, [x, top, wide, height], { fill: "surface", stroke: "border", strokeWidth: m.stroke.border })
      if (stripe !== undefined) s.rect(part, "priority", [x, top, g, height], { fill: stripe }, { role: "decoration" })
      top += height + 2 * g
    })
  })
  // The lanes reach into the margin.
  return s.done(describe(model), { plot: [0, 0, right + 2 * g, bottom + 2 * g] })
}

export const drawable: Diagram.Drawable<Kanban> = {
  name: "kanban",
  describe,
  drawing,
  forms: /*#__PURE__*/ K.wideNarrow(),
  engines: [],
  collections
}
