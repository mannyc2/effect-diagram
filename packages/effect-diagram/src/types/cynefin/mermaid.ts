/**
 * Cynefin, part 4 of 4: the Mermaid grammar and codec. `cynefin-beta`, domain blocks with quoted items,
 * `from --> to : "why"` moves, `title`/`accTitle`/`accDescr`, and `config.cynefin` front matter.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Cynefin } from "./index.ts"
import type { Cynefin as Model } from "./model.ts"

type Name = Model["domains"][number]["name"]
const init = () => ({
  title: R.opt<string>(),
  description: R.opt<string>(),
  domain: R.opt<Name>(),
  domains: R.arr<Model["domains"][number]>(),
  items: R.arr<Model["items"][number]>(),
  moves: R.arr<Model["moves"][number]>(),
  seen: new Set<string>()
})
type State = ReturnType<typeof init>

const NAMES: ReadonlyArray<string> = ["complex", "complicated", "clear", "chaotic", "confusion"]
const isName = (s: string | undefined): s is Name => NAMES.includes(s ?? "")
const STRINGS = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g
const MOVE = /^(\w+)\s*-->\s*(\w+)\s*(?::\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?$/
const ESCAPES: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0" }
const unq = (q: string) => q.slice(1, -1).replace(/\\(.)/g, (_, c: string) => ESCAPES[c] ?? c)
const ensureDomain = (s: State, name: Name, cx: Grammar.Context<State>): void => {
  if (!s.domains.some((d) => d.id === name)) cx.track("domains", s.domains.push({ id: name, name }) - 1)
}

const line = /*#__PURE__*/ R.stmt<State>((s, raw, cx) => {
  const t = raw.trim()
  const meta = R.readMeta(s, t)
  if (meta !== undefined) return meta
  const move = MOVE.exec(t)
  if (move !== null) {
    const [, from, to, label] = move
    if (!isName(from) || !isName(to)) return cx.fail("a move goes from one of the five domains to another")
    ensureDomain(s, from, cx)
    ensureDomain(s, to, cx)
    const id = R.uniqueId(new Set(s.moves.map((x) => x.id)), `${from}-${to}`)
    return void cx.track("moves", s.moves.push({ id, from, to, ...(label !== undefined && { label: unq(label) }) }) - 1)
  }
  const [, word, rest] = /^(\w*)(.*)$/s.exec(t) ?? []
  let body = t
  if (isName(word)) {
    if (s.seen.has(word) && s.items.some((i) => i.domain === word)) {
      R.lossy(cx, `${word} is written twice: its earlier items are dropped, as Mermaid does`, `/domains/${word}`)
      s.items = s.items.filter((i) => i.domain !== word)
    }
    ensureDomain(s, word, cx)
    s.seen.add(word)
    s.domain = word
    body = rest ?? ""
  }
  const items = body.match(STRINGS) ?? []
  if (body.replace(STRINGS, "").trim() !== "") return cx.fail("expected a domain, quoted items, a move or a title")
  if (items.length === 0) return
  if (s.domain === undefined) return cx.fail("an item comes after its domain's name")
  const taken = new Set(s.items.map((i) => i.id))
  for (const q of items) {
    const text = unq(q)
    cx.track("items", s.items.push({ id: R.uniqueId(taken, text), domain: s.domain, text }) - 1)
  }
})

/** The Cynefin grammar: the header, then the blocks and the moves. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "cynefin-beta",
  init,
  header: /*#__PURE__*/ R.header("cynefin-beta"),
  patterns: [line],
  finish: (s) => ({ ...R.plainFront(s), domains: s.domains, items: s.items, moves: s.moves }),
  front: {
    section: "cynefin",
    fields: {
      seed: /*#__PURE__*/ R.num("seed"),
      showDomainDescriptions: /*#__PURE__*/ R.bool("showDescriptions")
    },
    write: R.plainFront
  },
  write: (m, w, report) =>
    w.block("cynefin-beta", () => {
      const [given, names] = [new Set<string>(), new Set<string>()]
      for (const d of m.domains) {
        R.checkId(d.name, d.id, "domains", report)
        if (names.has(d.name)) {
          R.lossy({ report }, `${d.name} is named twice: Mermaid keeps the later block's items`, `/domains/${d.id}`)
        }
        names.add(d.name)
        const items = m.items.filter((i) => i.domain === d.id)
        const emit = () => {
          for (const i of items) {
            R.checkId(R.uniqueId(given, i.text), i.id, "items", report)
            w.line(R.escapeQuote(i.text))
          }
        }
        if (items.length === 0) w.line(d.name)
        else w.block(d.name, emit)
      }
      const nameOf = (id: string) => m.domains.find((d) => d.id === id)?.name ?? id
      given.clear()
      for (const v of m.moves) {
        const [from, to] = [nameOf(v.from), nameOf(v.to)]
        R.checkId(R.uniqueId(given, `${from}-${to}`), v.id, "moves", report)
        w.line(`${from} --> ${to}${v.label !== undefined ? ` : ${R.escapeQuote(v.label)}` : ""}`)
      }
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Cynefin, grammar)
