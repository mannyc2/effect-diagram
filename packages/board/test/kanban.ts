/**
 * A small kanban for the board's own tests: columns, and cards in them, each card with a key for its place. It is drawn
 * as the finished type draws the same model, in 60 lines, so what the tests work out by hand is worked out on it.
 *
 * `example`, 640 px wide: Todo is a column of 192 px from x 32, Done one from x 236; Write the docs (`cards/docs`) is
 * 192 by 56 at (32, 76) and Parse the grammar (`cards/#1`, which has no id) 192 by 56 at (236, 76).
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as M from "@effect-diagram/core/kit/Model"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Ordered from "@effect-diagram/doc/Order"
import * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"

const Card = M.struct({
  id: M.idOpt,
  name: Schema.String,
  column: Part.ref("columns", { parent: true }),
  ticket: M.str,
  assigned: M.str,
  priority: M.optLit(["High", "Low"]),
  /** Where the card stands in its column: a move writes this one field. A card with no key comes after those with one. */
  order: M.opt(Ordered.OrderKey)
}, "Card")

const Model = M.model({
  columns: Part.collection(M.section("Column", "A stage of the work"), { role: "group", label: "name", order: true }),
  cards: Part.collection(Card, { role: "item", label: "name", order: true })
}, { identifier: "Kanban", title: "Kanban board" })

export interface Kanban extends M.Of<typeof Model> {}
type Card = typeof Card.Type

/** A column's cards by their keys, those with none last, each with its index in the model. */
const inColumn = (cards: ReadonlyArray<Card>, column: string) =>
  Array.sort(
    Array.filter(Array.map(cards, (card, i) => ({ card, i })), ({ card }) => card.column === column),
    Order.combine(
      Order.mapInput(Order.Boolean, ({ card }: { readonly card: Card }) => card.order === undefined),
      Order.mapInput(Order.String, ({ card }: { readonly card: Card }) => card.order ?? "")
    )
  )

const collections: ReadonlyArray<Part.Keying> = [{ key: "columns", id: "id" }, { key: "cards", id: "id" }]

const drawing: Diagram.Drawing<Kanban> = (model, attempt) => {
  const s = S.sheet("kanban", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const stacked = attempt.settings.direction === "TB"
  const em = m.type.body.size
  const inner = stacked && s.room < Infinity
    ? Number.clamp(s.room - 8 * g, { minimum: 6 * em, maximum: 24 * em })
    : 12 * em
  const width = inner + 6 * g
  const cards = s.keyed("cards", model.cards)
  const columns = Array.map(model.columns, ({ id, name }) => {
    const own = Array.map(
      Array.getSomes(Array.map(inColumn(model.cards, id), ({ i }) => Array.get(cards, i))),
      ([part, card]) => {
        const about = Array.filter([card.ticket, card.assigned, card.priority], (t) => t !== undefined)
        const words = s.words(card.name, "body", { width: inner })
        const meta = s.words(Array.join(about, " · ") || undefined, "caption", { width: inner, fill: "text2" })
        return { part, card, ...s.card([["", words], ["meta", meta]]) }
      }
    )
    return {
      key: `columns/${id}`,
      name: s.words(name, "body", { weight: 600, width: inner }),
      cards: own,
      height: Number.sumAll(Array.map(own, (c) => c.height + 2 * g))
    }
  })
  const head = Math.max(0, ...Array.map(columns, (c) => c.name.height)) + 4 * g
  const keys = Array.map(columns, (c) => c.key)
  const tallest = Math.max(0, ...Array.map(columns, (c) => c.height))
  const at = s.solve(
    stacked ? { x: ["board"], y: keys, gap: { x: 3 * g, y: 3 * g } } : { x: keys, y: ["row"], gap: { x: 3 * g, y: 0 } },
    Array.map(columns, ({ height, key }) => ({
      id: key,
      x: { on: stacked ? "board" : key },
      y: { on: stacked ? key : "row", side: "after" as const },
      width,
      height: head + (stacked ? height : tallest)
    }))
  )
  for (const { cards, key, name } of columns) {
    const [x, y, w, h] = at(key)
    s.under.rect(key, "lane", [x - g, y - g, w + 2 * g, h + 2 * g], { fill: "subtle" }, {
      role: "lane",
      radius: m.radius.group
    })
    s.text(key, "", name, [x + 3 * g, y + 2 * g])
    let top = y + head + (stacked ? 0 : 2 * g)
    for (const { draw, height, part } of cards) {
      draw(part, [x, top, w, height], { fill: "surface", stroke: "border", strokeWidth: m.stroke.border })
      top += height + 2 * g
    }
  }
  const ends = Array.map(columns, ({ key }) => at(key))
  const right = Math.max(0, ...Array.map(ends, (b) => b[0] + b[2]))
  const bottom = Math.max(0, ...Array.map(ends, (b) => b[1] + b[3]))
  return s.done({ plot: [0, 0, right + 2 * g, bottom + 2 * g] })
}

export const Kanban = Diagram.make(Model, {
  name: "kanban",
  drawing,
  forms: S.wideNarrow(),
  describe: ({ cards, columns, title }) =>
    D.says({
      title,
      kind: "kanban board",
      counts: [[cards.length, "card", "cards"]],
      within: [columns.length, "column", "columns"],
      items: Array.map(columns, (c) => `${c.name} ${Array.countBy(cards, (d) => d.column === c.id)}`)
    }),
  guide: {
    use: "Cards by stage.",
    avoid: "Anything else.",
    example: {
      columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
      cards: [
        { id: "docs", name: "Write the docs", column: "todo", assigned: "knsv", priority: "High" },
        { name: "Parse the grammar", column: "done", ticket: "MC-2038" }
      ]
    }
  }
})

/** The model with the card at `card` moved to `index` among the other cards of `to`: one key, between its neighbours'. */
export const move = (model: Kanban, card: number, to: { readonly column: string; readonly index: number }): Kanban => {
  const others = Array.filter(inColumn(model.cards, to.column), ({ i }) => i !== card)
  const keyAt = (n: number) => Option.flatMapNullishOr(Array.get(others, n), ({ card }) => card.order)
  const order = Ordered.keyBetween(keyAt(to.index - 1), keyAt(to.index))
  return { ...model, cards: Array.map(model.cards, (c, i) => (i === card ? { ...c, column: to.column, order } : c)) }
}
