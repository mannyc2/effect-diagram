/**
 * Character tests on UTF-16 code units, as the readers' lexers read them with `charCodeAt`. Past the end of a
 * string the code is NaN, which is none of these.
 *
 * Portions ported from Pele 1.13.0 (src/util/chars.ts), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 */

/** Whitespace as `\s` sees it. */
export const isSpace = (c: number): boolean => {
  if (c < 128) return c === 32 || (c >= 9 && c <= 13)
  return (
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  )
}

export const isBlank = (c: number): boolean => c === 32 || c === 9

export const isDigit = (c: number): boolean => c >= 48 && c <= 57

/** A character of `\w`. */
export const isWord = (c: number): boolean => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
