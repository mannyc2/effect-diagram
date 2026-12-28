/**
 * `TestTextMetrics` measures as it always has: the zero-allocation measure (code points counted in place, one line
 * unsplit when nothing wraps it) gives the box the measure it replaced gave, line for line and width for width, for
 * emoji and lone surrogates, newlines, wrapping at `maxWidth` and cutting at `maxLines` with an ellipsis. And its
 * `prepare` gives one measure, made once.
 */
import * as Testing from "@effect-diagram/testing/testing/text"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as String from "effect/String"

/** The measure as it was: code points by `Array.fromIterable`, every text split into lines and words. */
const reference = (advance: number): Text.Measure => (run) => {
  const { lineHeight = 1.2, size } = run.font
  const width = (line: string) => (Array.fromIterable(line).length * advance * size) / 16
  const lines: Array<string> = []
  const text = typeof run.text === "string" ? run.text : Array.join(Array.map(run.text, (span) => span.text), "")
  for (const p of String.split(text, "\n")) {
    let line = ""
    for (const w of String.split(p, " ")) {
      const next = line ? `${line} ${w}` : w
      if (line && run.maxWidth !== undefined && width(next) > run.maxWidth) {
        lines.push(line)
        line = w
      } else line = next
    }
    lines.push(line)
  }
  const max = Math.max(1, run.maxLines ?? lines.length)
  const kept = lines.length > max ? [...Array.take(lines, max - 1), `${lines[max - 1] ?? ""}…`] : lines
  const widths = Array.map(kept, width)
  const height = kept.length * size * lineHeight
  return { width: Math.max(0, ...widths), height, ascent: size * 0.9, lines: kept, widths, truncated: kept !== lines }
}

/** The measure `TestTextMetrics` prepares at an advance. */
const measureOf = (advance: number) => Testing.TestTextMetrics.make(advance).prepare([])

const TEXTS = [
  "",
  " ",
  "   ",
  "a",
  "hello world",
  "  leading spaces",
  "trailing spaces  ",
  "two  spaces between",
  "one\ntwo\nthree",
  "\n",
  "\n\nafter blank lines",
  "a long label that wraps across several lines at a narrow width",
  "emoji 😀 and family 👨‍👩‍👧 and flags 🇫🇷",
  "😀😀😀😀😀😀😀😀😀😀 😀😀 😀",
  "lone \uD800 high and \uDC00 low and \uDC00\uD800 reversed",
  "ends on a lone high \uD800",
  "\uD83D",
  "mixed\n😀 wraps\n  indented line\nand \uD800 more words here",
  "ellipsis… already"
]

const FONTS: ReadonlyArray<Text.Run["font"]> = [
  { family: "Inter", size: 16 },
  { family: "Inter", size: 13, lineHeight: 1.4 },
  { family: "Inter", size: 11.5, lineHeight: 1 }
]

const LIMITS: ReadonlyArray<Pick<Text.Run, "maxWidth" | "maxLines">> = [
  {},
  { maxLines: 1 },
  { maxLines: 2 },
  { maxWidth: 0 },
  { maxWidth: 40 },
  { maxWidth: 80, maxLines: 2 },
  { maxWidth: 120, maxLines: 1 },
  { maxWidth: 1e9 }
]

describe("TestTextMetrics", () => {
  it.effect("measures every text as the measure it replaced did", () =>
    Effect.gen(function*() {
      for (const advance of [8, 7.25]) {
        const fast = yield* measureOf(advance)
        const slow = reference(advance)
        for (const text of TEXTS) {
          for (const font of FONTS) {
            for (const limits of LIMITS) {
              const run: Text.Run = { text, font, ...limits }
              expect(fast(run), Formatter.format(run)).toStrictEqual(slow(run))
            }
          }
        }
      }
    }))

  it.effect("measures random texts as the measure it replaced did", () =>
    Effect.gen(function*() {
      // Characters that matter to the measure: spaces, newlines, astral pairs, lone halves, an ellipsis.
      const alphabet = ["a", "b", " ", " ", "\n", "😀", "\uD800", "\uDC00", "…", "é"]
      let state = 7
      const next = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 1)
      const fast = yield* measureOf(8)
      const slow = reference(8)
      for (let i = 0; i < 2000; i++) {
        const text = Array.join(Array.makeBy(next() % 40, () => alphabet[next() % alphabet.length] ?? ""), "")
        const maxWidth = next() % 3 === 0 ? undefined : next() % 200
        const maxLines = next() % 3 === 0 ? undefined : next() % 4
        const run: Text.Run = { text, font: { family: "Inter", size: 12 + (next() % 8) }, maxWidth, maxLines }
        expect(fast(run), Formatter.format(run)).toStrictEqual(slow(run))
      }
    }))

  it.effect("gives a text the room of its widest word or piece where it is to keep them whole", () =>
    Effect.gen(function*() {
      // 8 px a character: 10 characters go on a line of 80, 14 on one of 112.
      const measure = yield* measureOf(8)
      const run = { text: "to and fro transformation at a time", font: { family: "Inter", size: 16 }, maxWidth: 80 }
      expect(measure(run).lines).toEqual(["to and fro", "transformation", "at a time"])
      // The longest word, 14 characters, makes room for the words beside it too.
      const words = measure({ ...run, text: "to and fro here transformation at a time", keep: "words" })
      expect(words.lines).toEqual(["to and fro", "here", "transformation", "at a time"])
      expect(measure({ ...run, text: "a b c d e f g transformation", keep: "words" }).lines)
        .toEqual(["a b c d e f g", "transformation"])
      // A piece ends after a hyphen: `trans-` is the widest of these, and 80 px have room for it.
      expect(measure({ ...run, text: "a b c d e f g trans-form-ation", keep: "pieces" }).lines)
        .toEqual(["a b c d e", "f g", "trans-form-ation"])
      expect(measure({ ...run, text: "a b c d e f g trans-form-ation", maxWidth: 1, keep: "pieces" }).lines)
        .toEqual(["a b c", "d e f", "g", "trans-form-ation"])
    }))

  it.effect("prepares one measure, made once", () =>
    Effect.gen(function*() {
      const metrics = Testing.TestTextMetrics.make()
      const a = yield* metrics.prepare([])
      const b = yield* metrics.prepare([{ family: "Inter", size: 16 }])
      expect(a).toBe(b)
    }))
})
