/**
 * What the SVG writer writes text, attributes, names and numbers through: hardened XML, CSS and font-source escaping,
 * injective identifier escaping, the one number format, and the link check. `Svg.ts` makes most of them public for a
 * renderer of one's own (the live board's views among them).
 */
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"

const SANS = "system-ui, sans-serif"
const MONO = "ui-monospace, monospace"

const SAFE_CHARS = /^[\w#%(),./ +-]+$/
const URL_CALL = /(?:url|expression)\s*\(/i
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/
const HTTP = /^https?:\/\/.+$/i

/*
 * The characters the writer drops or escapes, as a regex class's ranges, written once. Each pattern that names a control
 * character is built from them (so no literal holds one, and they agree): what XML 1.0 forbids (C0 controls but tab,
 * line feed and return; U+FFFE and U+FFFF), the three it keeps, lone UTF-16 surrogates, and DEL and the C1 controls.
 */
const C0 = "\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f"
const KEPT = "\\t\\n\\r"
const NONCHARACTERS = "\\uFFFE\\uFFFF"
const SURROGATES = "\\uD800-\\uDFFF"
const DEL = "\\u007f"
const C1 = "\\u0080-\\u009f"

const BAD_SRC_WS = /*#__PURE__*/ new RegExp(`[\\s\\\\${DEL}${C1}]`)
const BAD_XML = /*#__PURE__*/ new RegExp(`[${C0}${SURROGATES}${NONCHARACTERS}]`)
/** What XML 1.0 forbids: C0 controls but tab, line feed and return, U+FFFE, U+FFFF and lone UTF-16 surrogates. */
const BAD_XMLS = /*#__PURE__*/ new RegExp(
  `[${C0}${NONCHARACTERS}]|[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]`,
  "g"
)
/** What text escapes or drops: what XML forbids, `&<>"`, and a return (which XML reads back as a line feed). */
const MARKUP = /*#__PURE__*/ new RegExp(`[${C0}\\r${SURROGATES}${NONCHARACTERS}&<>"]`)
/** What an attribute escapes or drops: as text, and tab and line feed too, which XML reads back as spaces there. */
const ATTR_MARKUP = /*#__PURE__*/ new RegExp(`[${C0}${KEPT}${SURROGATES}${NONCHARACTERS}&<>"]`)
const BAD_QUOTE = /*#__PURE__*/ new RegExp(`&#\\d+;|['\\\\;{}\\r\\n\\f${DEL}]`, "g")
/** What a link loses before it is checked: every C0 control and DEL. */
const HREF_CONTROLS = /*#__PURE__*/ new RegExp(`[${C0}${KEPT}${DEL}]`, "g")
const ESCAPES = /*#__PURE__*/ Array.makeBy(128, (c) => `_${c.toString(16)}_`)
/** Each of `&<>"` and a return, and the character reference it is written as, `&` first. */
const ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ["&", "&#38;"],
  ["<", "&#60;"],
  [">", "&#62;"],
  ["\"", "&#34;"],
  ["\r", "&#13;"]
]
/** In an attribute, tab and line feed as well. */
const ATTR_ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ["&", "&#38;"],
  ["<", "&#60;"],
  [">", "&#62;"],
  ["\"", "&#34;"],
  ["\r", "&#13;"],
  ["\t", "&#9;"],
  ["\n", "&#10;"]
]

/**
 * Text as a DOM takes it from the writer: what XML 1.0 forbids dropped (C0 controls but tab, line feed and return,
 * U+FFFE, U+FFFF and lone UTF-16 surrogates), `&<>"` kept, which the DOM escapes itself. Plain.
 * @stability unstable
 */
export const safeText = (s: string): string => (BAD_XML.test(s) ? String.replace(s, BAD_XMLS, "") : s)

/**
 * Text for XML 1.0 that reads back as it was: escapes `&<>"` and a return, and drops forbidden C0 controls,
 * U+FFFE/U+FFFF, and lone UTF-16 surrogates.
 */
export const xml = (s: string): string => {
  if (!MARKUP.test(s)) return s
  let out = safeText(s)
  for (const [c, ref] of ENTITIES) out = String.replaceAll(out, c, ref)
  return out
}

/** An attribute's value, as `xml` writes text, with tab and line feed escaped too: XML reads them back as spaces. */
export const xmlAttr = (s: string): string => {
  if (!ATTR_MARKUP.test(s)) return s
  let out = safeText(s)
  for (const [c, ref] of ATTR_ENTITIES) out = String.replaceAll(out, c, ref)
  return out
}

