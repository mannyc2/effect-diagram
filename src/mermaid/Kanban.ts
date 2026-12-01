/**
 * Mermaid's `kanban` text as a board, and a board back as Mermaid. A node at the first indent is a column and
 * any other node is a card in the column above it, as Mermaid reads it. A card may carry `@{ ticket, assigned,
 * priority, label, icon }`; `::icon(name)` and `:::classes` under a node decorate it; the front matter's
 * `config.kanban` gives `ticketBaseUrl` and `sectionWidth`. A card indented less than its column is refused,
 * as it is by Mermaid.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/kanban/db.ts, src/diagrams/kanban/parser.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Predicate, Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Card, Column, Model } from "../types/Kanban.ts"
import { type as kanban } from "../types/Kanban.ts"
import * as Outline from "../internal/mermaid/Outline.ts"
import { parseYaml } from "../internal/mermaid/Yaml.ts"
import { type Unread, unread, stopped } from "../internal/mermaid/Tokenizer.ts"
import { frontMatter, read as readSource } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"
import { messageOf } from "../internal/Thrown.ts"

/** The board's section of the config: a column's width over 0, drawn from 80 to 2000, and the tickets' address. */
const KANBAN = /* @__PURE__ */ ConfigSection.make("kanban", {
  sectionWidth: Schema.Finite.check(Schema.isGreaterThan(0)),
  ticketBaseUrl: Schema.String
})

type Draft = { id: string; label: string; icon?: string; assigned?: string; ticket?: string; priority?: string; class?: string }
type DraftColumn = Draft & { cards: Array<Draft> }


const metadata = (at: number, id: string, data: string, node: Draft): Unread | undefined => {
  const yaml = data.includes("\n") ? `${data}\n` : `{\n${data}\n}`
  const parsed = parseYaml(yaml)
  if (Result.isFailure(parsed)) return unread(at, `The data of "${id}" isn't valid YAML: ${messageOf(parsed.failure).split("\n")[0]}`)
  const doc = parsed.success
  if (!Predicate.isObject(doc)) return undefined
  const present = (value: unknown): string | undefined =>
    value === undefined || value === null || value === false || value === "" || value === 0 || Number.isNaN(value) ? undefined : String(value)
  const shape = present(doc["shape"]) ?? ""
  if (shape !== shape.toLowerCase() || shape.includes("_")) return unread(at, `There is no shape "${shape}", and shape names are lowercase`)
  const label = present(doc["label"])
  const icon = present(doc["icon"])
  const assigned = present(doc["assigned"])
  const ticket = present(doc["ticket"])
  const priority = present(doc["priority"])
  if (label !== undefined) node.label = label
  if (icon !== undefined) node.icon = icon
  if (assigned !== undefined) node.assigned = assigned
  if (ticket !== undefined) node.ticket = ticket
  if (priority !== undefined) node.priority = priority
  return undefined
}

const finish = (draft: Draft): Card => ({
  id: draft.id,
  label: draft.label,
  ...(draft.ticket === undefined ? {} : { ticket: draft.ticket }),
  ...(draft.assigned === undefined ? {} : { assigned: draft.assigned }),
  ...(draft.priority === undefined ? {} : { priority: draft.priority }),
  ...(draft.icon === undefined ? {} : { icon: draft.icon }),
  ...(draft.class === undefined ? {} : { class: draft.class })
})

