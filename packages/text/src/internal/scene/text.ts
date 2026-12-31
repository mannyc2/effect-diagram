/**
 * Plain text measuring: advance widths from font tables, the family each character is in, lines balanced or filled, an
 * ellipsis. No Effect runtime, so a drawing can measure in its inner loop and a page that only draws loads nothing else.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as G from "./geist.ts"
import type * as Text from "./textTypes.ts"

// pattern-exception: PAT-04 — the measuring loop, per character of every label (bench: textWraps 3.1× on effect/String; Number.clamp and between 9 to 50× in per-element loops, PAT-04)
/* oxlint-disable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number */

const inRanges = (cp: number, rs: ReadonlyArray<number>): boolean => {
  for (let i = 0; i < rs.length; i += 2) if (cp >= (rs[i] ?? 0) && cp <= (rs[i + 1] ?? -1)) return true
  return false
}
// dprint-ignore: zero-width controls/marks/ZWJ and East Asian Wide/Fullwidth/emoji fallback pairs
const ZERO = [0, 8, 10, 31, 127, 127, 0xad, 0xad, 0x0300, 0x036f, 0x0591, 0x05bd, 0x05bf, 0x05bf, 0x05c1, 0x05c2, 0x05c4, 0x05c5, 0x05c7, 0x05c7, 0x064b, 0x065f, 0x0670, 0x0670, 0x200b, 0x200f, 0x202a, 0x202e, 0x2060, 0x206f, 0x3099, 0x309a, 0xfe00, 0xfe0f, 0xfeff, 0xfeff, 0xe0000, 0xe0fff]
// dprint-ignore
const WIDE = [0x1100, 0x115f, 0x2329, 0x232a, 0x2e80, 0x303e, 0x3040, 0xa4cf, 0xa960, 0xa97c, 0xac00, 0xd7a3, 0xf900, 0xfaff, 0xfe10, 0xfe19, 0xfe30, 0xfe6f, 0xff01, 0xff60, 0xffe0, 0xffe6, 0x1f300, 0x1faff, 0x20000, 0x3fffd]

/** The bundled face's table at one weight. Unknown: marks 0, 1 em for wide/emoji, Arabic ~0.4 em, else "n". */
const bundled = (widths: ReadonlyArray<number>): Text.Table => {
  const known = new Map<number, number>()
  let i = 0
  for (const c of G.chars) known.set(c.codePointAt(0) ?? 0, widths[i++] ?? 0)
  const n = known.get(110) ?? 0
  known.set(9, 4 * (known.get(32) ?? n))
  const advance = (cp: number): number =>
    known.get(cp) ??
      (inRanges(cp, ZERO) ? 0 : inRanges(cp, WIDE) ? G.unitsPerEm : cp >= 1536 && cp <= 1791 ? n * 0.68 : n)
  const { ascent, descent, unitsPerEm } = G
  return { unitsPerEm, ascent, descent, advance, has: (cp) => known.has(cp) }
}

/** The advances of the first 128 characters: a control is nothing, and a tab four spaces. */
const asciiOf = (advance: (cp: number) => number): ArrayLike<number> =>
  Float64Array.from({ length: 128 }, (_, cp) => (cp === 9 ? 4 * advance(32) : inRanges(cp, ZERO) ? 0 : advance(cp)))

/**
 * A table with what is read before its `advance`, out of a spread's sight: a table made of it with advances of its own
 * (`{ ...table, advance }`) is measured by those.
 */
const quickly = (table: Text.Table, { ascii, cut }: Pick<Text.Table, "ascii" | "cut">): Text.Table =>
  Object.defineProperties({ ...table }, { ascii: { value: ascii }, cut: { value: cut } })

/**
 * A family's faces as one table: `find` gives the one for a weight and a slant, asked once for each, and the regular
 * one is what the family is where none is asked.
 */
