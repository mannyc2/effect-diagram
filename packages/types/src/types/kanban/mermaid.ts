/**
 * Mermaid `kanban`: columns at the first node's indent, cards deeper, their fields in `@{ ticket: '…' }`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Ordered from "@effect-diagram/doc/Order"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { Kanban } from "./index.ts"
import type { Kanban as Model } from "./model.ts"
import { placesIn } from "./places.ts"

const FIELDS = ["ticket", "assigned", "priority", "order"] as const
/** A value's quotes taken off: a single-quoted one's doubled quotes undone, then a double-quoted one's, as written. */
const unquoted = (raw: string) => {
  const t = String.trim(raw)
  return R.unquote(String.startsWith(t, "'") ? R.unquote(t, { single: "''" }) : t, { escapes: false })
}
const fresh = (cx: F.Reading, coll: string, raw: string) =>
  F.unique(
    /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u.test(raw) ? raw : R.dashSlug(raw, "column"),
    (id) => cx.find(coll, id) !== undefined,
    "-"
  )
const isCards = (u: unknown): u is Model["cards"] => Array.isArray(u)
const written = (id: unknown, name: unknown) => `${F.str(id)}["${K.bare(/"/).write(F.str(name))}"]`

/** What a node's `@{ … }` says: its fields, and a name in place of its words. */
const fieldsOf = (data: string, cx: F.Reading): F.Fields => {
  const said: F.Fields = {}
  for (const [, key = "", raw = ""] of String.matchAll(data, /(\w+)\s*:\s*('(?:[^']|'')*'|"[^"]*"|[^,}]*)/g)) {
    const value = unquoted(raw)
    if (key === "label") said["name"] = value
    else if (!Array.some(FIELDS, (f) => f === key)) cx.report(K.lossy(`${key} is not kept`))
    else if (key === "order" && !Ordered.isOrderKey(value)) {
      cx.report(K.lossy(`order ${value} is no order key; it is not kept`))
    } else if (value !== "") said[key] = value
  }
  return said
}

/** `id[words]@{ … }`: a column at the first node's indent, and deeper a card of the column before it. */
const node: F.Statement = {
  line: { re: "([^\\s[\\](){}@\"]*)\\s*(?:[[({]+\\s*(\"[^\"]*\"|[^\\])}]*?)\\s*[\\])}]+)?\\s*(?:@\\{(.*)\\})?" },
  coll: "columns",
  read: ([id = "", words, data = ""], cx) => {
    if (id === "" && words === undefined) return false
    const said = { name: words === undefined ? id : unquoted(words), ...fieldsOf(data, cx) }
    const { name } = said
    const column = Array.fromIterable(cx.parts("columns")).at(-1)
    const level = globalThis.Number(cx.model["level"] ??= cx.column())
    if (cx.column() < level) return cx.fail(`${name} is indented less than its column`)
    if (cx.column() === level) return void cx.add("columns", { id: fresh(cx, "columns", id || name), name })
    cx.add("cards", { ...(id && { id: fresh(cx, "cards", id) }), column: column?.["id"], ...said })
  },
  part: ({ id, name }, out) => {
    const cards = isCards(out.model["cards"]) ? out.model["cards"] : []
    out.block(written(id, name), () => {
      for (const card of Array.flatMap(placesIn(cards, F.str(id)), (i) => Array.fromNullishOr(cards[i]))) {
        const said = Array.flatMap(FIELDS, (f) => {
          const v = card[f]
          return v === undefined ? [] : [`${f}: '${String.replace(v, /'/g, "''")}'`]
        })
        out.line(`${written(card.id, card.name)}${said.length === 0 ? "" : `@{ ${Array.join(said, ", ")} }`}`)
      }
    })
    return true
  },
  done: (cx) => {
    delete cx.model["level"]
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "kanban",
  plain: true,
  expects: "a column or a card, id[words]",
  lines: K.lines,
  statements: [K.skip("::(.*)", "::"), node],
  config: { section: "kanban", keys: { ticketBaseUrl: "ticketBaseUrl" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Kanban, grammar)
