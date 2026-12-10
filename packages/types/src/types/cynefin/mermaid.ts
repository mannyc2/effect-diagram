/**
 * Cynefin, part 4 of 4: the Mermaid grammar and codec. `cynefin-beta`, domain blocks with quoted items,
 * `from --> to : "why"` moves, `title`/`accTitle`/`accDescr`, and `config.cynefin` front matter.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Cynefin } from "./index.ts"
import type { Cynefin as Model } from "./model.ts"

type Name = Model["domains"][number]["name"]
const init = () => ({
  ...R.titled(),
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
// pattern-exception: PAT-04 — a quoted item's escapes decoded (no Effect form: String.replace takes no replacer function)
// oxlint-disable-next-line effecttsgo/prefer-effect-string
const unq = (q: string) => String.slice(q, 1, -1).replace(/\\(.)/g, (_, c: string) => ESCAPES[c] ?? c)
const ensureDomain = (s: State, name: Name, cx: Grammar.Context<State>): void => {
  if (!Array.some(s.domains, (d) => d.id === name)) cx.track("domains", s.domains.push({ id: name, name }) - 1)
}

const line = /*#__PURE__*/ R.stmt<State>((s, raw, cx) => {
  const t = String.trim(raw)
  const meta = R.readMeta(s, t)
  if (meta !== undefined) return meta
  const move = MOVE.exec(t)
  if (move !== null) {
    const [, from, to, label] = move
    if (!isName(from) || !isName(to)) return cx.fail("a move goes from one of the five domains to another")
    ensureDomain(s, from, cx)
    ensureDomain(s, to, cx)
    const id = R.uniqueId(new Set(Array.map(s.moves, (x) => x.id)), `${from}-${to}`)
    cx.track("moves", s.moves.push({ id, from, to, ...(label !== undefined && { label: unq(label) }) }) - 1)
    return
  }
  const [, word, rest] = /^(\w*)(.*)$/s.exec(t) ?? []
  let body = t
  if (isName(word)) {
    if (s.seen.has(word) && Array.some(s.items, (i) => i.domain === word)) {
      R.lossy(cx, `${word} is written twice: its earlier items are dropped, as Mermaid does`, `/domains/${word}`)
      s.items = Array.filter(s.items, (i) => i.domain !== word)
    }
    ensureDomain(s, word, cx)
    s.seen.add(word)
    s.domain = word
    body = rest ?? ""
  }
  // pattern-exception: PAT-04 — a domain line's quoted items (bench: parse of 5e.3's types 1.027 with this and three more regex calls through effect/String, 1.013 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const items = body.match(STRINGS) ?? []
  // pattern-exception: PAT-04 — what a domain line holds besides its items (bench: parse of 5e.3's types 1.027 with this and three more regex calls through effect/String, 1.013 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  if (String.trim(body.replace(STRINGS, "")) !== "") {
    return cx.fail("expected a domain, quoted items, a move or a title")
  }
  if (items.length === 0) return
  if (s.domain === undefined) return cx.fail("an item comes after its domain's name")
  const taken = new Set(Array.map(s.items, (i) => i.id))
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
        const items = Array.filter(m.items, (i) => i.domain === d.id)
        const emit = () => {
          for (const i of items) {
            R.checkId(R.uniqueId(given, i.text), i.id, "items", report)
            w.line(R.escapeQuote(i.text))
          }
        }
        if (items.length === 0) w.line(d.name)
        else w.block(d.name, emit)
      }
      const nameOf = (id: string) =>
        Option.match(Array.findFirst(m.domains, (d) => d.id === id), { onNone: () => id, onSome: (d) => d.name })
      given.clear()
      for (const v of m.moves) {
        const [from, to] = [nameOf(v.from), nameOf(v.to)]
        R.checkId(R.uniqueId(given, `${from}-${to}`), v.id, "moves", report)
        w.line(`${from} --> ${to}${v.label !== undefined ? ` : ${R.escapeQuote(v.label)}` : ""}`)
      }
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Cynefin, grammar)
