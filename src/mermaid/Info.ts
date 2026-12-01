/**
 * Mermaid's info diagram as a model, and back. `info`, then `showInfo` if the version is wanted, then a title,
 * `accTitle` and `accDescr`, each on a line.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Model } from "../types/Info.ts"
import { type as info } from "../types/Info.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as Grammar from "./Grammar.ts"

const enum T {
  showInfo,
  info,
  accDescr,
  accTitle,
  title,
  newline
}

const TOKENS: ReadonlyArray<L.TokenType> = [
  L.keyword("showInfo"),
  L.keyword("info"),
  L.ACC_DESCR,
  L.ACC_TITLE,
  L.TITLE,
  L.NEWLINE,
  L.WHITESPACE,
  L.YAML,
  L.DIRECTIVE,
  L.SINGLE_LINE_COMMENT
]

/**
 * Mermaid's `info`, read into the info diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: info,
  keywords: [["info", /^\s*info/]],
  decode: (text) =>
    L.read<Model>(text, (source, src) => {
      const tokens = L.tokenize(src, TOKENS, L.LANGIUM)
      if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
      const r = new L.Cursor(tokens.success, TOKENS, L.LANGIUM)
      let title: string | undefined
      let accTitle: string | undefined
      let accDescr: string | undefined
      while (r.kind === T.newline) r.i++
      r.expect(T.info)
      while (r.kind === T.newline) r.i++
      const showInfo = r.accept(T.showInfo)
      if (showInfo) while (r.kind === T.newline) r.i++
      while (r.kind !== -1) {
        const kind = r.kind
        if (kind === T.accDescr) accDescr = L.accDescrValue(r.take())
        else if (kind === T.accTitle) accTitle = L.accTitleValue(r.take())
        else if (kind === T.title) title = L.titleValue(r.take())
        else {
          r.fail("a title or the end of the text")
          break
        }
        if (r.kind === -1) break
        if (r.kind !== T.newline) {
          r.fail("a line break or the end of the text")
          break
        }
        while (r.kind === T.newline) r.i++
      }
      if (r.error !== undefined) return Result.fail(r.error)
      const named = title || source.title
      return Result.succeed({
        showInfo,
        ...(named === undefined || named === "" ? {} : { title: named }),
        ...(accTitle === undefined || accTitle === "" ? {} : { accTitle: accTitle.replace(/^\s+/g, "") }),
        ...(accDescr === undefined || accDescr === "" ? {} : { accDescr: accDescr.replace(/\n\s+/g, "\n") })
      })
    }),
  encode: Reader.always((model) => {
    const title = Source.titled(model.title, Source.LANGIUM_TITLE)
    const lines = [...title.front, model.showInfo ? "info showInfo" : "info"]
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    lines.push(...Emit.accLines(model))
    return lines.join("\n") + "\n"
  })
})
