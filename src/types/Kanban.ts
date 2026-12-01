/**
 * A kanban board: columns left to right, each a heading and the cards under it, a card its words and,
 * where it has them, a ticket, a person it's assigned to and a priority. A board too wide for its room
 * folds into rows of columns.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/kanban/db.ts, src/diagrams/kanban/render.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Picture } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const ClassName = Schema.String.annotate({ description: "Class names a page's own CSS can match, separated by spaces" })
  const Card = Schema.Struct({
    id: Schema.String.annotate({ description: "What the source calls the card. Several cards may share one" }),
    label: Schema.String.annotate({ description: "The card's words, with **bold**, *italic* and `code`" }),
    ticket: Schema.optionalKey(Schema.String.annotate({ description: "A ticket's name, such as MC-2037. A link when the board has a ticketBaseUrl" })),
    assigned: Schema.optionalKey(Schema.String.annotate({ description: "The person the card is assigned to" })),
    priority: Schema.optionalKey(Schema.String.annotate({ description: "How urgent it is: Very High, High, Medium, Low or Very Low" })),
    icon: Schema.optionalKey(Schema.String.annotate({ description: "The name of an icon, for a page that has icons" })),
    class: Schema.optionalKey(ClassName)
  }).annotate({ ...Part.named("card"), title: "Card", description: "One card on the board" })
  const Column = Schema.Struct({
    id: Schema.String.annotate({ description: "What the source calls the column" }),
    label: Schema.String.annotate({ description: "The column's heading" }),
    icon: Schema.optionalKey(Schema.String.annotate({ description: "The name of an icon, for a page that has icons" })),
    class: Schema.optionalKey(ClassName),
    cards: Schema.Array(Card).annotate({ description: "The cards in the column, top to bottom" })
  }).annotate({ ...Part.named("column", { steps: true }), title: "Column", description: "One column of the board, such as Todo or Done" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The board's name. Empty for none" }),
    ticketBaseUrl: Schema.optionalKey(Schema.String.annotate({ description: "Where a ticket goes, with #TICKET# where its name belongs" })),
    columnWidth: Schema.optionalKey(Schema.Finite.annotate({ description: "The width of a column in pixels, from 80 to 2000. 200 when left out" })),
    columns: Schema.Array(Column).annotate({ description: "The columns, left to right" })
  }).annotate({ title: "Kanban", description: "A kanban board: columns of cards, each card with where it is in its work" })
})()
export type Model = typeof Model.Type

/**
 * One card on the board: its words, and its ticket, the person it's assigned to, its priority and its icon.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Card = Column["cards"][number]

/**
 * One column of the board, such as Todo or Done: its heading and its cards, top to bottom.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Column = Model["columns"][number]

/**
 * The priorities a card can have, from the most urgent, which a check holds a card's to.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const PRIORITIES: ReadonlyArray<string> = ["Very High", "High", "Medium", "Low", "Very Low"]

/**
 * A board from its columns, each with a label and its cards. An id is its label unless given.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{
  title?: string | undefined
  ticketBaseUrl?: string | undefined
  columnWidth?: number | undefined
  columns: ReadonlyArray<Readonly<{
    id?: string
    label: string
    icon?: string
    class?: string
    cards?: ReadonlyArray<Readonly<Omit<Card, "id"> & { id?: string }>>
  }>>
}>): Model => ({
  title: spec.title ?? "",
  ...(spec.ticketBaseUrl === undefined ? {} : { ticketBaseUrl: spec.ticketBaseUrl }),
  ...(spec.columnWidth === undefined ? {} : { columnWidth: spec.columnWidth }),
  columns: spec.columns.map((column) => ({
    id: column.id ?? column.label,
    label: column.label,
    ...(column.icon === undefined ? {} : { icon: column.icon }),
    ...(column.class === undefined ? {} : { class: column.class }),
    cards: (column.cards ?? []).map((card) => ({ ...card, id: card.id ?? card.label }))
  }))
})

const priorityOf = (card: Card): string | undefined => {
  const wanted = (card.priority ?? "").trim().toLowerCase()
  return PRIORITIES.find((name) => name.toLowerCase() === wanted)
}

const ticketHref = (model: Model, card: Card): string | undefined => {
  if (model.ticketBaseUrl === undefined || card.ticket === undefined || card.ticket === "") return undefined
  return Sanitize.href(model.ticketBaseUrl.replace("#TICKET#", () => card.ticket ?? ""))
}

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  if (model.columns.length === 0) {
    found.push(Problem.make({
      code: "kanban-empty",
      severity: "warning",
      path: "columns",
      what: "The board has no columns",
      why: "There is nothing to draw",
      fix: "Add the columns of the board, each with its cards"
    }))
  }
  if (model.columnWidth !== undefined && !(model.columnWidth >= 80 && model.columnWidth <= 2000)) {
    found.push(Problem.make({
      code: "kanban-column-width",
      path: "columnWidth",
      what: `A column is ${model.columnWidth} pixels wide`,
      why: "Under 80 a card's words have no room, and over 2000 a board can't be shown",
      fix: "Set columnWidth from 80 to 2000, such as 200",
      change: Problem.set("columnWidth", 200)
    }))
  }
  if (model.ticketBaseUrl !== undefined) {
    if (Sanitize.href(model.ticketBaseUrl.replace("#TICKET#", "T-1")) === undefined) {
      found.push(Problem.make({
        code: "kanban-ticket-url",
        severity: "warning",
        path: "ticketBaseUrl",
        what: "The address tickets go to doesn't start with a scheme a page may link to",
        why: "A page links only to http, https, mailto and relative addresses, so tickets are drawn as plain words",
        fix: "Write the address with https, such as https://example.com/browse/#TICKET#"
      }))
    } else if (!model.ticketBaseUrl.includes("#TICKET#")) {
      found.push(Problem.make({
        code: "kanban-ticket-placeholder",
        severity: "warning",
        path: "ticketBaseUrl",
        what: "The address tickets go to has no #TICKET# in it",
        why: "Every ticket would go to the same address",
        fix: "Put #TICKET# where the ticket's name belongs"
      }))
    }
  }
  model.columns.forEach((column, c) => {
    column.cards.forEach((card, k) => {
      if (card.priority !== undefined && priorityOf(card) === undefined) {
        const near = Problem.closest(card.priority.trim(), PRIORITIES)
        found.push(Problem.make({
          code: "kanban-priority",
          severity: "warning",
          path: `columns[${c}].cards[${k}].priority`,
          what: `The card "${card.label}" has the priority "${card.priority}", which isn't one of ${Problem.quoted(PRIORITIES)}`,
          why: "It isn't marked on the card",
          fix: Option.match(near, { onNone: () => "Use one of the five priorities", onSome: (name) => `Use "${name}"` }),
          ...Option.match(near, { onNone: () => ({}), onSome: (name) => ({ change: Problem.set(`columns[${c}].cards[${k}].priority`, name) }) })
        }))
      }
    })
  })
  return found
}

const COLUMN_GAP = 12
const COLUMN_PAD = 8
const CARD_PAD = 10
const CARD_GAP = 8
/** The room between an icon and the words beside it, as Pele leaves. */
const ICON_GAP = 6

