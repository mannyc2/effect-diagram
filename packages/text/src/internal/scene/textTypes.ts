/** The text types `Text` shares with its implementation (`./text.ts`) and `fonts/geist`; `Text` re-exports them. */

/** A font: family, size in px, weight, style, line height as a multiple of size, its file, and what stands in for it. */
export interface Font {
  readonly family: string
  readonly size: number
  readonly weight?: number | undefined
  readonly style?: "normal" | "italic" | undefined
  readonly lineHeight?: number | undefined
  /** The font file as a URL or data URL; writers emit `@font-face` from it so the drawn font is the measured one. */
  readonly src?: string | undefined
  /**
   * The families that draw what this one has no glyph for, the first that has it; emoji in the first with emoji. An SVG
   * names them after this one, for a browser to choose from. Words are measured in them where a table says what its
   * family has (`Table.has`), as those read from font files do (`FontFiles`).
   */
  readonly fallback?: ReadonlyArray<string> | undefined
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

/**
 * Words of a label set their own way: what they change of its font, their colour, and room at both their ends in px. A
 * line is as tall as the tallest of its words, over their baseline and under it, and never less than the label's own font
 * asks.
 */
export interface Span {
  readonly text: string
  readonly font?: Partial<Font> | undefined
  readonly fill?: string | undefined
  readonly pad?: number | undefined
}

/** One label to measure, a text or its spans: wrapped at `maxWidth`, cut to `maxLines` (reported as `overflow`). */
export interface Run {
  readonly text: string | ReadonlyArray<Span>
  readonly font: Font
  readonly maxWidth?: number | undefined
  readonly maxLines?: number | undefined
  /**
   * How lines fill: a label's as even as they go, its long words hyphenated ("balance", unless given); a paragraph's as a
   * browser has them, each as full as it goes and a long word cut anywhere ("fill"); or none broken, and each cut where
   * it is too wide ("none").
   */
  readonly wrap?: "balance" | "fill" | "none" | undefined
  /** What is never cut, whole words or the pieces a line may end after: the widest is the least `maxWidth`. */
  readonly keep?: "words" | "pieces" | undefined
  /** What is written where words are left out: "…" unless given. */
  readonly ellipsis?: string | undefined
}

/** A stretch of a measured line that is set one way: what of the label's font it changes, and the span it is of. */
export interface Piece {
  readonly text: string
  readonly width: number
  readonly font?: Partial<Font> | undefined
  readonly fill?: string | undefined
  /** The room before it and after it, in px. */
  readonly pad?: readonly [before: number, after: number] | undefined
  readonly span: number
}

/** A measured label, already broken into lines. */
export interface Box {
  readonly width: number
  readonly height: number
  readonly ascent: number
  readonly lines: ReadonlyArray<string>
  /** Each line's measured width: the writer's `textLength`. */
  readonly widths: ReadonlyArray<number>
  /** Each line's stretches in the order they are read, for a label that is not all set one way. */
  readonly pieces?: ReadonlyArray<ReadonlyArray<Piece>> | undefined
  readonly truncated: boolean
}

/** Measures a label. Plain and synchronous. */
export interface Measure {
  (run: Run): Box
}

/** Advance widths for one face, read from its tables. */
export interface Table {
  readonly unitsPerEm: number
  readonly ascent: number
  readonly descent: number
  /** At `weight` when the face has a table per weight and no `cut` (labels are set at 500, titles at 600). */
  readonly advance: (codePoint: number, weight?: number) => number
  /** What a pair is set closer by, where the face says. */
  readonly kern?: ((left: number, right: number) => number) | undefined
  /** Whether the face has a glyph for a character: yes to all, unless given. */
  readonly has?: ((codePoint: number) => boolean) | undefined
  /** The advances of the first 128 characters, read by index before `advance`: labels are mostly those. */
  readonly ascii?: ArrayLike<number> | undefined
  /** The family's face at a weight and a slant, where it has more than one. */
  readonly cut?: ((weight: number, style: "normal" | "italic") => Table) | undefined
}
