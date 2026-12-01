/**
 * Mermaid's Cynefin diagram as a model, and back. `cynefin-beta`, then a title, `accTitle` and `accDescr`, a
 * domain's name with the quoted phrases under it, and `from --> to : "why"` for a move. A later block for a
 * domain replaces an earlier one, and a move from a domain to itself is dropped, as Mermaid does.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Block, Domain, Model, Transition } from "../types/Cynefin.ts"
import { type as cynefin } from "../types/Cynefin.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The diagram's section of the config. A seed of 0 is none. */
const CYNEFIN = /* @__PURE__ */ ConfigSection.make("cynefin", {
  seed: Schema.Finite.check(Schema.isBetween({ minimum: -1e15, maximum: 1e15 })),
  showDomainDescriptions: Schema.Boolean
})

const enum T {
  keywordColon,
  keyword,
  arrow,
  colon,
  domain,
  accDescr,
  accTitle,
  title,
  string,
  newline
}

const TOKENS: ReadonlyArray<L.TokenType> = [
  { name: "cynefin-beta:", pattern: "cynefin-beta:" },
  L.keyword("cynefin-beta"),
  { name: "-->", pattern: "-->" },
  { name: ":", pattern: ":" },
  { name: "DOMAIN_NAME", pattern: /complex|complicated|clear|chaotic|confusion/y },
  L.ACC_DESCR,
  L.ACC_TITLE,
  L.TITLE,
  L.STRING,
  L.NEWLINE,
  L.WHITESPACE,
  L.YAML,
  L.DIRECTIVE,
  L.SINGLE_LINE_COMMENT
]

const DOMAINS: Readonly<Record<string, Domain>> = {
  complex: "complex",
  complicated: "complicated",
  clear: "clear",
  chaotic: "chaotic",
  confusion: "confusion"
}

const domainOf = (text: string): Domain => DOMAINS[text] ?? "complex"

const quote = (text: string): string =>
  `"${text.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`

/**
 * Mermaid's `cynefin-beta`, read into the Cynefin framework's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: cynefin,
  keywords: [["cynefin", /^\s*cynefin-beta(?:[\s:]|$)/]],
  decode: (text) =>
    L.read<Model>(text, (source, src) => {
      const tokens = L.tokenize(src, TOKENS, L.LANGIUM)
      if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
      const r = new L.Cursor(tokens.success, TOKENS, L.LANGIUM)
      let title: string | undefined
      let accTitle: string | undefined
      let accDescr: string | undefined
      const domains: Array<Block> = []
      const transitions: Array<Transition> = []
      const skipLines = (): void => {
        while (r.kinds[r.i] === T.newline) r.i++
      }
      const endOfLine = (): void => {
        if (r.kind === -1) return
        if (r.kind !== T.newline) {
          r.fail("a line break or the end of the text")
          return
        }
        skipLines()
      }
      skipLines()
      if (r.kind !== T.keyword && r.kind !== T.keywordColon) {
        r.fail("'cynefin-beta'")
      } else {
        r.i++
      }
      while (r.kind !== -1) {
        switch (r.kind) {
          case T.newline:
            r.i++
            break
          case T.accDescr:
            accDescr = L.accDescrValue(r.take())
            endOfLine()
            break
          case T.accTitle:
            accTitle = L.accTitleValue(r.take())
            endOfLine()
            break
          case T.title:
            title = L.titleValue(r.take())
            endOfLine()
            break
          case T.domain: {
            const name = domainOf(r.take())
            if (r.accept(T.arrow)) {
              const to = domainOf(r.expect(T.domain))
              const label = r.accept(T.colon) ? L.stringValue(r.expect(T.string)) : undefined
              endOfLine()
              if (name !== to) transitions.push({ from: name, to, ...(label === undefined || label === "" ? {} : { label }) })
              break
            }
            const items: Array<string> = []
            skipLines()
            while (r.kinds[r.i] === T.string) {
              items.push(L.stringValue(r.take()))
              skipLines()
            }
            const at = domains.findIndex((block) => block.name === name)
            if (at === -1) domains.push({ name, items })
            else domains[at] = { name, items }
            break
          }
          default:
            r.fail("a domain, a move, a title, or a line break")
        }
      }
      if (r.error !== undefined) return Result.fail(r.error)
      const config = CYNEFIN(source.config)
      const named = title || source.title
      return Result.succeed({
        ...(named === undefined || named === "" ? {} : { title: named }),
        ...(accTitle === undefined || accTitle === "" ? {} : { accTitle: accTitle.replace(/^\s+/g, "") }),
        ...(accDescr === undefined || accDescr === "" ? {} : { accDescr: accDescr.replace(/\n\s+/g, "\n") }),
        domains,
        transitions,
        ...(config.seed === undefined || config.seed === 0 ? {} : { seed: config.seed }),
        ...(config.showDomainDescriptions === false ? { showDescriptions: false } : {})
      })
    }),
  encode: Reader.always((model) => {
    const config: Record<string, unknown> = {}
    if (model.seed !== undefined) config["seed"] = model.seed
    if (model.showDescriptions === false) config["showDomainDescriptions"] = false
    const title = Source.titled(model.title, Source.LANGIUM_TITLE)
    const lines: Array<string> = [...title.front]
    if (Object.keys(config).length > 0) lines.push(`%%{init: ${JSON.stringify({ cynefin: config })}}%%`)
    lines.push("cynefin-beta")
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    lines.push(...Emit.accLines(model))
    for (const block of model.domains) {
      lines.push("", `  ${block.name}`, ...block.items.map((item) => `    ${quote(item)}`))
    }
    if (model.transitions.length > 0) lines.push("")
    for (const move of model.transitions) {
      lines.push(`  ${move.from} --> ${move.to}${move.label === undefined ? "" : ` : ${quote(move.label)}`}`)
    }
    return lines.join("\n") + "\n"
  })
})