export const familyOf = (find: NonNullable<Text.Table["cut"]>): Text.Table => {
  const faces = { normal: new Map<number, Text.Table>(), italic: new Map<number, Text.Table>() }
  const cut: typeof find = (weight, style) => {
    const known = faces[style].get(weight)
    if (known !== undefined) return known
    const table = find(weight, style)
    const face = quickly(table, { ascii: asciiOf(table.advance) })
    faces[style].set(weight, face)
    return face
  }
  return quickly({ ...cut(400, "normal"), advance: (cp, weight = 400) => cut(weight, "normal").advance(cp) }, { cut })
}

/** A face of three cuts, for weights to 450, to 550 and over. */
const cuts = (regular: Text.Table, medium: Text.Table, semibold: Text.Table): Text.Table =>
  familyOf((weight) => (weight <= 450 ? regular : weight <= 550 ? medium : semibold))

/** The bundled default face (the Geist subset), at 400, 500 and 600. */
export const builtin: Text.Table = /*#__PURE__*/ cuts(
  /*#__PURE__*/ bundled(G.w400),
  /*#__PURE__*/ bundled(G.w500),
  /*#__PURE__*/ bundled(G.w600)
)

/**
 * A monospaced face no table is given for: the reader's own (Menlo, Roboto Mono, DejaVu Sans Mono and Courier are 0.6 em
 * a letter, Consolas and SF Mono a little to either side), an em for a wide sign, which another face draws.
 */
const monospaced: Text.Table = {
  unitsPerEm: G.unitsPerEm,
  ascent: G.ascent,
  descent: G.descent,
  advance: (cp) => inRanges(cp, ZERO) ? 0 : inRanges(cp, WIDE) ? G.unitsPerEm : G.unitsPerEm * 0.6,
  has: (cp) => builtin.has?.(cp) ?? true
}

/**
 * The table of a family that comes with none: a monospaced face's where its name says so, as the SVG writer tells which
 * of the system's stacks backs it (`isMonospaced` in render's `escape.ts`), and the default face's.
 */
export const standIn = (family: string): Text.Table =>
  /mono(?!t)|(?<!uni)code|courier|menlo|consolas|inconsolata|monaco/i.test(family) ? monospaced : builtin

/** A mark over or under a letter, as Thai and Hindi write vowels; those before Devanagari are in `ZERO`. */
const MARK = /\p{Mn}/u
const TONED = /\p{Emoji_Modifier_Base}\ufe0f?$/u

/** Whether the sign at an offset is drawn as one with the emoji before it: what a joiner adds to that, or its skin's tone. */
const joined = (text: string, at: number, cp: number): boolean =>
  text.charCodeAt(at - 1) === 0x200d ||
  (cp >= 0x1f3fb && cp <= 0x1f3ff && TONED.test(text.slice(Math.max(0, at - 3), at)))

/** A string's width in px in a font, from its family's table. */
const widthOf = (family: Text.Table, text: string, { size, style = "normal", weight = 400 }: Text.Font): number => {
  const table = family.cut?.(weight, style) ?? family
  const { ascii = [], kern } = table
  let units = 0
  let left = -1
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i)
    const quick = ascii[cp]
    if (quick === undefined) {
      const at = i
      if (cp >= 0xd800) cp = text.codePointAt(i) ?? cp
      if (cp > 0xffff) i++
      const nothing = inRanges(cp, ZERO) ||
        (cp >= 0x2190 ? joined(text, at, cp) : cp >= 0x900 && MARK.test(text.charAt(at)))
      units += cp === 9 ? 4 * table.advance(32, weight) : nothing ? 0 : table.advance(cp, weight)
    } else units += quick
    if (kern !== undefined) {
      if (left > 31 && cp > 31) units += kern(left, cp)
      left = cp
    }
  }
  return (units * size) / table.unitsPerEm
}

// ── A text as stretches of one font ──────────────────────────────────────────

