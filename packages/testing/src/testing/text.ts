/**
 * A deterministic `TextMetrics` for tests: every character the same advance, words wrapped at `maxWidth`, lines cut
 * at `maxLines` with an ellipsis. Following `effect/testing/TestClock` (`make` and `layer`).
 */
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as String from "effect/String"

const fixedMeasure = (advance: number): Text.Measure => (run) => {
  const { lineHeight = 1.2, size } = run.font
  // Code points, not UTF-16 units: an emoji is one character wide.
  const width = (line: string) => (Array.fromIterable(line).length * advance * size) / 16
  const lines: Array<string> = []
  for (const p of String.split(run.text, "\n")) {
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

const fixed = (advance: number) => Text.TextMetrics.of({ prepare: () => Effect.succeed(fixedMeasure(advance)) })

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
