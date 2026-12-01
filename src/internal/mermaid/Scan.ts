/**
 * What the readers of the line-by-line types share, ported from Mermaid's Jison lexers: the way a line's text
 * is cut at `#`, `:` and `;`, comments and blanks skipped, and the `accTitle` and `accDescr` statements, which
 * are read and set aside. Offsets are into the text as it was written, because `Source.read` blanks what it
 * takes out and keeps every line where it was.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/common/scan.ts, src/util/chars.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { isSpace } from "./Chars.ts"

export type Tokens = Readonly<{ types: number[]; texts: string[]; starts: number[] }>

export const lineEnd = (src: string, from: number): number => {
  const at = src.indexOf("\n", from)
  return at === -1 ? src.length : at
}

/** `word` is lowercase ASCII letters; the grammars are case-insensitive. */
export const keywordAt = (src: string, p: number, word: string): boolean => {
  for (let index = 0; index < word.length; index++) {
    if ((src.charCodeAt(p + index) | 32) !== word.charCodeAt(index)) return false
  }
  return true
}

/** Skips comments and whitespace. Stops at a line break that starts a token. A single `%` starts a comment. */
export const skipTrivia = (src: string, from: number): number => {
  const n = src.length
  let p = from
  while (p < n) {
    const c = src.charCodeAt(p)
    if (c === 37 && src.charCodeAt(p + 1) !== 123) p = lineEnd(src, p)
    else if (c === 10) return p
    else if (isSpace(c)) {
      do p++
      while (p < n && isSpace(src.charCodeAt(p)))
    } else if (c === 35) p = lineEnd(src, p)
    else return p
  }
  return p
}

const skipSpace = (src: string, from: number): number => {
  let p = from
  while (isSpace(src.charCodeAt(p))) p++
  return p
}

/**
 * Lexes an accTitle or accDescr statement at `p` and returns where it ends, or `p` if there is none. The token
 * types acc_title, acc_title_value, acc_descr, acc_descr_value and acc_descr_multiline_value must be numbered
 * consecutively from `first`.
 */
export const accessibility = (src: string, p: number, out: Tokens, first: number): number => {
  const descr = keywordAt(src, p, "accdescr")
  if (!descr && !keywordAt(src, p, "acctitle")) return p
  const n = src.length
  let q = skipSpace(src, p + 8)
  const c = src.charCodeAt(q)
  const emit = (type: number, s: number, e: number): void => {
    out.types.push(type)
    out.texts.push(src.slice(s, e))
    out.starts.push(s)
  }
  if (c === 58) {
    q = skipSpace(src, q + 1)
    const end = lineEnd(src, q)
    emit(descr ? first + 2 : first, p, q)
    emit(descr ? first + 3 : first + 1, q, end)
    return end
  }
  if (!descr || c !== 123) return p
  q = skipSpace(src, q + 1)
  while (src.charCodeAt(q) !== 125) {
    let end = src.indexOf("}", q)
    if (end === -1) end = n
    emit(first + 4, q, end)
    if (q === n) return n
    q = end
  }
  return q + 1
}