/** A character, with what shapes it: marks, a joiner, a selector, a skin's tone. */
const CLUSTER = /.[\p{M}\p{Default_Ignorable_Code_Point}\u{1f3fb}-\u{1f3ff}]*/gsu
const GOES_ON = /^[\p{M}\p{Default_Ignorable_Code_Point}\u{1f3fb}-\u{1f3ff}]/u
/** A text that ends in the first of the two letters a flag is made of. */
const HALF_A_FLAG = /(?<!\p{RI})(?:\p{RI}{2})*\p{RI}$/u
const EMOJI = /^(?:\p{Emoji_Presentation}|\p{Emoji}\u{fe0f})/u

/** Whether a family has a glyph for all of a text with no emoji in it, the first of which past Latin-1 is U+203C. */
const hasAll = (has: (cp: number) => boolean, text: string): boolean => {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c >= 0x203c || !has(c)) return false
  }
  return true
}

/** A text cut where its family changes: at each character that the font's own has no glyph for and a fallback has. */
const byFamily = (
  text: string,
  { fallback = [], family }: Text.Font,
  tableOf: (family: string) => Text.Table
): ReadonlyArray<readonly [text: string, family: string]> => {
  const { has } = tableOf(family)
  if (fallback.length === 0 || has === undefined || hasAll(has, text)) return [[text, family]]
  const families = [family, ...fallback]
  const having = (cp: number) => Array.filter(families, (f) => tableOf(f).has?.(cp) ?? true)
  const out: Array<[text: string, family: string]> = []
  for (const [said] of text.matchAll(CLUSTER)) {
    const able = having(said.codePointAt(0) ?? 0)
    const [face = family] = EMOJI.test(said) ? [...Array.intersection(having(0x1f600), able), ...able] : able
    const last = out.at(-1)
    if (last?.[1] === face) last[0] += said
    else out.push([said, face])
  }
  return out
}

/** A stretch of a text that is all set one way, in the font `set`, from one offset up to another. */
interface Stretch extends Omit<Text.Piece, "width"> {
  readonly from: number
  readonly to: number
  readonly set: Text.Font
  readonly pad: readonly [before: number, after: number]
  /** What is written after it, a hyphen or an ellipsis, in the font of its span and what stands in for that. */
  readonly ended: (tail: string) => ReadonlyArray<Stretch>
}

/** A text and its stretches; `along` goes over a part of it as it is read, and gives how wide that is. */
interface Copy {
  readonly text: string
  /** Whether it can only be set one way: `along` then tells no pieces. */
  readonly plain: boolean
  readonly along: (from: number, to: number, tail?: string, each?: (piece: Text.Piece) => void) => number
}

type TextWidth = (font: Text.Font, text: string) => number

const breaks = (text: string): string => (text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text)

const stretchesOf = ({ font: own, text: said }: Text.Run, tableOf: (family: string) => Text.Table): Array<Stretch> => {
  const out: Array<Stretch> = []
  let from = 0
  for (const [span, { fill, font, pad = 0, text }] of (typeof said === "string" ? [{ text: said }] : said).entries()) {
    const set = { ...own, ...font }
    const parts = byFamily(breaks(text), set, tableOf)
    const ended = (tail: string) =>
      Array.map(stretchesOf({ font: own, text: [{ fill, font, text: tail }] }, tableOf), (end) => ({ ...end, span }))
    for (const [i, [part, family]] of parts.entries()) {
      const to = from + part.length
      const face = family === set.family ? font : { ...font, family }
      const beside = [i === 0 ? pad : 0, i === parts.length - 1 ? pad : 0] as const
      out.push({ text: part, from, to, set: { ...set, family }, font: face, fill, pad: beside, span, ended })
      from = to
    }
  }
  return out
}

/** A stretch from one offset of the text up to another, with the room at those of its ends that are among them. */
const partOf = (s: Stretch, from: number, to: number): Stretch => ({
  ...s,
  text: s.text.slice(from - s.from, to - s.from),
  pad: [from === s.from ? s.pad[0] : 0, to === s.to ? s.pad[1] : 0]
})

