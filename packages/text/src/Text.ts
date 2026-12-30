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
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import { geist } from "./fonts/geist.ts"
import * as Plain from "./internal/scene/text.ts"
import type * as T from "./internal/scene/textTypes.ts"
import type { Measure, Run, Table } from "./internal/scene/textTypes.ts"

export type { Box, FontFace, Measure, Piece, Run, Span, Table } from "./internal/scene/textTypes.ts"

/** A font as data, as a text mark and a look's metrics carry it: `family` and `size` required, the rest optional. */
export const Font = /*#__PURE__*/ Schema.Struct({
  family: Schema.String,
  size: Schema.Finite,
  weight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  style: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["normal", "italic"])),
  lineHeight: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  src: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  fallback: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String))
})

/**
 * A font: family, size in px, weight, style, line height as a multiple of size, and its file. An interface of its own,
 * not an alias of the internal one, so that a type inferred in another package (`kit/Draw`'s fonts) names it
 * `Text.Font`: the declarations of `@effect-diagram/*` can't name another package's `internal/`.
 */
export interface Font extends T.Font {}

export class FontError
  extends /*#__PURE__*/ Schema.TaggedError<FontError, { readonly "~effect-diagram/text/FontError": unique symbol }>()(
    "FontError",
    {
      family: Schema.String,
      reason: Schema.String
    }
  )
{
  override get message(): string {
    return `${this.family}: ${this.reason}`
  }
}

/** Font files and their tables. */
export class Fonts extends /*#__PURE__*/ Context.Service<Fonts, {
  readonly table: (font: Font) => Effect.Effect<Table, FontError>
  /** The font with its file inlined as a data URL, for self-contained SVG and PNG. */
  readonly inline: (font: Font) => Effect.Effect<Font, FontError>
}>()("effect-diagram/Text/Fonts") {}

/** Prepares a `Measure` for the fonts a draw will use. */
export class TextMetrics extends /*#__PURE__*/ Context.Service<TextMetrics, {
  readonly prepare: (fonts: ReadonlyArray<Font>) => Effect.Effect<Measure, FontError>
}>()("effect-diagram/Text/TextMetrics") {}

/** The default face's tables, bundled: what `layerBuiltin` measures with. */
export const builtin: Table = Plain.builtin

/**
 * A `Measure` from tables by family; unknown families fall back to the default face's widths, and those monospaced by
 * their name (`ui-monospace`, `JetBrains Mono`) to 0.6 em a letter.
 */
export const fromTables: (tables: ReadonlyMap<string, Table>) => Measure = Plain.fromTables

/**
 * The bundled default face's widths as a `Measure`: what `metricsBuiltin` prepares, and what a draw measures with when
 * the host's fonts fail. Plain.
 */
export const measureBuiltin: Measure = Plain.measure

/** Breaks a label or a paragraph into lines at `maxWidth` with any width function, as every measure does. */
export const wrap: {
  (width: (text: string) => number): (run: Run) => ReadonlyArray<string>
  (run: Run, width: (text: string) => number): ReadonlyArray<string>
} = /*#__PURE__*/ dual(2, Plain.wrap)

const DATA_FONT = /^data:font\/(?:woff2|woff|ttf|otf|sfnt);base64,[A-Za-z0-9+/]+={0,2}$/i

/**
 * Whether an address is a whole font file inlined as base64 data (`data:font/woff2;base64,…`; WOFF2, WOFF, TrueType,
 * OpenType or SFNT): what `fontsBuiltin.inline` keeps as it is, and what an SVG may embed in its `@font-face`. Plain.
 * @stability unstable
 */
export const isFontDataUrl = (src: string): boolean => DATA_FONT.test(src)

/** How many lists of fonts `layerTables` keeps a `Measure` for: the most recently used. */
const PREPARED_KEPT = 64

const byFamily = /*#__PURE__*/ Order.mapInput(Order.String, (font: Font) => font.family)

/**
 * The fonts whose tables a list needs, one per family, those that stand in for others among them: the first that names
 * its file, else the first; by family.
 */
