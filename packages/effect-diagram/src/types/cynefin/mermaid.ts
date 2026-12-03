/**
 * Cynefin, part 4 of 4: the Mermaid grammar and codec. `cynefin-beta`, then `title`, `accTitle:` and `accDescr:`, a
 * domain's name with its items quoted under it (or after it on its line), and `from --> to : "why"` for a move. A
 * later block for a domain replaces the earlier one's items, as Mermaid does, reported `lossy`; a domain a move names
 * with no block joins `domains`, empty. Front matter's `config.cynefin` gives `seed` and `showDomainDescriptions`.
 *
 * Ids: a domain's is its name; an item's its words, a move's `from-to`, made a part id (characters other than
 * letters, digits, `_`, `.` and `-` become `_`; a repeat gets `_2`, `_3`). The text has no ids.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Cynefin } from "./index.ts"
import type { Cynefin as Model } from "./model.ts"

type P = Grammar.Pattern<Model>
type Name = Model["domains"][number]["name"]

const NAMES: ReadonlyArray<string> = ["complex", "complicated", "clear", "chaotic", "confusion"]
const isName = (s: string | undefined): s is Name => NAMES.includes(s ?? "")
const STRINGS = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g
const MOVE = /^(\w+)\s*-->\s*(\w+)\s*(?::\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?$/
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
const ESCAPES: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0" }
const unquote = (q: string) => q.slice(1, -1).replace(/\\(.)/g, (_, c: string) => ESCAPES[c] ?? c)
const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"
const idOf = (text: string, taken: (id: string) => boolean) => {
  let id = slug(text)
  for (let k = 2, first = id; taken(id); k++) id = `${first}_${k}`
  return id
}
/** The model with the domain in `domains`. */
const named = (m: Model, name: Name): Model =>
  m.domains.some((d) => d.id === name) ? m : { ...m, domains: [...m.domains, { id: name, name }] }

const header: P = { pattern: "{kw}", slots: { kw: { _tag: "Word", of: ["cynefin-beta"] } }, read: (m) => m }

const line: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, c) => {
    const t = String(v["s"] ?? "").trim()
    const meta = META.exec(t)
    if (meta !== null) {
      const [, title, acc, said, block] = meta
      return title !== undefined || acc !== undefined
        ? { ...m, title: (title ?? acc ?? "").trim() }
        : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
    }
    const move = MOVE.exec(t)
    if (move !== null) {
      const [, from, to, label] = move
      if (!isName(from) || !isName(to)) throw new Error(`a move goes from one of the five domains to another`)
      const n = named(named(m, from), to)
      const id = idOf(`${from}-${to}`, (id) => n.moves.some((x) => x.id === id))
      return { ...n, moves: [...n.moves, { id, from, to, ...(label === undefined ? {} : { label: unquote(label) }) }] }
    }
    const [, word, rest] = /^(\w*)(.*)$/s.exec(t) ?? []
    let [n, body, at] = [m, t, c.state["domain"]]
    if (isName(word)) {
      if (c.state[word] === true && m.items.some((i) => i.domain === word)) {
        const message = `${word} is written twice: its earlier items are dropped, as Mermaid does`
        c.report({ code: "lossy", severity: "warning", at: `/domains/${word}`, message })
        n = { ...m, items: m.items.filter((i) => i.domain !== word) }
      }
      ;[n, body, at, c.state[word], c.state["domain"]] = [named(n, word), rest ?? "", word, true, word]
    }
    const items = body.match(STRINGS) ?? []
    if (body.replace(STRINGS, "").trim() !== "") throw new Error("expected a domain, quoted items, a move or a title")
    if (items.length === 0) return n
    if (typeof at !== "string") throw new Error("an item comes after its domain's name")
    for (const q of items) {
      const [text, taken] = [unquote(q), new Set(n.items.map((i) => i.id))]
      n = { ...n, items: [...n.items, { id: idOf(text, (id) => taken.has(id)), domain: at, text }] }
    }
    return n
  }
}

/** The keys whose values are given; undefined when none is. */
const defined = (o: Record<string, unknown>) => {
  const given = Object.entries(o).filter(([, v]) => v !== undefined)
  return given.length === 0 ? undefined : Object.fromEntries(given)
}

/** The Cynefin grammar: the header, then the blocks and the moves. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "cynefin-beta",
  empty: () => ({ domains: [], items: [], moves: [] }),
  patterns: [header, line],
  readFront: (m, path, value) =>
    path === "config.cynefin.seed" && typeof value === "number" && Number.isFinite(value)
      ? { ...m, seed: value }
      : path === "config.cynefin.showDomainDescriptions" && typeof value === "boolean"
      ? { ...m, showDescriptions: value }
      : undefined,
  writeFront: (m) => {
    const config = defined({ seed: m.seed, showDomainDescriptions: m.showDescriptions })
    return defined({ title: m.title, description: m.description, config: config && { cynefin: config } }) ?? {}
  },
  rows: (m, report) => {
    const lossy = (at: string, message: string) => report({ code: "lossy", severity: "warning", at, message })
    const [given, names] = [new Set<string>(), new Set<string>()]
    const own = (
      at: string,
      was: string,
      id: string
    ) => (was === id ? undefined : lossy(at, `${was} reads back as ${id}`))
    const blocks = m.domains.map((d) => {
      own(`/domains/${d.id}`, d.id, d.name)
      if (names.has(d.name)) {
        lossy(`/domains/${d.id}`, `${d.name} is named twice: Mermaid keeps the later block's items`)
      }
      names.add(d.name)
      const items = m.items.filter((i) => i.domain === d.id).map((i) => {
        const id = idOf(i.text, (x) => given.has(x))
        given.add(id)
        own(`/items/${i.id}`, i.id, id)
        return { pattern: line, values: { s: quote(i.text) } }
      })
      return { pattern: line, values: { s: d.name }, children: items }
    })
    const nameOf = (id: string) => m.domains.find((d) => d.id === id)?.name ?? id
    given.clear()
    const moves = m.moves.map((v) => {
      const [from, to] = [nameOf(v.from), nameOf(v.to)]
      const id = idOf(`${from}-${to}`, (x) => given.has(x))
      given.add(id)
      own(`/moves/${v.id}`, v.id, id)
      return { pattern: line, values: { s: `${from} --> ${to}${v.label === undefined ? "" : ` : ${quote(v.label)}`}` } }
    })
    return [{ pattern: header, values: { kw: "cynefin-beta" }, children: [...blocks, ...moves] }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Cynefin, grammar)
