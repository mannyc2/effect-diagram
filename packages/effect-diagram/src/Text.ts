/**
 * Text: fonts, measuring, wrapping, and the font travelling with the drawing.
 *
 * Measuring is a plain synchronous function (`Measure`) built once per draw from font tables, so server, browser
 * and worker break lines the same way and layout never waits on a request per label. The `TextMetrics` service
 * only prepares a `Measure` (loading tables, or a canvas in a browser for fonts without a file); that is the
 * single place measuring touches Effect.
 *
 * The font travels: every font a scene uses names its file (`src`), the SVG writer links it with `@font-face` or
 * embeds font data the page imports itself (a `FontFace`, such as `effect-diagram/fonts/geist`), and each text line
 * carries `textLength`, so a page without the font still fits the words in the measured width. Reading font files
 * from disk is `FontFiles`, outside the barrel.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { geist } from "./fonts/geist.ts"
import * as Plain from "./internal/scene/text.ts"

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

// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class FontError extends /*#__PURE__*/ Schema.TaggedError<FontError>()("FontError", {
  family: Schema.String,
  reason: Schema.String
}) {}

/** Font files and their tables. */
export class Fonts extends /*#__PURE__*/ Context.Service<Fonts, {
  readonly table: (font: Font) => Effect.Effect<Table, FontError>
  /** The font with its file inlined as a data URL, for self-contained SVG and PNG. */
  readonly inline: (font: Font) => Effect.Effect<Font, FontError>
}>()("effect-diagram/Fonts") {}

/** Prepares a `Measure` for the fonts a draw will use. */
export class TextMetrics extends /*#__PURE__*/ Context.Service<TextMetrics, {
  readonly prepare: (fonts: ReadonlyArray<Font>) => Effect.Effect<Measure, FontError>
}>()("effect-diagram/TextMetrics") {}

/** The default face's tables, bundled: what `layerBuiltin` measures with. */
export const builtin: Table = Plain.builtin

/** A `Measure` from tables by family; unknown families fall back to the default face's widths. */
export const fromTables: (tables: ReadonlyMap<string, Table>) => Measure = Plain.fromTables

/** Wraps a label at `maxWidth` with any width function; shared by every layer. */
export const wrap: (run: Run, width: (text: string) => number) => ReadonlyArray<string> = Plain.wrap

const DATA_FONT = /^data:font\/(?:woff2|woff|ttf|otf|sfnt);base64,[A-Za-z0-9+/]+={0,2}$/i

/** Measures with tables: plain loops, identical everywhere. */
export const layerTables: Layer.Layer<TextMetrics, never, Fonts> = /*#__PURE__*/ Layer.effect(
  TextMetrics,
  /*#__PURE__*/ Effect.gen(function*() {
    const fonts = yield* Fonts
    return TextMetrics.of({
      prepare: (list) => {
        const unique = new Map<string, Font>()
        for (const font of list) {
          const prev = unique.get(font.family)
          if (prev === undefined || (prev.src === undefined && font.src !== undefined)) unique.set(font.family, font)
        }
        return Effect.map(
          Effect.forEach(
            [...unique.values()],
            (font) => Effect.map(fonts.table(font), (table) => [font.family, table] as const),
            { concurrency: "unbounded" }
          ),
          (entries) => Plain.fromTables(new Map(entries))
        )
      }
    })
  })
)

/** Measures in a browser with a canvas, for fonts the page loaded without a file. */
export const layerCanvas: Layer.Layer<TextMetrics> = /*#__PURE__*/ Layer.succeed(
  TextMetrics,
  /*#__PURE__*/ TextMetrics.of({ prepare: () => Effect.sync(Plain.canvas) })
)

/** The bundled default face, no files, no network. Inlines Geist only for the Geist family and validates data URLs. */
export const layerFontsBuiltin: Layer.Layer<Fonts> = /*#__PURE__*/ Layer.succeed(
  Fonts,
  /*#__PURE__*/ Fonts.of({
    table: () => Effect.succeed(Plain.builtin),
    inline: (font) => {
      if (font.src !== undefined && DATA_FONT.test(font.src)) return Effect.succeed(font)
      if (font.family === geist.family) return Effect.succeed({ ...font, src: geist.src })
      if (font.src === undefined) return Effect.succeed(font)
      const { src: _, ...rest } = font
      return Effect.succeed(rest)
    }
  })
)

/**
 * The bundled default face's tables as the `TextMetrics` service itself: a page that only draws provides it with
 * `Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)` and carries no Layer machinery for it.
 */
export const metricsBuiltin: typeof TextMetrics.Service = /*#__PURE__*/ TextMetrics.of({
  prepare: () => Effect.succeed(Plain.measure)
})

/**
 * Measures with the bundled default face's tables and needs no `Fonts`, so no font file: what a page that only lays
 * out provides (a board in a browser), and what server and browser share so their first scenes agree.
 */
export const layerBuiltin: Layer.Layer<TextMetrics> = /*#__PURE__*/ Layer.succeed(TextMetrics, metricsBuiltin)