/** A stretch and what is written after it: one where one family draws both. */
const endedBy = (s: Stretch, tail: string): ReadonlyArray<Stretch> => {
  const ends = s.ended(tail)
  const [end] = ends
  const all = end?.set.family === s.set.family
    ? [{ ...s, text: s.text + end.text }, ...Array.drop(ends, 1)]
    : Array.filter([s, ...ends], ({ text }) => text !== "")
  return Array.map(all, (part, k): Stretch => ({
    ...part,
    pad: [k === 0 ? s.pad[0] : 0, k === all.length - 1 ? s.pad[1] : 0]
  }))
}

/** Goes along stretches from one offset up to another, `tail` written after them as the span of the last one is set. */
const alongOf =
  (stretches: ReadonlyArray<Stretch>, textWidth: TextWidth): Copy["along"] => (from, to, tail = "", each) => {
    let x = 0
    // Those that end before it are passed by halving: no word of a long text is looked for from the text's start.
    const passed = lastFit(1, stretches.length, (n) => (stretches[n - 1]?.to ?? from) < from) ?? 0
    for (let i = passed; i < stretches.length; i++) {
      const s = stretches[i]
      if (s === undefined || s.from > to) break
      const a = Math.max(from, s.from)
      const b = Math.min(to, s.to)
      // Also where nothing of the line is left.
      const last = tail !== "" && b === to && (a < b || (from === to && x === 0))
      if (a === b && !last) continue
      const words = partOf(s, a, b)
      for (const { fill, font, pad, set, span, text } of last ? endedBy(words, tail) : [words]) {
        const width = textWidth(set, text)
        each?.({ text, width, ...(font && { font }), ...(fill !== undefined && { fill }), pad, span })
        x += pad[0] + width + pad[1]
      }
    }
    return x
  }

const copyOf = (run: Text.Run, textWidth: TextWidth, tableOf: (family: string) => Text.Table): Copy => {
  const { font, text: said } = run
  if (typeof said === "string" && font.fallback === undefined) {
    const text = breaks(said)
    // Most are one line, asked for to see whether it fits and again as it is boxed.
    let all: number | undefined
    return {
      text,
      plain: true,
      along: (from, to, tail = "") =>
        from === 0 && to === text.length && tail === ""
          ? (all ??= textWidth(font, text))
          : textWidth(font, text.slice(from, to) + tail)
    }
  }
  const stretches = stretchesOf(run, tableOf)
  return {
    text: Array.join(Array.map(stretches, (s) => s.text), ""),
    plain: false,
    along: alongOf(stretches, textWidth)
  }
}

// ── Where lines end ──────────────────────────────────────────────────────────

const classOf = (ranges: ReadonlyArray<number>): string =>
  Array.join(
    Array.map(Array.chunksOf(ranges, 2), ([from, to = 0]) => `\\u{${from.toString(16)}}-\\u{${to.toString(16)}}`),
    ""
  )
/**
 * The characters a browser may end a line beside, as a regular expression's class: the wide ones without the emoji, and
 * the half-width forms of Japanese and Korean.
 */
const CJK = /*#__PURE__*/ (() => classOf([...Array.filter(WIDE, (cp) => cp >> 12 !== 0x1f), 0xff61, 0xffdc]))()
/**
 * Those a label's line may: the characters of Chinese and Japanese, their marks among them, by script, and the marks by
 * range, never by script extension, which a newer Unicode widens (`·` is Han's too since 16), so that lines break alike
 * in every engine. Korean's lines end at its spaces, as Latin's do.
 */
const HAN = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\u3001-\\u303f\\u3099-\\u30ff\\u3190-\\u33ff\\uff01-\\uff9f"
/** What a cut word takes no hyphen after. */
const UNHYPHENATED = /*#__PURE__*/ (() => new RegExp(`[${HAN}\\p{sc=Hangul}]$`, "u"))()

/**
 * What no line ends after, and what none starts with: an ideographic space and a mark on the character before it
 * (`か` + U+3099) among them.
 */
const OPENS = "(\\[{<\"'«‘“〈《「『【（｢"
const CLOSES = "!\"'),./:;?\\]}«»–‘’“”…、。々〉》」』】・！），．：；？｡｣､･\\u3000\\p{M}\\u200d\\u2060\\uff9e\\uff9f"

