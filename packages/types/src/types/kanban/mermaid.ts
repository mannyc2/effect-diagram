/**
 * Mermaid `kanban` as a Grammar table: columns at the first node's indent and cards deeper, with
 * `@{ ticket, assigned, priority, label }` and `config.kanban.ticketBaseUrl`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { Kanban as Type } from "./index.ts"
import type { Card, Kanban } from "./model.ts"
import { placesIn } from "./places.ts"

/** An order key as `Order.OrderKey` checks it: base-62 digits, not ending in `0`. */
const KEY = /^[0-9A-Za-z]*[1-9A-Za-z]$/

const NODE = /^([^\s[\](){}@"]*)\s*(?:[[({]+\s*("[^"]*"|[^\])}]*?)\s*[\])}]+)?\s*(?:@\{([\s\S]*)\})?$/
const META = /(\w+)\s*:\s*('(?:[^']|'')*'|"[^"]*"|[^,}]*)/g
// pattern-exception: PAT-04 — a value's quotes taken off and a single-quoted one's doubled quotes undone, for every card's metadata read (bench: kanban parse 1.032 through effect/String, 0.963 native; String.replace takes no replacer function)
/* oxlint-disable effecttsgo/prefer-effect-string */
const unq = (v: string) =>
  v.trim().replace(/^'([\s\S]*)'$/, (_, x: string) => x.replace(/''/g, "'")).replace(/^"([\s\S]*)"$/, "$1")
/* oxlint-enable effecttsgo/prefer-effect-string */
const fresh = (id: string, taken: (id: string) => boolean) => {
  let out = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u.test(id) ? id : R.dashSlug(id, "column")
  for (let n = 2; taken(out); n++) out = `${String.replace(out, /-\d+$/, "")}-${n}`
  return out
}

const decoration: Grammar.Pattern<Kanban> = {
  pattern: "::{rest:Rest}",
  read: (_, v, cx) => R.lossy(cx, `::${v["rest"]} is not kept`)
}

const node = /*#__PURE__*/ R.stmt<Kanban>((m, raw, cx) => {
  const [, id = "", words, data] = NODE.exec(raw) ?? []
  if (id === "" && words === undefined) return cx.fail(`"${raw}" is no node: write id[words]`)
  const meta: Record<string, string> = Record.fromEntries(
    Array.map([...String.matchAll(data ?? "", META)], ([, k = "", x = ""]) => [k, unq(x)])
  )
  for (const k of Record.keys(meta)) {
    if (!/^(ticket|assigned|priority|label|order)$/.test(k)) R.lossy(cx, `${k} is not kept`)
  }
  const name = meta["label"] ?? (words === undefined ? id : unq(words))
  const level = cx.state["level"] ?? cx.span.column
  cx.state["level"] = level
  const column = m.columns.at(-1)
  if (cx.span.column === level) {
    return {
      ...m,
      columns: [...m.columns, { id: fresh(id || name, (x) => Array.some(m.columns, (c) => c.id === x)), name }]
    }
  }
  if (column === undefined || cx.span.column < Number(level)) {
    return cx.fail(`${name} is indented less than its column`)
  }
  const card: Card = {
    ...(id === "" ? {} : { id: fresh(id, (x) => Array.some(m.cards, (c) => c.id === x)) }),
    name,
    column: column.id
  }
  const key = meta["order"]
  if (key !== undefined && !KEY.test(key)) R.lossy(cx, `order ${key} is no order key; it is not kept`)
  const more = Record.fromEntries(
    Array.flatMap(["ticket", "assigned", "priority"], (k) => (meta[k] ? [[k, meta[k]]] : []))
  )
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked: KEY is OrderKey's own pattern
  const order = key !== undefined && KEY.test(key) ? { order: key as NonNullable<Card["order"]> } : {}
  return { ...m, cards: [...m.cards, { ...card, ...more, ...order }] }
})

export const grammar: Grammar.Grammar<Kanban> = /*#__PURE__*/ Grammar.make<Kanban>({
  keyword: "kanban",
  empty: () => ({ columns: [], cards: [] }),
  header: /*#__PURE__*/ R.header("kanban"),
  patterns: [decoration, node],
  front: {
    section: "kanban",
    fields: { ticketBaseUrl: /*#__PURE__*/ R.str("ticketBaseUrl") },
    write: (m) => R.orderFront(m, [])
  },
  write: (m, w, report) => {
    const clean = R.cleaner(report)
    const words = (t: string) => `["${clean(t, /"/g, "double quote")}"]`
    const quote = (t: string) => `'${String.replace(t, /'/g, "''")}'`
    w.block("kanban", () => {
      for (const col of m.columns) {
        const cards = Array.flatMap(placesIn(m.cards, col.id), (i) => Array.fromNullishOr(m.cards[i]))
        const emitCard = (c: Card) => {
          const meta = Array.flatMap(
            ["ticket", "assigned", "priority", "order"] as const,
            (k) => c[k] === undefined ? [] : [`${k}: ${quote(c[k])}`]
          )
          w.line(`${c.id ?? ""}${words(c.name)}${meta.length === 0 ? "" : `@{ ${Array.join(meta, ", ")} }`}`)
        }
        if (cards.length === 0) w.line(`${col.id}${words(col.name)}`)
        else w.block(`${col.id}${words(col.name)}`, () => Array.forEach(cards, emitCard))
      }
    })
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
