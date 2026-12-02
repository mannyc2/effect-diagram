/**
 * Text: fonts, measuring, wrapping, and the font travelling with the drawing.
 *
 * Measuring is a plain synchronous function (`Measure`) built once per draw from font tables, so server, browser
 * and worker break lines the same way and layout never waits on a request per label. The `TextMetrics` service
 * only prepares a `Measure` (loading tables, or a canvas in a browser for fonts without a file); that is the
 * single place measuring touches Effect.
 *
 * Step 2 builds the measuring contract that drawings and `testing.fixedMeasure` share; step 3 (Paint) adds the
 * font tables, the default face, wrapping and the layers.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/** A font: family, size in px, weight, style, line height as a multiple of size, and its file. */
export interface Font {
  readonly family: string
  readonly size: number
  readonly weight?: number | undefined
  readonly style?: "normal" | "italic" | undefined
  readonly lineHeight?: number | undefined
  /** The font file as a URL or data URL; writers emit `@font-face` from it so the drawn font is the measured one. */
  readonly src?: string | undefined
}

/** One label to measure: wrapped at `maxWidth`, cut to `maxLines` with an ellipsis (reported as `overflow`). */
export interface Run {
  readonly text: string
  readonly font: Font
  readonly maxWidth?: number | undefined
  readonly maxLines?: number | undefined
}

/** A measured label, already broken into lines. */
export interface Box {
  readonly width: number
  readonly height: number
  readonly ascent: number
  readonly lines: ReadonlyArray<string>
  /** Each line's measured width: the writer's `textLength`. */
  readonly widths: ReadonlyArray<number>
  readonly truncated: boolean
}

/** Measures a label. Plain and synchronous. */
export interface Measure {
  (run: Run): Box
}

// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class FontError extends /*#__PURE__*/ Schema.TaggedError<FontError>()("FontError", {
  family: Schema.String,
  reason: Schema.String
}) {}

/** Prepares a `Measure` for the fonts a draw will use. */
export class TextMetrics extends /*#__PURE__*/ Context.Service<TextMetrics, {
  readonly prepare: (fonts: ReadonlyArray<Font>) => Effect.Effect<Measure, FontError>
}>()("effect-diagram/TextMetrics") {}