const ends = (wide: string, ...ways: ReadonlyArray<string>): RegExp =>
  new RegExp(
    Array.join([
      "(?<=[ \n])(?=[^ \n])",
      `(?<=(?![${OPENS}])[${wide}])(?=[^ ${CLOSES}-])`,
      `(?<=[^ ${OPENS}])(?=(?![${CLOSES}])[${wide}])`,
      ...ways
    ], "|"),
    "u"
  )

/** Where a label's line may end: after a dash, a slash, an underscore, `:`, `,`, `;`, `|` or an ideographic space; never at a full stop. */
const LABEL = /*#__PURE__*/ ends(HAN, "(?<=[-/–—_:,;|\\u3000])(?=\\S)")
/** Its pieces, the least it has room for: between those ends and full stops, where a long name is cut (`INSIDE`). */
const PIECES = /*#__PURE__*/ ends(HAN, "(?<=[-/–—_.:,;|\\u3000])(?=\\S)")
/** Where a browser's may: after a hyphen that is no sign, a dash, an ellipsis or `?`, and before a dash or a bracket after a mark. */
const PARAGRAPH = /*#__PURE__*/ ends(
  CJK,
  `(?<=-)(?=[^ ${CLOSES}\\p{N}])|(?<=[\\p{L}\\p{N}]-)(?=\\p{N})`,
  `(?<=[?–—…])(?=[^ ${CLOSES}—-])|(?<=[^ ${OPENS}—])(?=—)`,
  "(?<=[!\"#%&)*+,.:;=>\\\\\\]|}~-])(?=[(<\\[{])"
)
/** Where a word starts: after a space, and never after a no-break one. */
const SPACE = /(?<=[^\S\u00a0\u202f\ufeff])(?=[\S\u00a0\u202f\ufeff])/u
/**
 * Where a word too wide for its line breaks first: before a full stop or an opening bracket (`network` `.ts`,
 * `RejectPromise` `(reason)`), or before a capital after a small letter (`Ordered` `Collection`).
 */
