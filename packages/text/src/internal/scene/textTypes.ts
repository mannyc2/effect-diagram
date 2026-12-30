/** The text types `Text` shares with its implementation (`./text.ts`) and `fonts/geist`; `Text` re-exports them. */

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

/**
 * A font file as data, for the plain `Svg.write` to embed with `@font-face`. A page imports it itself
 * (`effect-diagram/fonts/geist`), so only pages that embed pay for its bytes.
 */
export interface FontFace {
  readonly family: string
  /** One weight, or a variable font's range. */
  readonly weight: number | readonly [min: number, max: number]
  readonly style: "normal" | "italic"
  /** The file as a data URL: `data:font/woff2;base64,...`. */
  readonly src: string
}

/** One label to measure: wrapped at `maxWidth`, cut to `maxLines` with an ellipsis (reported as `overflow`). */
export interface Run {
  readonly text: string
  readonly font: Font
  readonly maxWidth?: number | undefined
  readonly maxLines?: number | undefined
  /** Whether a word stays whole at its hyphens, its slashes and the like. One wider than `maxWidth` is cut all the same. */
  readonly whole?: boolean | undefined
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

/** Advance widths and kerning for one face, read from its tables. */
export interface Table {
  readonly unitsPerEm: number
  readonly ascent: number
  readonly descent: number
  /** At `weight` when the face has a table per weight (labels are set at 500, titles at 600). */
  readonly advance: (codePoint: number, weight?: number) => number
  readonly kern: (left: number, right: number) => number
}
