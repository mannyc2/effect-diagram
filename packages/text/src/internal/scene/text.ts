/**
 * Plain text measuring: advance widths from font tables, balanced wrapping, ellipsis. No Effect runtime, so a drawing
 * can measure in its inner loop and a page that only draws loads nothing else.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as G from "./geist.ts"
import type * as Text from "./textTypes.ts"

const codes = /*#__PURE__*/ Array.map(
  /*#__PURE__*/ Array.fromIterable(G.chars),
  (c) => Option.getOrElse(String.codePointAt(c, 0), () => 0)
)
const weights = [G.w400, G.w500, G.w600] as const
const tables = /*#__PURE__*/ Array.map(weights, (w) => new Map(Array.map(codes, (cp, i) => [cp, w[i] ?? 0] as const)))
const slot = (weight: number) => (weight <= 450 ? 0 : weight <= 550 ? 1 : 2)

// pattern-exception: PAT-04 — the measuring loop, per character of every label (bench: textWraps 3.1× on effect/String; Number.clamp and between 9 to 50× in per-element loops, PAT-04)
/* oxlint-disable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number */

const inRanges = (cp: number, rs: ReadonlyArray<number>): boolean => {
  for (let i = 0; i < rs.length; i += 2) if (cp >= (rs[i] ?? 0) && cp <= (rs[i + 1] ?? -1)) return true
  return false
}
// dprint-ignore: zero-width controls/marks/ZWJ and East Asian Wide/Fullwidth/emoji fallback pairs
const ZERO = [0, 8, 10, 31, 127, 127, 0x0300, 0x036f, 0x064b, 0x065f, 0x0670, 0x0670, 0x200b, 0x200d, 0x3099, 0x309a, 0xfe00, 0xfe0f, 0xfeff, 0xfeff]
// dprint-ignore
const WIDE = [0x1100, 0x115f, 0x2329, 0x232a, 0x2e80, 0x303e, 0x3040, 0xa4cf, 0xa960, 0xa97c, 0xac00, 0xd7a3, 0xf900, 0xfaff, 0xfe10, 0xfe19, 0xfe30, 0xfe6f, 0xff01, 0xff60, 0xffe0, 0xffe6, 0x1f300, 0x1faff, 0x20000, 0x3fffd]

const advanceAt = (table: ReadonlyMap<number, number> | undefined, cp: number): number => {
  if (cp === 9) return (table?.get(32) ?? table?.get(110) ?? 0) * 4
  if (inRanges(cp, ZERO)) return 0
  const hit = table?.get(cp)
  if (hit !== undefined) return hit
  if (inRanges(cp, WIDE)) return G.unitsPerEm
  const n = table?.get(110) ?? 0
  return Number.between(cp, { minimum: 1536, maximum: 1791 }) ? n * 0.68 : n
}

/** ASCII advances per weight, read by index: labels are mostly ASCII, and a Map lookup per character dominates. */
const ascii = /*#__PURE__*/ Array.map(tables, (t) => Float64Array.from({ length: 128 }, (_, cp) => advanceAt(t, cp)))

/** The bundled default face (the Geist subset), at 400, 500 and 600. Unknown: 1 em for wide/emoji, Arabic ~0.4 em, marks 0, else "n". */
export const builtin: Text.Table = {
  unitsPerEm: G.unitsPerEm,
  ascent: G.ascent,
  descent: G.descent,
  advance: (cp, weight = 400) => advanceAt(tables[slot(weight)], cp),
  kern: () => 0
}