const titleOf = (model: Model): string => Prose.titleOf("Kanban board", model.title)

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const small = Math.max(10, size - 1)
  const measure = options.measure
  const resolve = { icons: options.icons, math: options.math }
  const own = Math.max(80, Math.min(2000, model.columnWidth ?? 200))
  const room = options.room === undefined ? Infinity : options.room - Frame.PAD * 2
  const count = model.columns.length
  const fits = count * (own + COLUMN_GAP) - COLUMN_GAP <= room
  const perRow = fits ? Math.max(count, 1) : Math.max(1, Math.floor((room + COLUMN_GAP) / (own + COLUMN_GAP)))
  const width = fits ? own : Math.max(Math.min(own, room), Math.min(Math.floor((room + COLUMN_GAP) / perRow) - COLUMN_GAP, own * 2))
  const cardWidth = width - COLUMN_PAD * 2
  const textWidth = cardWidth - CARD_PAD * 2
  const line = Math.round(size * 1.5)
  const smallLine = Math.round(small * 1.5)
  // An icon the page has takes 1.25 ems of the small size, as Pele draws one; one it doesn't have takes no room.
  const glyph = Math.round(small * 1.25)
  const iconOf = (name: string | undefined) => (name === undefined ? undefined : Label.icon(name, options.icons, glyph))
  const title = Frame.title(model.title, { size, measure, width: Math.max(room, 160) })
  const titleHeight = title?.height ?? 0
  type Words = ReturnType<typeof Label.layout>
  type Laid = Readonly<{ card: Card; label: Words; icon: Words | undefined; ticket: Words | undefined; assigned: Words | undefined; meta: number; height: number }>
  const columns = model.columns.map((column) => {
    const total = Label.layout(String(column.cards.length), { size: small, measure, align: "end" })
    const icon = iconOf(column.icon)
    const heading = Label.layout(column.label, { size, weight: 600, measure, ...resolve, align: "start", maxWidth: Math.max(40, cardWidth - 8 - total.width - 12 - (icon === undefined ? 0 : glyph + ICON_GAP)) })
    const cards: Array<Laid> = column.cards.map((card) => {
      const icon = iconOf(card.icon)
      const label = Label.layout(card.label, { size: small, measure, ...resolve, align: "start", maxWidth: textWidth - (icon === undefined ? 0 : glyph + ICON_GAP) })
      // A ticket that draws nothing, such as one of an icon the page has no drawing for, is no ticket and links nowhere.
      const written = card.ticket === undefined || card.ticket === "" ? undefined : Label.layout(card.ticket, { size: small, measure, ...resolve, align: "start", maxWidth: textWidth })
      const ticket = written === undefined || Label.empty(written) ? undefined : written
      const assigned = card.assigned === undefined || card.assigned === "" ? undefined : Label.layout(card.assigned, { size: small, measure, align: "end", maxWidth: textWidth })
      const stacked = ticket !== undefined && assigned !== undefined && ticket.width + assigned.width + 8 > textWidth
      const meta = stacked ? (ticket?.height ?? 0) + (assigned?.height ?? 0) : Math.max(ticket?.height ?? 0, assigned?.height ?? 0)
      return { card, label, icon, ticket, assigned, meta, height: CARD_PAD * 2 + Math.max(label.height, smallLine) + (meta > 0 ? 4 + meta : 0) }
    })
    return { column, total, icon, heading, cards }
  })
  const head = Math.max(line, ...columns.map((c) => c.heading.height)) + COLUMN_PAD * 2
  const bodies = columns.map((c) => c.cards.reduce((sum, card) => sum + card.height + CARD_GAP, 0))
  const rowTops: Array<number> = []
  const rowHeights: Array<number> = []
  for (let first = 0, y = 0; first < count; first += perRow) {
    const tallest = Math.max(CARD_GAP, ...bodies.slice(first, first + perRow))
    rowTops.push(y)
    rowHeights.push(head + tallest)
    y += head + tallest + COLUMN_GAP
  }
  const boardHeight = rowHeights.length === 0 ? 0 : (rowTops[rowTops.length - 1] ?? 0) + (rowHeights[rowHeights.length - 1] ?? 0)
  const boardWidth = Math.max(0, Math.min(count, perRow) * (width + COLUMN_GAP) - COLUMN_GAP)
  const inner = Math.max(boardWidth, title?.words.width ?? 0)
  const left = Frame.PAD + (inner - boardWidth) / 2
  const marks: Array<Mark> = []
  marks.push(...Frame.marks(title, Math.ceil(inner + Frame.PAD * 2)))
  // A column and a card are named by their ids, which a card moved to another column keeps.
  const columnIds = Parts.named(model.columns.map((column) => column.id))
  const cardIds = Parts.named(model.columns.flatMap((column) => column.cards.map((card) => card.id)))
  let cardAt = 0
  columns.forEach(({ column, total, icon, heading, cards }, c) => {
    const id = `column:${columnIds[c]}`
    const row = Math.floor(c / perRow)
    const x = left + (c % perRow) * (width + COLUMN_GAP)
    const y = Frame.PAD + titleHeight + (rowTops[row] ?? 0)
    marks.push({
      id,
      role: "column",
      of: ["columns", c],
      ...(column.class === undefined ? {} : { kind: column.class }),
      shape: { type: "box", x: r(x), y: r(y), width: width, height: r(rowHeights[row] ?? 0), radius: 6 },
      fill: "raised",
      stroke: "divider"
    })
    marks.push(Text.mark(`${id}:label`, "column-label", ["columns", c, "label"], heading, { x: x + COLUMN_PAD + 4, top: y + COLUMN_PAD + (head - COLUMN_PAD * 2 - heading.height) / 2 }))
    marks.push(Text.mark(`${id}:count`, "count", ["columns", c], total, { x: x + width - COLUMN_PAD - 4, top: y + COLUMN_PAD + (head - COLUMN_PAD * 2 - total.height) / 2, ink: "muted" }))
    if (icon !== undefined && column.icon !== undefined) {
      const ix = x + width - COLUMN_PAD - 4 - total.width - ICON_GAP - glyph
      const iy = y + COLUMN_PAD + (head - COLUMN_PAD * 2 - glyph) / 2
      marks.push({ id: `${id}:icon`, role: "column-icon", of: ["columns", c, "icon"], shape: { type: "text", x: r(ix), y: r(iy), width: glyph, height: glyph }, fill: "muted", words: icon, title: column.icon })
    }
    let top = y + head
    cards.forEach((laid, k) => {
      const card = laid.card
      const where = ["columns", c, "cards", k] as const
      const named = `card:${cardIds[cardAt++]}`
      const priority = priorityOf(card)
      const cx = x + COLUMN_PAD
      marks.push({
        id: named,
        role: "card",
        of: where,
        ...(card.class === undefined ? {} : { kind: card.class }),
        shape: { type: "box", x: r(cx), y: r(top), width: cardWidth, height: r(laid.height), radius: 5 },
        fill: "bg",
        stroke: "divider"
      })
      if (priority !== undefined) {
        const strong = priority === "Very High" || priority === "High"
        marks.push({
          id: `${named}:priority`,
          role: "priority",
          of: [...where, "priority"],
          kind: priority.toLowerCase().replace(" ", "-"),
          shape: { type: "path", segments: [["M", r(cx + 2.5), r(top + 5)], ["L", r(cx + 2.5), r(top + laid.height - 5)]] },
          stroke: priority === "Medium" ? "muted" : strong ? "accent" : "muted",
          strokeWidth: 3,
          opacity: priority === "High" || priority === "Low" ? 0.55 : 1,
          title: `Priority ${priority}`
        })
      }
      marks.push(Text.mark(`${named}:label`, "card-label", [...where, "label"], laid.label, { x: cx + CARD_PAD, top: top + CARD_PAD }))
      if (laid.icon !== undefined && card.icon !== undefined) {
        const ix = cx + cardWidth - CARD_PAD - glyph
        marks.push({ id: `${named}:icon`, role: "card-icon", of: [...where, "icon"], shape: { type: "text", x: r(ix), y: r(top + CARD_PAD + (smallLine - glyph) / 2), width: glyph, height: glyph }, fill: "fg", words: laid.icon, title: card.icon })
      }
      const bottom = top + laid.height - CARD_PAD
      if (laid.ticket !== undefined) {
        const href = ticketHref(model, card)
        marks.push(Text.mark(`${named}:ticket`, "ticket", [...where, "ticket"], laid.ticket, {
          x: cx + CARD_PAD,
          top: bottom - laid.meta,
          ink: href === undefined ? "muted" : "accent",
          ...(href === undefined ? {} : { link: { href, title: `Ticket ${Label.decode(card.ticket ?? "")}`, target: "_blank" }, press: true, least: 24 })
        }))
      }
      if (laid.assigned !== undefined) {
        marks.push(Text.mark(`${named}:assigned`, "assigned", [...where, "assigned"], laid.assigned, { x: cx + cardWidth - CARD_PAD, top: bottom - laid.assigned.height, ink: "muted" }))
      }
      top += laid.height + CARD_GAP
    })
  })
  const picture: Picture = {
    title: titleOf(model),
    width: Math.ceil(inner + Frame.PAD * 2),
    height: Math.ceil(boardHeight + titleHeight + Frame.PAD * 2),
    marks
  }
  return { ...picture, description: describe(model) }
}

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  if (model.columns.length === 0) return `${lines.join("\n")}A board with no columns.\n`
  const cards = model.columns.reduce((sum, column) => sum + column.cards.length, 0)
  lines.push(`A board of ${model.columns.length} columns and ${cards} cards.`, "")
  for (const column of model.columns) {
    lines.push(`## ${Label.decode(column.label)} (${column.cards.length})`, "")
    if (column.cards.length === 0) lines.push("No cards.", "")
    else {
      for (const card of column.cards) {
        const parts = [
          card.ticket === undefined ? undefined : `ticket ${Label.decode(card.ticket)}`,
          card.assigned === undefined ? undefined : `assigned to ${Label.decode(card.assigned)}`,
          card.priority === undefined ? undefined : `priority ${card.priority}`
        ].filter((part): part is string => part !== undefined)
        lines.push(`- ${Label.plain(card.label)}${parts.length === 0 ? "" : `, ${parts.join(", ")}`}`)
      }
      lines.push("")
    }
  }
  return `${lines.join("\n")}`
}

/**
 * The kanban board as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "kanban",
  title: titleOf,
  check,
  draw,
  describe
})
