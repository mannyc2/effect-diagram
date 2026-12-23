/**
 * Mermaid `cynefin-beta`: a domain and its quoted items, and moves as `from --> to : "why"`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { Cynefin } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Cynefin)

const ESCAPES: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0" }
const TEXT: F.As = { ...K.QUOTED, read: (raw) => R.unescape(String.slice(raw, 1, -1), ESCAPES) }
const NAME = "(complex|complicated|clear|chaotic|confusion)\\b"

/** A domain by its name, which is its id. */
const domain = <const K extends string>(field: K): F.Piece<{ readonly [k in K]: string }> => ({
  re: NAME,
  read: (to, [name = ""], cx) => {
    to[field] = name
    if (field !== "id") cx.named("domains", { id: name, name })
    else to["name"] = name
  },
  write: ({ [field]: id }, { model }) => {
    const [found] = Array.filter(F.partsOf(model, "domains"), (d) => d["id"] === id)
    return F.str(found?.["name"] ?? id)
  }
})
const block = /*#__PURE__*/ lines.group("domains", /*#__PURE__*/ domain("id"))

/** A domain's name and the items after it, each on a line of its own. */
const split = (text: string): ReadonlyArray<F.Line> =>
  Array.flatMap(R.descrLines(text), (l) => {
    const [, name = "", items] = /^\s*(\w*)((?:\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))+)\s*$/.exec(l.text) ?? []
    if (items === undefined) return [l]
    const all = Array.map([...String.matchAll(items, /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g)], ([text]) => text)
    return Array.map([name, ...all], (text) => ({ ...l, text }))
  })

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "cynefin-beta",
  expects: "a domain (complex, complicated, clear, chaotic or confusion), a quoted item, or a move between two domains",
  lines: split,
  statements: [
    K.meta("front"),
    {
      ...block,
      read: (got, cx) => {
        block.read(got, cx)
        const [name = ""] = got
        if (!Array.some([...cx.parts("items")], (i) => i["domain"] === name)) return
        cx.report(
          K.lossy(`${name} is written twice: its earlier items are dropped, as Mermaid does`, `/domains/${name}`)
        )
        cx.drop("items", (i) => i["domain"] === name)
      }
    },
    lines.add("items", F.text("text", TEXT), {
      id: (i) => R.slug(F.str(i["text"])),
      outside: () => "an item comes after its domain's name"
    }),
    lines.add("moves", F.line`${domain("from")} --> ${domain("to")}${F.opt` : ${F.text("label", TEXT)}`}`, {
      id: (m) => `${F.str(m["from"])}-${F.str(m["to"])}`
    })
  ],
  config: { section: "cynefin", keys: { seed: "seed", showDomainDescriptions: "showDescriptions" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Cynefin, grammar)
