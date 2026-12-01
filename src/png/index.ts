/**
 * `effect-diagram/png`: an SVG string as a PNG, through resvg, so an agent with no browser can look at what it
 * drew. It's an edge of the library, apart from the core: it loads a native module and font files, and a page
 * that draws loads none of it. Write the SVG with `Svg.render(picture, { theme: "light" })`, since resvg reads
 * no CSS variables. `layer` is the `Png` service the command line and the MCP server ask for: it sets the words in
 * the font provided as `Font.Current` when it's built, from that font's files, so the PNG's words take the widths a
 * drawer made there measured them at, and in Geist, from the `geist` package's font files where it's installed, for
 * a font that names none. It finds those files through Effect's FileSystem and Path, which the two have from Bun's
 * platform, and resvg, an optional peer, loads the first time a PNG is drawn. A host's own font is read from its
 * files by `Fonts.fromFiles`, with the reader `FontFile` is. Each name of its own is unstable, by Effect's rule for an
 * API that exposes another package, here resvg's: it changes as resvg does.
 */
import { Effect, FileSystem, Layer, Option, Path } from "effect"
import { Font, Problem } from "effect-diagram"
import { type Options, Png, PngFailed } from "./Png.ts"

export * as FontFile from "./FontFile.ts"
export * as Fonts from "./Fonts.ts"
export { type Options, Png, PngFailed, type Writer } from "./Png.ts"

const said = (cause: unknown): PngFailed => PngFailed.make({ message: Problem.messageOf(cause), cause })

/** Geist's font files, from the `geist` package's dist folder. */
const GEIST = ["fonts/geist-sans/Geist-Regular.ttf", "fonts/geist-sans/Geist-SemiBold.ttf", "fonts/geist-mono/GeistMono-Regular.ttf"]

/**
 * The font files that sit beside a package's entry, each named from the entry's folder: those that are there,
 * and none where the package isn't installed. It is how a package whose exports name no font file gives its fonts.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const fontsBeside = /* @__PURE__ */ Effect.fnUntraced(function*(entry: string, files: ReadonlyArray<string>): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const url = yield* Effect.option(Effect.try(() => new URL(import.meta.resolve(entry))))
  if (Option.isNone(url)) return []
  const found = yield* Effect.option(path.fromFileUrl(url.value))
  if (Option.isNone(found)) return []
  const folder = path.dirname(found.value)
  return yield* Effect.filter(files.map((file) => path.join(folder, file)), (file) => Effect.orElseSucceed(fs.exists(file), () => false))
})

/**
 * Geist's font files from the `geist` package, found beside `geist/font`, or none where it isn't installed.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const geistFonts = fontsBeside("geist/font", GEIST)

/**
 * The most pixels a PNG has on its longer side: the Anthropic API refuses an image past 8,000 on a side, so a PNG an
 * agent looks at is never made larger.
 */
const LONGEST = 8000

/** The size resvg is asked to fit the drawing to: the width or the height given, or else the scale. */
const fitOf = (options: Options) =>
  options.width !== undefined
    ? { mode: "width" as const, value: options.width }
    : options.height !== undefined
    ? { mode: "height" as const, value: options.height }
    : { mode: "zoom" as const, value: options.scale ?? 2 }

/** How many times its own size the drawing comes out at, of width by height, where it is fitted as asked. */
const scaleOf = (fit: ReturnType<typeof fitOf>, width: number, height: number) =>
  fit.mode === "width" ? fit.value / width : fit.mode === "height" ? fit.value / height : fit.value

/** resvg's module, imported where a PNG is first drawn, and traced, so a host sees how often it loads. */
const loaded = /* @__PURE__ */ Effect.tryPromise({ try: () => import("@resvg/resvg-js"), catch: said }).pipe(Effect.withSpan("effect-diagram/png.load"))

/** The font resvg sets the words in: its files, whether the system's fonts are looked through too, and its families. */
type Words = Readonly<{ files: ReadonlyArray<string>; system: boolean; family: string; mono: string }>

