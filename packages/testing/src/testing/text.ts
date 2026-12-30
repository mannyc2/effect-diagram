/**
 * A deterministic `TextMetrics` for tests: every character the same advance, words wrapped at `maxWidth`, lines cut
 * at `maxLines` with an ellipsis. Following `effect/testing/TestClock` (`make` and `layer`).
 */
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"

/** Whether a UTF-16 unit is a surrogate pair's high half, or its low half: a test of its top six bits. */
const isHigh = (unit: number): boolean => (unit & 0xfc00) === 0xd800
const isLow = (unit: number): boolean => (unit & 0xfc00) === 0xdc00

/**
 * A string's code points, without allocating: its UTF-16 units less each valid surrogate pair (a lone surrogate is
 * one, as `Array.fromIterable` counts it).
 */
const countCodePoints = (s: string): number => {
  let n = s.length
  for (let i = 0; i < s.length - 1; i++) {
    // pattern-exception: PAT-04 — UTF-16 surrogate pair scan in TestTextMetrics innermost loop (bench: runs per label across soak; String.charCodeAt allocates an Option per code unit)
    // oxlint-disable-next-line effecttsgo/prefer-effect-string
    if (isHigh(s.charCodeAt(i)) && isLow(s.charCodeAt(i + 1))) {
      n--
      i++
    }
  }
  return n
}

/** The spaces a text starts with, which join no word to the one before. */
const LEADING = /^ +/

/** The least room a text needs: its widest word or piece, where it is to keep them whole. */
const leastOf = (text: string, { font, keep }: Text.Run, widthOf: (text: string) => number): number =>
  keep === undefined
    ? 0
    : Number.ReducerMax.combineAll(Array.map(Text.wrap({ text, font, maxWidth: 0, keep }, widthOf), widthOf))

const fixedMeasure = (advance: number): Text.Measure => (run) => {
  const { lineHeight = 1.2, size } = run.font
  const text = Predicate.isString(run.text) ? run.text : Array.join(Array.map(run.text, (s) => s.text), "")
  // Code points, not UTF-16 units: an emoji is one character wide.
  const widthOf = (count: number) => (count * advance * size) / 16
  const ascent = size * 0.9
  // One line, unwrapped: the words joined back as they were, but the leading spaces, which join nothing.
  if (run.maxWidth === undefined && !String.includes("\n")(text)) {
    const line = String.replace(text, LEADING, "")
    const width = widthOf(countCodePoints(line))
    return {
      width: Math.max(0, width),
      height: size * lineHeight,
      ascent,
      lines: [line],
      widths: [width],
      truncated: false
    }
  }
  const room = Math.max(run.maxWidth ?? Infinity, leastOf(text, run, (said) => widthOf(countCodePoints(said))))
  const lines: Array<string> = []
  const counts: Array<number> = []
  for (const p of String.split(text, "\n")) {
    // A line's code points, counted as it grows: a line is empty exactly when it counts none.
    let line = ""
    let n = 0
    for (const w of String.split(p, " ")) {
      const wn = countCodePoints(w)
      const next = n > 0 ? n + 1 + wn : wn
      if (n > 0 && widthOf(next) > room) {
        lines.push(line)
        counts.push(n)
        line = w
        n = wn
      } else {
        line = n > 0 ? `${line} ${w}` : w
        n = next
      }
    }
    lines.push(line)
    counts.push(n)
  }
  const max = Math.max(1, run.maxLines ?? lines.length)
  const cut = lines.length > max
  const kept = cut ? [...Array.take(lines, max - 1), `${lines[max - 1] ?? ""}…`] : lines
  const keptCounts = cut ? [...Array.take(counts, max - 1), (counts[max - 1] ?? 0) + 1] : counts
  const widths = Array.map(keptCounts, widthOf)
  const height = kept.length * size * lineHeight
  return { width: Math.max(0, ...widths), height, ascent, lines: kept, widths, truncated: cut }
}

/** A service whose `prepare` gives one `Measure`, made once: a draw prepares it, and allocates nothing for it. */
const fixed = (advance: number) => {
  const prepared = Effect.succeed(fixedMeasure(advance))
  return Text.TextMetrics.of({ prepare: () => prepared })
}

/**
 * Deterministic fixed-advance `TextMetrics` test service (8 px at 16 px by default),
 * following `effect/testing/TestClock` (`make` + `layer`).
 */
export const TestTextMetrics = {
  make: (advance = 8): Text.TextMetrics["Service"] => fixed(advance),
  layer: (advance = 8): Layer.Layer<Text.TextMetrics> => Layer.succeed(Text.TextMetrics, fixed(advance))
} as const

/** Alias for `TestTextMetrics.layer`. */
export const fixedText = (advance = 8): Layer.Layer<Text.TextMetrics> => Layer.succeed(Text.TextMetrics, fixed(advance))
