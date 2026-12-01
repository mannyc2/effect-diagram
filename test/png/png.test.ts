import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Tracer } from "effect"
import { Font } from "effect-diagram"
import { fontsBeside, geistFonts, layer, png, Png, PngFailed } from "effect-diagram/png"

/** The platform the writer asks for: files and paths. The command line and the MCP server give it Bun's whole platform. */
const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer)

const WORDS = '<text x="10" y="30" font-family="Geist" font-size="20">Label</text>'

const svg = (inside = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">${inside}</svg>`

/** The writer `layer` builds where the font given is provided. */
const writerIn = (font: Font.Font) => Png.pipe(Effect.provide(layer), Effect.provideService(Font.Current, font))

/** A tracer that keeps the name of each span begun under it, in the list given. */
const naming = (names: Array<string>) =>
  Tracer.make({
    span: (options) => {
      names.push(options.name)
      return new Tracer.NativeSpan(options)
    }
  })

/** A PNG's width and height, which its header holds as two four-byte numbers after the signature and the chunk's name. */
const sizeOf = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { signature: String.fromCharCode(...bytes.subarray(1, 4)), width: view.getUint32(16), height: view.getUint32(20) }
}

describe("effect-diagram/png", () => {
  it.effect("finds Geist's three font files in the geist package", () =>
    Effect.gen(function*() {
      const fonts = yield* geistFonts
      expect(fonts.map((file) => file.split("/").at(-1))).toEqual(["Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Regular.ttf"])
    }).pipe(Effect.provide(Platform)))

  it.effect("leaves out a font file that isn't there", () =>
    Effect.gen(function*() {
      const fonts = yield* geistFonts
      expect(fonts.map((file) => file.split("/").at(-1))).toEqual(["Geist-Regular.ttf", "GeistMono-Regular.ttf"])
    }).pipe(Effect.provide(Layer.mergeAll(FileSystem.layerNoop({ exists: (file) => Effect.succeed(!file.includes("SemiBold")) }), BunPath.layer))))

  it.effect("finds no font files for a package that isn't installed", () =>
    Effect.gen(function*() {
      expect(yield* fontsBeside("a-package-nobody-installed/font", ["Some.ttf"])).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("draws an SVG as a PNG, at twice its size unless told", () =>
    Effect.gen(function*() {
      expect(sizeOf(yield* png(svg()))).toEqual({ signature: "PNG", width: 200, height: 100 })
      expect(sizeOf(yield* png(svg(), { scale: 1 }))).toEqual({ signature: "PNG", width: 100, height: 50 })
    }).pipe(Effect.provide(Platform)))

  it.effect("draws an SVG as a PNG of the width given, or the height, its other side following", () =>
    Effect.gen(function*() {
      expect(sizeOf(yield* png(svg(), { width: 300 }))).toEqual({ signature: "PNG", width: 300, height: 150 })
      expect(sizeOf(yield* png(svg(), { height: 40 }))).toEqual({ signature: "PNG", width: 80, height: 40 })
    }).pipe(Effect.provide(Platform)))

  it.effect("fits a PNG whose longer side would pass 8,000 pixels to 8,000, its other side in proportion", () =>
    Effect.gen(function*() {
      // A swimlane at a room of 720 was 736 by 4,349, so at twice its size 1,472 by 8,698: past the 8,000 pixels a
      // side the Anthropic API takes, which refused it and broke the agent's run.
      const tall = '<svg xmlns="http://www.w3.org/2000/svg" width="736" height="4349"></svg>'
      const wide = '<svg xmlns="http://www.w3.org/2000/svg" width="4349" height="736"></svg>'
      const fitted = sizeOf(yield* png(tall))
      expect(fitted.height).toBe(8000)
      expect(Math.abs(fitted.width - (736 * 8000) / 4349)).toBeLessThanOrEqual(1)
      expect(sizeOf(yield* png(wide, { width: 9000 })).width).toBe(8000)
      expect(sizeOf(yield* png(wide, { height: 2000 })).width).toBe(8000)
      // Under the cap, or on it, a PNG is as asked.
      expect(sizeOf(yield* png(tall, { scale: 1 }))).toEqual({ signature: "PNG", width: 736, height: 4349 })
      expect(sizeOf(yield* png(svg(), { width: 8000 }))).toEqual({ signature: "PNG", width: 8000, height: 4000 })
    }).pipe(Effect.provide(Platform)))

  it.effect("sets the words in Geist, and in the font files given where some are", () =>
    Effect.gen(function*() {
      const [regular] = yield* geistFonts
      const blank = yield* png(svg(), { fonts: [], systemFonts: false })
      const inGeist = yield* png(svg(WORDS))
      // With no font at all the words can't be drawn, so the picture is the empty one.
      expect(yield* png(svg(WORDS), { fonts: [], systemFonts: false })).toEqual(blank)
      expect(inGeist).not.toEqual(blank)
      expect(yield* png(svg(WORDS), { fonts: [regular!], systemFonts: false })).toEqual(inGeist)
    }).pipe(Effect.provide(Platform)))

  it.effect("sets the words in the font provided when its writer is built, from that font's files alone, and in Geist where none is", () =>
    Effect.gen(function*() {
      const [regular, , mono] = yield* geistFonts
      const inMono = yield* (yield* writerIn(Font.make({ family: "Geist Mono", files: [mono!] }))).png(svg(WORDS))
      // Set in that one file, as png sets them given it alone, and not in Geist.
      expect(inMono).toEqual(yield* png(svg(WORDS), { fonts: [mono!], systemFonts: false }))
      expect(inMono).not.toEqual(yield* png(svg(WORDS)))
      // A generic family is the font's own: words in sans-serif are set in Geist Mono, though Geist's file is there too.
      const sans = svg(WORDS.replace('font-family="Geist"', 'font-family="sans-serif"'))
      const both = yield* writerIn(Font.make({ family: "Geist Mono", files: [regular!, mono!] }))
      expect(yield* both.png(sans)).toEqual(yield* png(sans, { fonts: [mono!], systemFonts: false }))
      expect(yield* both.png(sans)).not.toEqual(yield* png(sans, { fonts: [regular!], systemFonts: false }))
      expect(yield* (yield* writerIn(Font.geist)).png(svg(WORDS))).toEqual(yield* png(svg(WORDS)))
      // The font is read when the writer is built: one provided around a call it makes changes nothing.
      const built = yield* writerIn(Font.geist)
      expect(yield* built.png(svg(WORDS)).pipe(Effect.provideService(Font.Current, Font.make({ family: "Geist Mono", files: [mono!] })))).not.toEqual(inMono)
    }).pipe(Effect.provide(Platform)))

  it.effect("refuses a PNG whose font is in WOFF or WOFF2 files, which resvg doesn't read, naming the file", () =>
    Effect.gen(function*() {
      // A font read from the package's own WOFF2 files measures right, but resvg would set no words from them.
      const woff2 = new URL("../../fonts/geist-latin.woff2", import.meta.url).pathname
      const [, , mono] = yield* geistFonts
      const writer = yield* writerIn(Font.make({ family: "Geist", files: [mono!, woff2] }))
      const refused = yield* Effect.flip(writer.png(svg(WORDS)))
      expect(refused).toBeInstanceOf(PngFailed)
      expect(refused.message).toContain(woff2)
      expect(refused.message).toContain("TrueType or OpenType")
      expect(yield* Effect.flip((yield* writerIn(Font.make({ family: "Geist", files: ["x/Geist.WOFF"] }))).png(svg()))).toBeInstanceOf(PngFailed)
      // A font in TrueType files is drawn.
      expect(sizeOf(yield* (yield* writerIn(Font.make({ family: "Geist Mono", files: [mono!] }))).png(svg()))).toEqual({ signature: "PNG", width: 200, height: 100 })
    }).pipe(Effect.provide(Platform)))

  it.effect("loads resvg once for every PNG its writer draws, where png loads it for each", () => {
    const names: Array<string> = []
    const loads = () => names.filter((name) => name === "effect-diagram/png.load").length
    return Effect.gen(function*() {
      const writer = yield* writerIn(Font.geist)
      yield* writer.png(svg())
      yield* writer.png(svg(WORDS))
      expect(loads()).toBe(1)
      yield* png(svg())
      yield* png(svg(WORDS))
      expect(loads()).toBe(3)
    }).pipe(Effect.provide(Platform), Effect.withTracer(naming(names)))
  })

  it.effect("paints the colour given behind the drawing", () =>
    Effect.gen(function*() {
      expect(yield* png(svg(), { background: "#ffffff" })).not.toEqual(yield* png(svg()))
    }).pipe(Effect.provide(Platform)))

  it.effect("fails with what resvg said of a text that is no SVG", () =>
    Effect.gen(function*() {
      const failure = yield* Effect.flip(png("not an svg"))
      expect(failure).toBeInstanceOf(PngFailed)
      expect(failure.message).not.toBe("")
      // What resvg threw is kept as the cause, so a log has its stack.
      expect(failure.cause).toBeDefined()
      expect(failure.message).toBe(failure.cause instanceof Error ? failure.cause.message : String(failure.cause))
    }).pipe(Effect.provide(Platform)))
})