/** The SVG drawn by resvg as a PNG's bytes, as asked, its longer side never past `LONGEST`. */
const drawn = (resvg: typeof import("@resvg/resvg-js"), svg: string, options: Options, words: Words): Effect.Effect<Uint8Array, PngFailed> => {
  const read = (fitTo: { mode: "width" | "height" | "zoom"; value: number }) =>
    new resvg.Resvg(svg, {
      fitTo,
      ...(options.background === undefined ? {} : { background: options.background }),
      font: {
        fontFiles: [...words.files],
        loadSystemFonts: words.system,
        defaultFontFamily: words.family,
        sansSerifFamily: words.family,
        monospaceFamily: words.mono
      }
    })
  return Effect.try({
    try: () => {
      const fit = fitOf(options)
      const asked = read(fit)
      // resvg's width and height are the drawing's own, before it is fitted.
      const { width, height } = asked
      const fitted = Math.max(width, height) * scaleOf(fit, width, height) <= LONGEST
        ? asked
        : read({ mode: width >= height ? "width" : "height", value: LONGEST })
      return new Uint8Array(fitted.render().asPng())
    },
    catch: said
  })
}

/**
 * The SVG drawn as a PNG's bytes, at the scale or the size asked, except that its longer side is never more than
 * 8,000 pixels: a drawing that would come out larger is fitted to 8,000 on that side, the other side in proportion.
 * Its words are set in the font files given, or Geist's, found each time it's called; `layer`'s writer sets them in
 * a host's font instead. resvg loads on each call, so a program that imports this module and never draws a PNG runs
 * where resvg isn't installed, and one that does is told so in the PNG's failure.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const png = /* @__PURE__ */ Effect.fn("effect-diagram/png.png")(function*(
  svg: string,
  options: Options & Readonly<{
    /** Font files to set the words in, TrueType or OpenType. Geist's when left out, where the `geist` package is installed. */
    fonts?: ReadonlyArray<string> | undefined
    /** Also look for fonts on the system, for a character the fonts given lack. Slower. Only where no font file is found when left out. */
    systemFonts?: boolean | undefined
  }> = {}
): Effect.fn.Return<Uint8Array, PngFailed, FileSystem.FileSystem | Path.Path> {
  const [resvg, files] = yield* Effect.zip(loaded, options.fonts !== undefined ? Effect.succeed(options.fonts) : geistFonts, { concurrent: true })
  return yield* drawn(resvg, svg, options, { files, system: options.systemFonts ?? files.length === 0, family: "Geist", mono: "Geist Mono" })
})

/**
 * The `Png` service as resvg's `png`, what the bins provide. It reads `Font.Current` when it's built and sets every
 * PNG's words in that font's files, or Geist's, found once through the FileSystem and Path it's built with, where the
 * font names none; and it loads resvg once, the first time it draws, keeping what it loaded, or its failure. resvg
 * reads TrueType and OpenType files alone, so where one of the font's files is WOFF or WOFF2 every PNG is refused,
 * naming it, rather than drawn with no words.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const layer: Layer.Layer<Png, never, FileSystem.FileSystem | Path.Path> = Layer.effect(Png)(Effect.gen(function*() {
  const font = yield* Font.Current
  const files = font.files ?? (yield* geistFonts)
  const words: Words = { files, system: files.length === 0, family: font.family, mono: font.mono ?? font.family }
  const unread = files.find((file) => /\.woff2?$/i.test(file))
  const resvg = yield* Effect.cached(loaded)
  return {
    png: Effect.fn("effect-diagram/png.png")(function*(svg: string, options: Options = {}) {
      if (unread !== undefined) {
        return yield* PngFailed.make({ message: `resvg sets a PNG's words from TrueType or OpenType files alone, and ${unread} is WOFF: give the font as .ttf or .otf files`, cause: undefined })
      }
      return yield* drawn(yield* resvg, svg, options, words)
    })
  }
}))
