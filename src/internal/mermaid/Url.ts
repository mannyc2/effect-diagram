/**
 * The check Mermaid makes on a click's link before it draws one: @braintree/sanitize-url's, which turns a link
 * that would run code into `about:blank`. Here such a link is none, which a reader leaves out. A link it keeps goes
 * on through the allow-list, which keeps to the schemes a page allows.
 *
 * Portions ported from Pele 1.13.0 (src/util/url.ts), Copyright (c) 2026 kepano, MIT License; the licence's text
 * is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import { decodeEntities } from "./Codes.ts"

const CODE_RUNNING = /^([^\w]*)(javascript|data|vbscript)/im
const NUMBERED = /&#(\w+)(^\w|;)?/g
const NAMED_CONTROL = /&(newline|tab);/gi
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2000-\u200D\uFEFF\uD800-\uDFFF\uFFFE\uFFFF]/gimu
const SCHEME = /^.+(:|&colon;)/gim
const ESCAPED_BLANK = /(\\|%5[cC])((%(6[eE]|72|74))|[nrt])/g

/** Percent escapes read, where they can be. */
const unescaped = (url: string): string => Result.getOrElse(Result.try(() => decodeURIComponent(url)), () => url)

/** Whether the text still holds what could hide a scheme. */
const hiding = (url: string): boolean => [CONTROL, NUMBERED, NAMED_CONTROL, ESCAPED_BLANK].some((pattern) => url.match(pattern) !== null)

/**
 * The link without the control characters, codes and escapes that could hide a scheme, and with `percent` its
 * percent escapes read too, round after round until none is left. Undefined for a link wrapped too many times to
 * be a real one.
 */
const unwrapped = (url: string, percent: boolean): string | undefined => {
  let out = percent ? unescaped(url.trim()) : url.trim()
  for (let round = 0; round < 32; round++) {
    out = out
      .replace(CONTROL, "")
      .replace(NUMBERED, (_whole: string, code: string) => String.fromCharCode(Number(code)))
      .replace(NAMED_CONTROL, "")
      .replace(CONTROL, "")
      .replace(ESCAPED_BLANK, "")
      .trim()
    if (percent) out = unescaped(out)
    if (!hiding(out)) return out
  }
  return undefined
}

/**
 * A link as Mermaid draws it, or none where Mermaid draws `about:blank`: a link that would run code, an empty one, one
 * wrapped too many times to be a real one, and an http or https link `URL` can't read. Unlike the check it ports, it
 * keeps percent escapes, so `file=A%26B` still names `A&B`.
 */
export const sanitizeUrl = (url: string): string | undefined => {
  const decoded = unwrapped(url, true)
  const kept = unwrapped(url, false)
  if (decoded === undefined || decoded === "" || kept === undefined || kept === "") return undefined
  if (decoded.startsWith(".") || decoded.startsWith("/")) return kept
  const scheme = decoded.trimStart().match(SCHEME)
  if (scheme === null) return kept
  const protocol = scheme[0].toLowerCase().trim()
  if (CODE_RUNNING.test(protocol)) return undefined
  const normalized = kept.trimStart().replace(/\\/g, "/")
  if (protocol !== "http:" && protocol !== "https:") return normalized
  return Result.match(Result.try(() => new URL(normalized)), { onFailure: () => undefined, onSuccess: (parsed) => parsed.href })
}

/** A link as written in a diagram, or none where Mermaid blanks it: its codes read first, so that they can't hide a scheme. */
export const safeUrl = (url: string): string | undefined => sanitizeUrl(decodeEntities(url))
