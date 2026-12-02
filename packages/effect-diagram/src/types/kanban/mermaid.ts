/**
 * Mermaid `kanban` as a Grammar table: nodes `id[words]`, `[words]` or bare words, a node at the first node's indent a
 * column and a deeper one a card in the column above, its `@{ ticket, assigned, priority, label }` read. An id used
 * twice is numbered (`id3-2`); `icon` and `shape`, and `::icon` and `:::class` lines, are lossy.
 * `config.kanban.ticketBaseUrl` is read and written.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../../Grammar.ts"
import * as G from "../../Grammar.ts"
import * as K from "../../internal/order.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Kanban as Type } from "./index.ts"
import type { Card, Kanban } from "./model.ts"

type P = Grammar.Pattern<Kanban>

const NODE = /^([^\s[\](){}@"]*)\s*(?:[[({]+\s*("[^"]*"|[^\])}]*?)\s*[\])}]+)?\s*(?:@\{([\s\S]*)\})?$/
const META = /(\w+)\s*:\s*('(?:[^']|'')*'|"[^"]*"|[^,}]*)/g
const unquote = (v: string) =>
  v.trim().replace(/^'([\s\S]*)'$/, (_, x: string) => x.replace(/''/g, "'")).replace(/^"([\s\S]*)"$/, "$1")
const fresh = (id: string, taken: (id: string) => boolean) => {
  let out = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u.test(id)
    ? id
    : id.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "column"
  for (let n = 2; taken(out); n++) out = `${out.replace(/-\d+$/, "")}-${n}`
  return out
}

const header: P = { pattern: "kanban", slots: {}, read: (m) => m }

const decoration: P = {
  pattern: "::{rest:Rest}",
  slots: {},
  read: (m, v, cx) => (cx.report(K.problem("lossy", "info", "", `::${v["rest"]} is not kept`)), m)
}

/** A node: a column at the first node's indent, else a card in the last column. */
const node: P = {
  pattern: "{line:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const [, id = "", words, data] = NODE.exec(String(v["line"] ?? "")) ?? []
    if (id === "" && words === undefined) throw new Error(`"${v["line"]}" is no node: write id[words]`)
    const meta: Record<string, string> = Object.fromEntries(
      [...(data ?? "").matchAll(META)].map(([, k = "", x = ""]) => [k, unquote(x)])
    )
    for (const k of Object.keys(meta)) {
      if (!/^(ticket|assigned|priority|label)$/.test(k)) cx.report(K.problem("lossy", "info", "", `${k} is not kept`))
    }
    const name = meta["label"] ?? (words === undefined ? id : unquote(words))
    const level = cx.state["level"] ?? cx.span.column
    cx.state["level"] = level
    const column = m.columns.at(-1)
    if (cx.span.column === level) {
      return {
        ...m,
        columns: [...m.columns, { id: fresh(id || name, (x) => m.columns.some((c) => c.id === x)), name }]
      }
    }
    if (column === undefined || cx.span.column < Number(level)) {
      throw new Error(`${name} is indented less than its column`)
    }
    const card: Card = {
      ...(id === "" ? {} : { id: fresh(id, (x) => m.cards.some((c) => c.id === x)) }),
      name,
      column: column.id
    }
    const more = Object.fromEntries(["ticket", "assigned", "priority"].flatMap((k) => (meta[k] ? [[k, meta[k]]] : [])))
    return { ...m, cards: [...m.cards, { ...card, ...more }] }
  }
}

const rows = (m: Kanban, report: Grammar.Report): ReadonlyArray<Grammar.Row<Kanban>> => {
  const clean = K.cleaner(report)
  const words = (t: string) => `["${clean(t, /"/g, "double quote")}"]`
  const quote = (t: string) => `'${t.replace(/'/g, "''")}'`
  const card = (c: Card) => {
    const meta = (["ticket", "assigned", "priority"] as const).flatMap((
      k
    ) => (c[k] === undefined ? [] : [`${k}: ${quote(c[k])}`]))
    return {
      pattern: node,
      values: { line: `${c.id ?? ""}${words(c.name)}${meta.length === 0 ? "" : `@{ ${meta.join(", ")} }`}` }
    }
  }
  const columns = m.columns.map((col) => ({
    pattern: node,
    values: { line: `${col.id}${words(col.name)}` },
    children: m.cards.filter((c) => c.column === col.id).map(card)
  }))
  return [{ pattern: header, values: {}, children: columns }]
}

const readFront = (m: Kanban, path: string, value: unknown): Kanban | undefined =>
  path === "config.kanban.ticketBaseUrl" && typeof value === "string" ? { ...m, ticketBaseUrl: value } : undefined

export const grammar = /*#__PURE__*/ (() =>
  G.make<Kanban>({
    keyword: "kanban",
    empty: () => ({ columns: [], cards: [] }),
    patterns: [header, decoration, node],
    readFront,
    writeFront: (m) =>
      K.front(m, [], m.ticketBaseUrl === undefined ? undefined : { kanban: { ticketBaseUrl: m.ticketBaseUrl } }),
    rows
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