/**
 * Whether a CSS value cannot leave its declaration: non-empty, no `url(`, balanced `()`, `/` allowed. The writer
 * writes a colour only when it passes. Plain.
 * @stability unstable
 */
export const safeCssValue = (value: string): boolean => {
  if (String.trim(value) === "" || !SAFE_CHARS.test(value) || URL_CALL.test(value)) return false
  let depth = 0
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === "(") depth++
    else if (c === ")" && --depth < 0) return false
  }
  return depth === 0
}

/**
 * A font source URL safe inside `@font-face { src: url("...") }`: http(s), relative path, or base64 font data; never a
 * bare fragment (`#…`), which names no font file.
 */
export const safeFontSrc = (src: string): boolean =>
  src !== "" && !String.startsWith(src, "#") && !BAD_SRC_WS.test(src) && xml(src) === src &&
  (HTTP.test(src) || Text.isFontDataUrl(src) || (!String.startsWith(src, "//") && !SCHEME.test(src)))

// pattern-exception: PAT-04 — a loop per UTF-16 unit of every id and class name (bench: 2,000 ids, 38 ns an id native, 211 ns with String.charCodeAt's Option)
/* oxlint-disable effecttsgo/prefer-effect-string */
const escapeOutside = (dot: boolean) => (s: string): string => {
  let out = ""
  let from = 0
  for (let i = 0, c = 0; i < s.length; i++) {
    if ((((c = s.charCodeAt(i)) | 32) - 97) >>> 0 < 26 || (c - 48) >>> 0 < 10 || c === 45 || (dot && c === 46)) continue
    out += s.slice(from, i) + (ESCAPES[c] ?? `_${c.toString(16)}_`)
    from = i + 1
  }
  return from === 0 ? s : out + s.slice(from)
}
/* oxlint-enable effecttsgo/prefer-effect-string */

export const ident: (s: string) => string = /*#__PURE__*/ escapeOutside(false)
export const idOf: (s: string) => string = /*#__PURE__*/ escapeOutside(true)
export const quoted = (name: string): string => `"${String.replace(xml(name), BAD_QUOTE, "")}"`
/** Whether a family is a monospaced one, by its name: as text is measured with no table of it (`standIn` in text). */
export const isMonospaced = (family: string): boolean =>
  /mono(?!t)|(?<!uni)code|courier|menlo|consolas|inconsolata|monaco/i.test(family)
/**
 * The `font-family` the writer gives a face: the family quoted, then the system's monospace stack for a family that is
 * monospaced by its name and its sans stack for the rest; the sans stack alone for `""`. The families of `fallback`
 * stand between the two, each once. Plain.
 * @stability unstable
 */
export const fontStack = (name: string, fallback: ReadonlyArray<string> = []): string => {
  const system = isMonospaced(name) ? MONO : SANS
  return Array.join([...Array.map(Array.dedupe(name === "" ? fallback : [name, ...fallback]), quoted), system], ", ")
}
/**
 * The CSS custom property a palette token is written as: `--ed-` and the token, escaped as an identifier
 * (`cssVariable("accent")` is `--ed-accent`), which a page sets to rebrand a drawing. Plain.
 * @stability unstable
 */
export const cssVariable = (token: string): string => `--ed-${ident(token)}`

/**
 * The writer's one number format, to `places` decimals: no negative zero, and `0` for what is not finite, so no
 * attribute ever reads `Infinity` or `NaN`.
 */
export const fixed = (places: number) => (v: number): string => {
  const r = Number.round(v, places)
  return globalThis.Number.isFinite(r) ? `${r || 0}` : "0"
}

/**
 * A number as the writer writes it, in every attribute and style: to a hundredth, no negative zero, `0` for what is
 * not finite. Plain.
 * @stability unstable
 */
export const num: (v: number) => string = /*#__PURE__*/ fixed(2)

/**
 * A link's address as the writer writes it, if it is http, https, mailto, tel or relative; none otherwise, and the
 * mark is drawn unlinked. Controls are stripped, spaces kept. Plain.
 * @stability unstable
 */
export const safeHref = (href: string): string | undefined => {
  const h = String.trim(String.replace(href, HREF_CONTROLS, ""))
  if (h === "" || /^(\/\/|\/\\|\\)/.test(h)) return undefined
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}