/**
 * Mermaid's `kanban`, read into the kanban board's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: kanban,
  keywords: [["kanban", /^\s*kanban/]],
  decode: (text) => {
    const source = readSource(text)
    return stopped(source, "kanban-syntax", "Write the columns at one indent and each column's cards under it, such as `todo[Todo]` then `  task[A task]`, after a line that says `kanban`", (src) => {
      const columns: Array<DraftColumn> = []
      let last: Draft | undefined
      let level = 0
      let misplaced: Draft | undefined
      const parsed = Outline.parse(src, {
        node: (at, depth, id, label, _shape, data) => {
          const node: Draft = { id, label }
          if (data !== undefined) {
            const err = metadata(at, id, data, node)
            if (err !== undefined) return err
          }
          if (misplaced !== undefined) return unread(at, `The card "${misplaced.label}" is indented less than its column, so it has no column`)
          if (columns.length === 0) level = depth
          last = node
          if (depth === level) columns.push({ ...node, cards: [] })
          else {
            columns[columns.length - 1]?.cards.push(node)
            if (depth < level) misplaced = node
          }
          if (depth === level) last = columns[columns.length - 1]
          return undefined
        },
        icon: (_at, name) => {
          if (last !== undefined && name !== "") last.icon = name
        },
        classes: (_at, names) => {
          if (last !== undefined && names !== "") last.class = names
        }
      }, true)
      if (Result.isFailure(parsed)) return Result.fail(parsed.failure)
      const config = KANBAN(source.config)
      return Result.succeed<Model>({
        title: source.title ?? "",
        ...(config.ticketBaseUrl === undefined ? {} : { ticketBaseUrl: config.ticketBaseUrl }),
        ...(config.sectionWidth === undefined ? {} : { columnWidth: Math.min(Math.max(config.sectionWidth, 80), 2000) }),
        columns: columns.map((column): Column => ({
          id: column.id,
          label: column.label,
          ...(column.icon === undefined ? {} : { icon: column.icon }),
          ...(column.class === undefined ? {} : { class: column.class }),
          cards: column.cards.map(finish)
        }))
      })
    })
  },
  encode: Reader.always((model) => {
    const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`
    /** Whether Mermaid's grammar reads the line as a column that is what the writer meant by it. */
    const says = (line: string, meant: (column: Column) => boolean): boolean =>
      Result.match(grammar.decode(`kanban\n  ${line}`), { onFailure: () => false, onSuccess: (board) => board.columns.some(meant) })
    /**
     * A node's words in their brackets. Words between quotes end at the first quote, so words with a quote go
     * bare where the grammar reads them bare, and with each quote as its code where it doesn't.
     */
    const words = (value: string): string =>
      value.includes('"') && says(`a[${value}]`, (column) => column.label === value) ? `[${value}]` : `["${value.replace(/"/g, "#quot;")}"]`
    /** An id made from one that no line gives. */
    const made = (value: string): string => value.replace(/[([\n){}@\s]+/g, "_") || "_"
    /** A node's id: the model's where the grammar reads it as one id, and one made from it where it doesn't. */
    const id = (value: string): string => (says(value, (column) => column.id === value) ? value : made(value))
    const config = [
      model.ticketBaseUrl === undefined ? "" : `    ticketBaseUrl: ${quote(model.ticketBaseUrl)}`,
      model.columnWidth === undefined ? "" : `    sectionWidth: ${model.columnWidth}`
    ].filter((line) => line !== "")
    const lines = [...frontMatter(model.title, config.length === 0 ? [] : ["config:", "  kanban:", ...config]), "kanban"]
    const decorate = (item: Pick<Column, "icon" | "class">, indent: string): void => {
      if (item.icon !== undefined) lines.push(`${indent}  ::icon(${item.icon})`)
      if (item.class !== undefined) lines.push(`${indent}  :::${item.class}`)
    }
    for (const column of model.columns) {
      lines.push(`  ${id(column.id)}${words(column.label)}`)
      decorate(column, "  ")
      for (const card of column.cards) {
        const data = [
          card.ticket === undefined ? "" : `ticket: ${quote(card.ticket)}`,
          card.assigned === undefined ? "" : `assigned: ${quote(card.assigned)}`,
          card.priority === undefined ? "" : `priority: ${quote(card.priority)}`
        ].filter((part) => part !== "")
        lines.push(`    ${id(card.id)}${words(card.label)}${data.length === 0 ? "" : `@{ ${data.join(", ")} }`}`)
        decorate(card, "    ")
      }
    }
    return `${lines.join("\n")}\n`
  })
})