/** A string's width in px at a size and weight, from a table. */
const widthOf = (table: Text.Table, text: string, size: number, weight: number): number => {
  let units = 0
  const fast = table === builtin ? ascii[slot(weight)] : undefined
  if (fast !== undefined) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      const cp = c < 128 ? c : text.codePointAt(i) ?? c
      units += cp < 128 ? fast[cp] ?? 0 : advanceAt(tables[slot(weight)], cp)
      if (cp > 0xffff) i++
    }
    return (units * size) / table.unitsPerEm
  }
  let left = -1
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp === 9) units += table.advance(32, weight) * 4
    else if (cp !== 10 && cp !== 13) units += table.advance(cp, weight) + (left < 0 ? 0 : table.kern(left, cp))
    left = cp === 9 || cp === 10 || cp === 13 ? -1 : cp
  }
  return (units * size) / table.unitsPerEm
}

/* oxlint-enable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number */

interface Seg {
  readonly text: string
  readonly w: number
  /** A space comes before this segment on its line. */
  readonly space: boolean
}

/**
 * The characters of Chinese and Japanese, their marks among them, as a regular expression's class: by script, and the
 * marks by range, never by script extension, which a newer Unicode widens (`·` is Han's too since 16), so that lines
 * break alike in every engine.
 */
const HAN = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\u3001-\\u303f\\u3099-\\u30ff\\u3190-\\u33ff\\uff01-\\uff9f"
/** What no line ends after, and what none starts with: a mark on the character before it (`か` + U+3099) among them. */
const OPENS = "(\\[{<\"'«‘“〈《「『【（"
const CLOSES = "!\"'),./:;?\\]}«»–‘’“”…、。々〉》」』】・！），．：；？\\p{M}\\u200d\\u2060\\uff9e\\uff9f"

/**
 * Where a word may break: after a dash, a slash, an underscore, `:`, `,`, `;`, `|` or an ideographic space; never at a
 * full stop (`Britain.Some`).
 */
const BREAK_AFTER = /(?<=[-/–—_:,;|\u3000])(?=\S)/
const HAS_HAN = /*#__PURE__*/ (() => new RegExp(`[${HAN}]`, "u"))()
/** In a text with Chinese or Japanese, also beside each of their characters: not after what opens, nor before what closes. */
const BREAK_BESIDE = /*#__PURE__*/ (() =>
  new RegExp(
    `${BREAK_AFTER.source}|(?<=(?![${OPENS}])[${HAN}])(?=[^\\s${CLOSES}-])|(?<=[^\\s${OPENS}])(?=(?![${CLOSES}])[${HAN}])`,
    "u"
  ))()
/** The scripts a cut word takes no hyphen in: Chinese, Japanese, and Korean, whose lines end at its spaces as Latin's do. */
const UNHYPHENATED = /*#__PURE__*/ (() => new RegExp(`[${HAN}\\p{sc=Hangul}]`, "u"))()
/**
 * Where a word too wide for its line breaks first: before a full stop or an opening bracket (`network` `.ts`,
 * `RejectPromise` `(reason)`), or before a capital after a small letter (`Ordered` `Collection`).
 */
