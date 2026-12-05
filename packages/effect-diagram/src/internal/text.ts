/**
 * Plain text measuring: advance widths from font tables, balanced wrapping, ellipsis. No Effect, so a drawing can
 * measure in its inner loop and a page that only draws loads nothing else.
 */
import type * as Text from "../Text.ts"
import * as G from "./geist.ts"

const codes = /*#__PURE__*/ Array.from(G.chars, (c) => c.codePointAt(0) ?? 0)
const weights = [G.w400, G.w500, G.w600] as const
const tables = /*#__PURE__*/ weights.map((w) => new Map(codes.map((cp, i) => [cp, w[i] ?? 0])))
const slot = (weight: number) => (weight <= 450 ? 0 : weight <= 550 ? 1 : 2)
/** ASCII advances per weight, read by index: labels are mostly ASCII, and a Map lookup per character dominates. */
const ascii = /*#__PURE__*/ tables.map((t) =>
  Float64Array.from({ length: 128 }, (_, cp) => t.get(cp) ?? t.get(110) ?? 0)
)

/** The bundled default face (the Geist subset), at 400, 500 and 600. Unknown: 1 em from U+1100, Arabic ~0.4 em (marks 0), else "n". */
export const builtin: Text.Table = {
  unitsPerEm: G.unitsPerEm,
  ascent: G.ascent,
  descent: G.descent,
  advance: (cp, weight = 400) => {
    const table = tables[slot(weight)]
    const hit = table?.get(cp)
    if (hit !== undefined) return hit
    if (cp >= 0x1100) return G.unitsPerEm
    const n = table?.get(110) ?? 0
    if (cp >= 0x0600 && cp <= 0x06ff) return (cp >= 0x064b && cp <= 0x065f) || cp === 0x0670 ? 0 : n * 0.68
    return n
  },
  kern: () => 0
}

/** A string's width in px at a size and weight, from a table. */
export const widthOf = (table: Text.Table, text: string, size: number, weight: number): number => {
  let units = 0
  const fast = table === builtin ? ascii[slot(weight)] : undefined
  if (fast !== undefined) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      const cp = c < 128 ? c : text.codePointAt(i) ?? c
      units += cp < 128 ? fast[cp] ?? 0 : builtin.advance(cp, weight)
      if (cp > 0xffff) i++
    }
    return (units * size) / table.unitsPerEm
  }
  let left = -1
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    units += table.advance(cp, weight) + (left < 0 ? 0 : table.kern(left, cp))
    left = cp
  }
  return (units * size) / table.unitsPerEm
}

interface Seg {
  readonly text: string
  readonly w: number
  /** A space comes before this segment on its line. */
  readonly space: boolean
}

/** Where a word may break: after a dash, a slash, an underscore, `:`, `,`, `;` or `|`; never at a full stop (`Britain.Some`). */
const BREAK_AFTER = /(?<=[-/–—_:,;|])(?=\S)/
/**
 * Where a word too wide for its line breaks first: before a full stop or an opening bracket (`network` `.ts`,
 * `RejectPromise` `(reason)`), or before a capital after a small letter (`Ordered` `Collection`).
 */
const INSIDE = /(?=[.(]\S)|(?<=\p{Ll})(?=\p{Lu})/gu
const SLACK = 0.01

/**
 * A word's lines at `max`: cut at the last natural boundary that fits, else with a hyphen after as many characters
 * as fit, never leaving a line one or two of its characters; whole where no cut keeps three a side.
 */
const cut = (s: string, max: number, width: (s: string) => number): Array<string> => {
  if (width(s) <= max + SLACK) return [s]
  const fits = (n: number, end = "") => n >= 3 && s.length - n >= 3 && width(s.slice(0, n) + end) <= max + SLACK
  const natural = [...s.matchAll(INSIDE)].map((m) => m.index).findLast((n) => fits(n))
  const at = natural ?? Array.from({ length: s.length }, (_, i) => s.length - i).find((n) => fits(n, "-"))
  return at === undefined ? [s] : [s.slice(0, at) + (at === natural ? "" : "-"), ...cut(s.slice(at), max, width)]
}

/** Greedy lines at `max`; a segment wider than `max` is cut where `cut` says, else keeps its line to itself. */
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

/** Balanced lines at `maxWidth`: as few as greedy gives, then the narrowest width that keeps that count. */
export const wrap = (run: Text.Run, width: (text: string) => number): ReadonlyArray<string> => {
  const max = run.maxWidth ?? Infinity
  const out: Array<string> = []
  const spaceW = width(" ")
  for (const paragraph of run.text.split("\n")) {
    if (max === Infinity || width(paragraph) <= max + SLACK) {
      out.push(paragraph)
      continue
    }
    const words = paragraph.split(" ").filter((word) => word !== "")
    const segs = words.flatMap((word, i) =>
      word.split(BREAK_AFTER).map((part, j): Seg => ({ text: part, w: width(part), space: j === 0 && i > 0 }))
    )
    let best = greedy(segs, max, spaceW, width)
    let [lo, hi] = [Math.min(max, Math.max(...segs.map((s) => s.w))), max]
    for (let i = 0; i < 8 && best.length > 1 && hi - lo > 1; i++) {
      const mid = (lo + hi) / 2
      const lines = greedy(segs, mid, spaceW, width)
      if (lines.length <= best.length) [hi, best] = [mid, lines]
      else lo = mid
    }
    out.push(...best)
  }
  return out
}

/** A `Measure` from a width function: wraps, cuts to `maxLines` with an ellipsis, and boxes the lines. */
export const measureWith = (
  textWidth: (font: Text.Font, text: string) => number,
  table: (font: Text.Font) => Text.Table
): Text.Measure =>
(run) => {
  const font = run.font
  const width = (s: string) => textWidth(font, s)
  let lines = wrap(run, width)
  let truncated = false
  if (run.maxLines !== undefined && lines.length > run.maxLines) {
    truncated = true
    const kept = lines.slice(0, Math.max(1, run.maxLines))
    let last = (kept[kept.length - 1] ?? "").replace(/-$/, "")
    while (last.length > 0 && width(last + "…") > (run.maxWidth ?? Infinity)) last = last.slice(0, -1).trimEnd()
    kept[kept.length - 1] = last + "…"
    lines = kept
  }
  const t = table(font)
  const lineHeight = (font.lineHeight ?? 1.25) * font.size
  const widths = lines.map(width)
  const content = ((t.ascent - t.descent) * font.size) / t.unitsPerEm
  return {
    width: Math.max(0, ...widths),
    height: lines.length * lineHeight,
    ascent: (lineHeight - content) / 2 + (t.ascent * font.size) / t.unitsPerEm,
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

/** A `Measure` by a browser canvas, for fonts the page loaded without a file; the default face's widths without one. */
export const canvas = (): Text.Measure => {
  const context = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1).getContext("2d") : null
  if (context === null) return measure
  return measureWith((font, s) => {
    context.font = `${font.style ?? "normal"} ${font.weight ?? 400} ${font.size}px "${
      font.family.replace(/["\\]/g, "\\$&")
    }"`
    return context.measureText(s).width
  }, () => builtin)
}