const INSIDE = /(?=[.(]\S)|(?<=\p{Ll})(?=\p{Lu})/gu
const SLACK = 0.01

// pattern-exception: PAT-04 — the wrapping loop, per word of every label (bench: textWraps 1.31× on effect/Array)
/* oxlint-disable effecttsgo/prefer-effect-array */

/** A line: its text from one offset up to another, and what is written after it: a cut word's hyphen, an ellipsis. */
interface Line {
  readonly from: number
  readonly to: number
  readonly tail: string
}

/** A word: its letters from one offset up to another, `w` px wide, and the spaces after it, `gap` px. */
interface Word {
  readonly from: number
  readonly to: number
  readonly w: number
  readonly gap: number
}

const wordsOf = (c: Copy, from: number, to: number, end: RegExp): Array<Word> => {
  let at = from
  return c.text.slice(from, to).split(end).map((said) => {
    const start = at
    const last = start + said.replace(/[ \n\t]+$/, "").length
    at += said.length
    return { from: start, to: last, w: c.along(start, last), gap: last === at ? 0 : c.along(last, at) }
  })
}

const widest = (words: ReadonlyArray<Word>): number => words.reduce((most, { w }) => Math.max(most, w), 0)

/**
 * The largest integer in `[lo, hi]` that `ok` holds for, as it holds up to some point and not after: in steps that
 * double, so that nothing far past it is tried, then by halving.
 */
const lastFit = (lo: number, hi: number, ok: (n: number) => boolean): number | undefined => {
  let best: number | undefined
  for (let step = 32; lo <= hi; step *= 2) {
    const at = Math.min(lo + step, (lo + hi) >>> 1)
    if (ok(at)) {
      best = at
      lo = at + 1
    } else {
      hi = at - 1
      step = Infinity
    }
  }
  return best
}

/** Whether an offset is inside a character: a letter and its marks, an emoji of several code points, a flag's two letters. */
const inside = (text: string, at: number): boolean => {
  const next = text.slice(at, at + 2)
  return /^[\udc00-\udfff]/.test(next) || GOES_ON.test(next) || text.charAt(at - 1) === "\u200d" ||
    (/^\p{RI}/u.test(next) && HALF_A_FLAG.test(text.slice(0, at)))
}

/** The offset a character after one (1), or before it (-1). */
const step = (text: string, at: number, way: 1 | -1): number => {
  let to = at + way
  while (to > 0 && to < text.length && inside(text, to)) to += way
  return to
}

/** An offset that parts no character: itself, or the last before it. */
const whole = (text: string, at: number): number =>
  at > 0 && at < text.length && inside(text, at) ? step(text, at, -1) : at

/** A word's first line at `max`, none when it is not to be cut. */
type Cut = (c: Copy, from: number, to: number, max: number) => Line | undefined

/** The offset three characters after one, or before it. */
const three = (text: string, at: number, way: 1 | -1): number => step(text, step(text, step(text, at, way), way), way)

/**
 * A label's: cut at the last natural boundary that fits, else after as many characters as fit, with a hyphen where the
 * script takes one, three at least left on either side. It looks no further along the word than fits.
 */
const hyphenated: Cut = (c, from, to, max) => {
  const least = three(c.text, from, 1)
  const most = three(c.text, to, -1)
  const fit = (tail: string) => lastFit(least, most, (n) => c.along(from, whole(c.text, n), tail) <= max + SLACK)
  const room = fit("")
  if (room === undefined) return undefined
  // A boundary is told by up to three units after it.
  const natural = [...c.text.slice(from, room + 3).matchAll(INSIDE)].findLast((m) =>
    from + m.index >= least && from + m.index <= room
  )
  if (natural !== undefined) return { from, to: from + natural.index, tail: "" }
  const hyphen = UNHYPHENATED.test(c.text.slice(from, whole(c.text, room))) ? "" : "-"
  const at = hyphen === "" ? room : fit(hyphen)
  return at === undefined ? undefined : { from, to: whole(c.text, at), tail: hyphen }
}

/** A paragraph's: after as many characters as fit, one at least. */
const anywhere: Cut = (c, from, to, max) => {
  const at = lastFit(from + 1, to - 1, (n) => c.along(from, whole(c.text, n)) <= max + SLACK)
  const end = Math.max(whole(c.text, at ?? from), step(c.text, from, 1))
  return end < to ? { from, to: end, tail: "" } : undefined
}

/** Lines filled in turn at `max`, little more than `most` of them; a word too wide is cut, else has a line to itself. */
const filled = (c: Copy, words: ReadonlyArray<Word>, max: number, cut: Cut, most: number): Array<Line> => {
  const lines: Array<Line> = []
  let from = -1
  let to = 0
  let x = 0
  for (const word of words) {
    if (lines.length > most) return lines
    let start = word.from
    let w = word.w
    if (from >= 0 && x + w > max + SLACK) {
      // The spaces a text starts with are no line of their own.
      if (to > from) lines.push({ from, to, tail: "" })
      from = -1
      x = 0
    }
    while (x + w > max + SLACK && lines.length <= most) {
      const line = cut(c, start, word.to, max)
      if (line === undefined || line.to <= start) break
      lines.push(line)
      start = line.to
      // Of a long rest only so much is measured as shows that it is too wide still.
      w = c.along(start, Math.min(start + 256, word.to))
      if (w <= max + SLACK) w = c.along(start, word.to)
    }
    if (from < 0) from = start
    to = word.to
    x += w + word.gap
  }
  if (from >= 0) lines.push({ from, to, tail: "" })
  return lines
}

/** As few lines as filling gives at `max`, then the narrowest width, in eight halvings, that keeps that count. */
const balanced = (c: Copy, words: ReadonlyArray<Word>, max: number, most: number): Array<Line> => {
  let best = filled(c, words, max, hyphenated, most)
  // What is cut off fills its lines, as far as they go.
  if (best.length > most) return best
  let lo = Math.min(max, widest(words))
  let hi = max
  for (let i = 0; i < 8 && best.length > 1 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2
    const lines = filled(c, words, mid, hyphenated, best.length)
    if (lines.length <= best.length) {
      hi = mid
      best = lines
    } else lo = mid
  }
  return best
}

/** A line cut where it and its ellipsis fit in `max`: a label's right after a letter, a browser's where it is. */
const ellipsized = (c: Copy, run: Text.Run, from: number, to: number, max: number): Line => {
  const { ellipsis: tail = "…", wrap } = run
  const close = wrap === "fill" || wrap === "none"
    ? (at: number) => whole(c.text, at)
    : (at: number) => from + c.text.slice(from, whole(c.text, at)).trimEnd().length
  const at = lastFit(from, to, (n) => c.along(from, close(n), tail) <= max)
  return { from, to: close(at ?? from), tail: at === undefined && wrap === "none" ? "" : tail }
}

/** The lines of a paragraph too wide for its room, little more than `most` of them. */
const broken = (c: Copy, run: Text.Run, from: number, to: number, max: number, most: number): ReadonlyArray<Line> => {
  if (run.wrap === "none") return [ellipsized(c, run, from, to, max)]
  if (run.wrap === "fill") return filled(c, wordsOf(c, from, to, PARAGRAPH), max, anywhere, most)
  const lines = balanced(c, wordsOf(c, from, to, LABEL).filter((word) => word.w > 0), max, most)
  return lines.length > 0 ? lines : [{ from, to: from, tail: "" }]
}

/** A run's room: as wide as it says, or where it keeps its words or pieces whole, as the widest of them. */
const roomOf = (c: Copy, { keep, maxWidth = Infinity, wrap }: Text.Run): number => {
  if (keep === undefined || c.along(0, c.text.length) <= maxWidth) return maxWidth
  const end = keep === "words" ? SPACE : wrap === "fill" ? PARAGRAPH : PIECES
  return Math.max(maxWidth, widest(wordsOf(c, 0, c.text.length, end)))
}

/** A text's lines, those past `maxLines` left out with an ellipsis where they were. */
const linesOf = (c: Copy, run: Text.Run): readonly [lines: ReadonlyArray<Line>, truncated: boolean] => {
  const { ellipsis, maxLines: most = Infinity, wrap } = run
  const max = roomOf(c, run)
  const out: Array<Line> = []
  let from = 0
  let to = 0
  for (const paragraph of c.text.includes("\n") ? c.text.split("\n") : [c.text]) {
    if (out.length >= most) break
    to = from + paragraph.length
    const fits = max === Infinity || c.along(from, to) <= max + SLACK
    if (fits) out.push({ from, to, tail: "" })
    else out.push(...broken(c, run, from, to, max, most - out.length))
    from = to + 1
  }
  if (out.length <= most && to === c.text.length) {
    return [out, wrap === "none" && out.some((line) => !["", "\n"].includes(c.text.charAt(line.to)))]
  }
  const kept = out.slice(0, Math.max(0, most))
  const last = kept.pop()
  if (last === undefined) return [kept, c.text !== ""]
  const rest = c.text.indexOf("\n", last.from)
  return [[...kept, ellipsis === "" ? last : ellipsized(c, run, last.from, rest < 0 ? c.text.length : rest, max)], true]
}

const said = (c: Copy, { from, tail, to }: Line): string => c.text.slice(from, to) + tail

/* oxlint-enable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number, effecttsgo/prefer-effect-array */

/** A run's lines by any width function: how `measure` breaks them. */
export const wrap = (run: Text.Run, width: (text: string) => number): ReadonlyArray<string> => {
  const c = copyOf(run, (_, text) => width(text), () => ({ ...builtin, has: undefined }))
  return Array.map(linesOf(c, run)[0], (line) => said(c, line))
}

/** How tall a line of a font is. */
const leading = ({ lineHeight = 1.25, size }: Text.Font): number => lineHeight * size

/** How far something reaches over a line's baseline, and under it. */
type Reach = readonly [over: number, under: number]
const LEVEL: Reach = [0, 0]

/**
 * A line of a font about its baseline: the middle of its letters is the middle of the line. That is 0.35 of their size
 * up in most faces, and what the writers go by too, who know a mark's fonts and no face (`Scene.overLeading`).
 */
const reachOf = (font: Text.Font): Reach => {
  const half = leading(font) / 2
  const middle = 0.35 * font.size
  return [half + middle, half - middle]
}

/** What a text of more than one font adds to its box: its pieces, and how much farther its lines reach for them. */
interface Pieced {
  /** Over the first line. */
  readonly over: number
  readonly height: number
  readonly own: Pick<Text.Box, "pieces">
}
const PLAIN: Pieced = { over: 0, height: 0, own: {} }

const pieced = (run: Text.Run, pieces: ReadonlyArray<ReadonlyArray<Text.Piece>>): Pieced => {
  const [above, below] = reachOf(run.font)
  /** How much farther than the label's own words each line reaches, for what is set larger in it. */
  const more = Array.map(pieces, (own) =>
    Array.reduce(own, LEVEL, ([over, under], { font }): Reach => {
      const [a, b] = reachOf({ ...run.font, ...font })
      return [Math.max(over, a - above), Math.max(under, b - below)]
    }))
  const oneWay = Predicate.isString(run.text) &&
    Array.every(pieces, (own) => Array.every(own, ({ font }) => font === undefined))
  return { over: more[0]?.[0] ?? 0, height: Number.sumAll(Array.flatten(more)), own: oneWay ? {} : { pieces } }
}

/** A `Measure` from a width function: wraps, cuts to `maxLines` with an ellipsis, and boxes the lines. */
const measureWith = (textWidth: TextWidth, tableOf: (family: string) => Text.Table): Text.Measure => (run) => {
  const c = copyOf(run, textWidth, tableOf)
  const [lines, truncated] = linesOf(c, run)
  const { family, size } = run.font
  const t = tableOf(family)
  const lh = leading(run.font)
  const pieces: Array<ReadonlyArray<Text.Piece>> = []
  const widths = Array.map(lines, ({ from, tail, to }) => {
    if (c.plain) return c.along(from, to, tail)
    const own: Array<Text.Piece> = []
    pieces.push(own)
    return c.along(from, to, tail, (piece) => void own.push(piece))
  })
  const { height, over, own } = c.plain ? PLAIN : pieced(run, pieces)
  const content = ((t.ascent - t.descent) * size) / t.unitsPerEm
  return {
    width: Math.max(0, Number.ReducerMax.combineAll(widths)),
    height: lines.length * lh + height,
    ascent: (lh - content) / 2 + (t.ascent * size) / t.unitsPerEm + over,
    lines: Array.map(lines, (line) => said(c, line)),
    widths,
    ...own,
    truncated
  }
}

/**
 * A `Measure` over tables by family; an unknown family measures with the default face's widths, or, monospaced by its
 * name, with a monospaced face's.
 */
export const fromTables = (tables: ReadonlyMap<string, Text.Table>): Text.Measure => {
  // The last family that came with no table, told by its name once: a drawing's labels are of one or two.
  let last = { family: "", table: builtin }
  const tableOf = (family: string) => {
    const table = tables.get(family)
    if (table !== undefined) return table
    if (last.family !== family) last = { family, table: standIn(family) }
    return last.table
  }
  return measureWith((font, text) => widthOf(tableOf(font.family), text, font), tableOf)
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
  return measureWith(({ fallback = [], family, size, style = "normal", weight = 400 }, s) => {
    // The browser finds the faces for what this one lacks: first among those that stand in for it.
    const families = Array.join(Array.map([family, ...fallback], cssFamily), ", ")
    context.font = `${style} ${weight} ${size}px ${families}`
    return context.measureText(s).width
  }, () => ({ ...builtin, has: undefined }))
}