const askedOf = (list: ReadonlyArray<Font>): ReadonlyArray<Font> =>
  Array.sort(
    Array.map(
      Record.values(Array.groupBy(
        Array.flatMap(
          list,
          (
            { fallback = [], ...font }
          ) => [font, ...Array.map(fallback, (family) => ({ ...font, family, src: undefined }))]
        ),
        (font) => font.family
      )),
      (same) => Option.getOrElse(Array.findFirst(same, (f) => f.src !== undefined), () => Array.headNonEmpty(same))
    ),
    byFamily
  )

/**
 * The fonts asked for as one string, equal only for equal fonts: every field `Fonts.table` may read, free text after its
 * length, so no family or address reads as another's. A string, as a `Cache` hashes its key twice on each hit.
 */
const keyOf = (asked: ReadonlyArray<Font>): string =>
  Array.join(
    Array.map(asked, (f) =>
      `${f.family.length}:${f.family}:${f.size}:${f.weight ?? ""}:${f.style ?? ""}:${f.lineHeight ?? ""}:${
        f.src === undefined ? "" : `${f.src.length}:${f.src}`
      }`),
    "|"
  )

/** The fonts a cache's lookup loads: its key only names them. */
class Asked extends /*#__PURE__*/ Context.Service<Asked, ReadonlyArray<Font>>()("effect-diagram/Text/Asked") {}

/**
 * Measures with tables: plain loops, identical everywhere. The `Measure` of each of the last 64 lists of fonts is kept
 * while the layer is, and draws that ask for the same fonts at once load them once; a load that fails is not kept.
 */
export const layerTables: Layer.Layer<TextMetrics, never, Fonts> = /*#__PURE__*/ Layer.effect(
  TextMetrics,
  /*#__PURE__*/ Effect.gen(function*() {
    const fonts = yield* Fonts
    const load = (asked: ReadonlyArray<Font>): Effect.Effect<Measure, FontError> =>
      Effect.map(
        Effect.forEach(asked, (font) => Effect.map(fonts.table(font), (table) => [font.family, table] as const), {
          concurrency: 8
        }),
        (entries) => Plain.fromTables(new Map(entries))
      )
    const prepared = yield* Cache.makeWith((_key: string) => Effect.flatMap(Asked, load), {
      capacity: PREPARED_KEPT,
      timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.infinity : Duration.zero,
      requireServicesAt: "lookup"
    })
    return TextMetrics.of({
      prepare: (list) => {
        const asked = askedOf(list)
        return Effect.provideService(Cache.get(prepared, keyOf(asked)), Asked, asked)
      }
    })
  })
)

/**
 * Measures in a browser with a canvas, for fonts the page loaded without a file: one canvas and one measure while the
 * layer is, so what is kept of a visual laid out with it (`Visual.prepare`'s `previous`) is found again.
 */
export const layerCanvas: Layer.Layer<TextMetrics> = /*#__PURE__*/ Layer.effect(
  TextMetrics,
  /*#__PURE__*/ Effect.map(
    /*#__PURE__*/ Effect.cached(/*#__PURE__*/ Effect.sync(Plain.canvas)),
    (prepared) => TextMetrics.of({ prepare: () => prepared })
  )
)

/**
 * The bundled default face as the `Fonts` service itself: every family measures with its tables, one that is
 * monospaced by its name with a monospaced face's; inlining keeps a
 * data URL, gives the Geist family Geist's file, and drops any other file, which no page could fetch from the SVG.
 * What `FontFiles` answers for a family its files do not name.
 */
export const fontsBuiltin: typeof Fonts.Service = /*#__PURE__*/ Fonts.of({
  table: (font) => Effect.succeed(Plain.standIn(font.family)),
  inline: (font) =>
    Effect.succeed(
      font.src !== undefined && isFontDataUrl(font.src)
        ? font
        : font.family === geist.family
        ? { ...font, src: geist.src }
        : Struct.omit(font, ["src"])
    )
})

/** The bundled default face, no files, no network: `fontsBuiltin` as a layer. */
export const layerFontsBuiltin: Layer.Layer<Fonts> = /*#__PURE__*/ Layer.succeed(Fonts, fontsBuiltin)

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