const INSIDE = /(?=[.(]\S)|(?<=\p{Ll})(?=\p{Lu})/gu
const SLACK = 0.01

// pattern-exception: PAT-04 — the wrapping loop, per word of every label (bench: textWraps 1.31× on effect/Array)
/* oxlint-disable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-array */

/** The largest integer in `[lo, hi]` that `ok` holds for, by halving, as `ok` holds up to some point and not after. */
const lastFit = (lo: number, hi: number, ok: (n: number) => boolean): Option.Option<number> => {
  let best: number | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    if (ok(mid)) {
      best = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return Option.fromUndefinedOr(best)
}

/** Where a word breaks of itself (`INSIDE`), in code points from its start: walked along the matches' UTF-16 offsets. */
const naturalOf = (s: string, cps: ReadonlyArray<string>): ReadonlyArray<number> => {
  const out: Array<number> = []
  let k = 0
  let u = 0
  for (const m of s.matchAll(INSIDE)) {
    while (k < cps.length && u < m.index) u += (cps[k++] ?? "").length
    if (u === m.index) out.push(k)
  }
  return out
}

/**
 * A word's lines at `max`: each cut at the last natural boundary that fits, else after as many code points as fit (by
 * halving, never splitting a surrogate pair), with a hyphen where the script takes one, never leaving a line one or two
 * code points. Each line measures little more of the word than it holds, so a word takes time by its length.
 */
const cut = (s: string, max: number, width: (s: string) => number): Array.NonEmptyArray<string> => {
  if (width(s) <= max + SLACK) return [s]
  const cps = Array.fromIterable(s)
  const natural = naturalOf(s, cps)
  const lines: Array<string> = []
  const said = (from: number, to: number, end = "") => cps.slice(from, to).join("") + end
  const holds = (from: number, to: number, end = "") => width(said(from, to, end)) <= max + SLACK
  const hyphen = (at: number) => (UNHYPHENATED.test(cps[at - 1] ?? "") ? "" : "-")
  let from = 0
  let i = 0
  while (cps.length - from >= 6) {
    const start = from
    // As much of the rest as may fit: doubled until it does not.
    let room = 8
    while (start + room < cps.length && holds(start, start + room)) room *= 2
    if (start + room >= cps.length && holds(start, cps.length)) break
    const last = Math.min(start + room, cps.length - 3)
    let at: number | undefined
    for (let k = natural[i]; k !== undefined && k <= last; k = natural[++i]) {
      if (k - start < 3) continue
      if (!holds(start, k)) break
      at = k
    }
    const end = at ?? Option.getOrUndefined(lastFit(start + 3, last, (n) => holds(start, n, hyphen(n))))
    if (end === undefined) break
    lines.push(said(start, end, at === undefined ? hyphen(end) : ""))
    from = end
  }
  return Array.append(lines, said(from, cps.length))
}

/** Lines filled in turn at `max`; a segment wider than `max` is cut where `cut` says, else keeps a line to itself. */
const greedy = (segs: ReadonlyArray<Seg>, max: number, spaceW: number, width: (s: string) => number): Array<string> => {
  const lines: Array<string> = []
  let line = ""
  let lw = 0
  for (const seg of segs) {
    const gap = line === "" || !seg.space ? 0 : spaceW
    if (lw + gap + seg.w <= max + SLACK) {
      line += (gap > 0 ? " " : "") + seg.text
      lw += gap + seg.w
      continue
    }
    if (line !== "") lines.push(line)
    const parts = cut(seg.text, max, width)
    line = parts.pop() ?? ""
    lines.push(...parts)
    lw = width(line)
  }
  if (line !== "") lines.push(line)
  return lines
}

/** As few lines as greedy gives at `max`, then the narrowest width, in eight halvings, that keeps that count. */
const balanced = (
  segs: Array.NonEmptyReadonlyArray<Seg>,
  max: number,
  spaceW: number,
  width: (s: string) => number
): Array<string> => {
  let best = greedy(segs, max, spaceW, width)
  let lo = Math.min(max, Number.ReducerMax.combineAll(segs.map((s) => s.w)))
  let hi = max
  for (let i = 0; i < 8 && best.length > 1 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2
    const lines = greedy(segs, mid, spaceW, width)
    if (lines.length <= best.length) {
      hi = mid
      best = lines
    } else lo = mid
  }
  return best
}

/** Balanced lines at `maxWidth`: as few as greedy gives, then the narrowest width that keeps that count. */
export const wrap = (run: Text.Run, width: (text: string) => number): ReadonlyArray<string> => {
  const max = run.maxWidth ?? Infinity
  const spaceW = width(" ")
  const out: Array<string> = []
  for (const paragraph of run.text.split(/\r\n|\n|\r/)) {
    if (max === Infinity || width(paragraph) <= max + SLACK) {
      out.push(paragraph)
      continue
    }
    const breaks = HAS_HAN.test(paragraph) ? BREAK_BESIDE : BREAK_AFTER
    const segs = paragraph.split(" ").filter((word) => word !== "").flatMap((word, i) =>
      (run.whole === true ? [word] : word.split(breaks)).map((part, j): Seg => ({
        text: part,
        w: width(part),
        space: j === 0 && i > 0
      }))
    )
    out.push(...(Array.isReadonlyArrayNonEmpty(segs) ? balanced(segs, max, spaceW, width) : [""]))
  }
  return out
}

/* oxlint-enable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-array */

const ellipsize = (raw: string, maxW: number, width: (s: string) => number): string => {
  const clean = String.replace(raw, /-$/, "")
  if (width(`${clean}…`) <= maxW) return `${clean}…`
  const cps = Array.fromIterable(clean)
  const head = (n: number) => String.trimEnd(Array.join(Array.take(cps, n), ""))
  return `${head(Option.getOrElse(lastFit(0, cps.length, (n) => width(`${head(n)}…`) <= maxW), () => 0))}…`
}

/** The lines cut to `maxLines`, the last kept one ellipsized; none at all when `maxLines` is 0 or less. */
const cutTo = (
  run: Text.Run,
  lines: ReadonlyArray<string>,
  width: (s: string) => number
): { readonly lines: ReadonlyArray<string>; readonly truncated: boolean } => {
  const most = run.maxLines
  if (most === undefined) return { lines, truncated: false }
  if (most <= 0) return { lines: [], truncated: run.text.length > 0 }
  if (lines.length <= most) return { lines, truncated: false }
  const kept = Array.take(lines, most)
  const last = ellipsize(kept[kept.length - 1] ?? "", run.maxWidth ?? Infinity, width)
  return { lines: Array.append(Array.dropRight(kept, 1), last), truncated: true }
}

/** A `Measure` from a width function: wraps, cuts to `maxLines` with an ellipsis, and boxes the lines. */
const measureWith = (
  textWidth: (font: Text.Font, text: string) => number,
  table: (font: Text.Font) => Text.Table
): Text.Measure =>
(run) => {
  const font = run.font
  const width = (s: string) => textWidth(font, s)
  const { lines, truncated } = cutTo(run, wrap(run, width), width)
  const t = table(font)
  const lh = (font.lineHeight ?? 1.25) * font.size
  const widths = Array.map(lines, width)
  const content = ((t.ascent - t.descent) * font.size) / t.unitsPerEm
  return {
    width: Math.max(0, Number.ReducerMax.combineAll(widths)),
    height: lines.length * lh,
    ascent: (lh - content) / 2 + (t.ascent * font.size) / t.unitsPerEm,
    lines,
    widths,
    truncated
  }
}

/** A `Measure` over tables by family; unknown families measure with the default face's widths. */
export const fromTables = (tables: ReadonlyMap<string, Text.Table>): Text.Measure => {
  const table = (font: Text.Font) => tables.get(font.family) ?? builtin
  return measureWith((font, s) => widthOf(table(font), s, font.size, font.weight ?? 400), table)
}

export const measure: Text.Measure = /*#__PURE__*/ fromTables(/*#__PURE__*/ new Map())

// dprint-ignore
const GENERIC = /*#__PURE__*/ new Set(["sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "cursive", "fantasy"])
const cssFamily = (family: string): string => {
  const plain = String.toLowerCase(String.trim(family))
  return GENERIC.has(plain) ? plain : `"${String.replace(family, /["\\]/g, "\\$&")}"`
}

/** A `Measure` by a browser canvas, for fonts the page loaded without a file; the default face's widths without one. */
export const canvas = (): Text.Measure => {
  const context = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1).getContext("2d") : null
  if (context === null) return measure
  return measureWith((font, s) => {
    context.font = `${font.style ?? "normal"} ${font.weight ?? 400} ${font.size}px ${cssFamily(font.family)}`
    return context.measureText(s).width
  }, () => builtin)
}
