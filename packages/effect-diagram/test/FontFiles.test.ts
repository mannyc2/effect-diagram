/** FontFiles: a host's faces read from their files, measured from their own tables and inlined as data URLs. */
import { expect, it } from "@effect/vitest"
import * as FontFiles from "effect-diagram/FontFiles"
import * as Layers from "effect-diagram/Layers"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { files } from "./host.ts"

/** The default face's regular weight, which the package ships beside its source. */
const regular = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "../../render/fonts/geist-400.ttf"))
const font = (family: string): Text.Font => ({ family, size: 14 })
const fonts = (paths: Parameters<typeof FontFiles.layer>[0]) =>
  Effect.provide(Effect.service(Text.Fonts), Layer.provide(FontFiles.layer(paths), files))
/** The platform's files and paths, to write the fonts a test reads. */
const local = Layer.merge(files, Path.layer)

/** Builds a minimal synthetic SFNT font file with customizable `head`/`hhea`/`hmtx`/`cmap` tables for S4/S6 tests. */
const makeSfnt = (opts: {
  readonly sfntTag?: number
  readonly unitsPerEm?: number
  readonly numHMetrics?: number
  readonly hmtxBytes?: Uint8Array
  readonly cmapBytes?: Uint8Array
  readonly headBytes?: Uint8Array
  /** The weight and the slant the file says it has. */
  readonly weight?: number
  readonly italic?: boolean
}): Uint8Array => {
  const head = opts.headBytes ?? new Uint8Array(opts.italic === undefined ? 20 : 46)
  if (opts.italic === true) new DataView(head.buffer).setUint16(44, 2)
  if (opts.headBytes === undefined) new DataView(head.buffer).setUint16(18, opts.unitsPerEm ?? 1000)
  const hhea = new Uint8Array(36)
  const hv = new DataView(hhea.buffer)
  hv.setInt16(4, 800)
  hv.setInt16(6, -200)
  hv.setUint16(34, opts.numHMetrics ?? 2)
  const hmtx = opts.hmtxBytes ?? (() => {
    const b = new Uint8Array(8)
    const v = new DataView(b.buffer)
    v.setUint16(0, 500)
    v.setUint16(4, 650)
    return b
  })()
  const cmap = opts.cmapBytes ?? new Uint8Array([0, 0, 0, 0])
  const os2 = new Uint8Array(6)
  new DataView(os2.buffer).setUint16(4, opts.weight ?? 0)
  const tables: ReadonlyArray<readonly [string, Uint8Array]> = [
    ...(opts.weight === undefined ? [] : [["OS/2", os2] as const]),
    ["cmap", cmap],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx]
  ]
  const headerLen = 12 + tables.length * 16
  const total = headerLen + Number.sumAll(Array.map(tables, ([, b]) => b.length))
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, opts.sfntTag ?? 0x00010000)
  dv.setUint16(4, tables.length)
  let offset = headerLen
  Array.forEach(tables, ([tag, data], i) => {
    const rec = 12 + i * 16
    out.set(new TextEncoder().encode(tag), rec)
    dv.setUint32(rec + 8, offset)
    dv.setUint32(rec + 12, data.length)
    out.set(data, offset)
    offset += data.length
  })
  return out
}

it.effect("measures a family from its file's tables and inlines the file", () =>
  Effect.gen(function*() {
    const f = yield* fonts({ Brand: yield* regular })
    const table = yield* f.table(font("Brand"))
    expect(table.unitsPerEm).toBe(1000)
    expect(table.ascent).toBeGreaterThan(0)
    expect(table.advance(0x57)).toBeGreaterThan(table.advance(0x69))
    expect((yield* f.inline(font("Brand"))).src).toMatch(/^data:font\/ttf;base64,AAEAAA/)
  }).pipe(Effect.provide(Path.layer)))

it.effect("measures unknown families as builtin and attaches Geist data only for Geist ED", () =>
  Effect.gen(function*() {
    const f = yield* fonts({ Brand: yield* regular })
    expect(yield* f.table(font("Other"))).toBe(Text.builtin)
    expect((yield* f.inline(font("Other"))).src).toBeUndefined()
    expect((yield* f.inline(font("Geist ED"))).src).toMatch(/^data:font\/woff2;base64,/)
  }).pipe(Effect.provide(Path.layer)))

it.effect("refuses a WOFF file and a file that is no font", () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "fontfiles-" })
    yield* fs.writeFile(
      path.join(dir, "a.woff2"),
      new Uint8Array([0x77, 0x4f, 0x46, 0x32, ...new globalThis.Array(40).fill(0)])
    )
    yield* fs.writeFile(path.join(dir, "b.ttf"), new Uint8Array(40))
    const woff = yield* Effect.flip(fonts({ A: path.join(dir, "a.woff2") }))
    expect(woff).toMatchObject({ _tag: "FontError", family: "A" })
    expect(woff.reason).toMatch(/WOFF/)
    expect((yield* Effect.flip(fonts({ B: path.join(dir, "b.ttf") }))).reason).toMatch(/not a TrueType/)
  }).pipe(Effect.provide(local)))

it.effect("S6/S4: validates unitsPerEm/hmtx, caps cmap format-12 ranges without OOM, prefers Unicode cmap, derives MIME from magic bytes", () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "fontfiles-sec-" })
    /** `data` written to the file `name` in the folder: the file's path. */
    const write = (name: string, data: Uint8Array) =>
      Effect.as(fs.writeFile(path.join(dir, name), data), path.join(dir, name))
    expect((yield* Effect.flip(fonts({ Z: yield* write("zero-upm.ttf", makeSfnt({ unitsPerEm: 0 })) }))).reason)
      .toContain(
        "unitsPerEm"
      )
    expect((yield* Effect.flip(fonts({ M: yield* write("zero-hmtx.ttf", makeSfnt({ numHMetrics: 0 })) }))).reason)
      .toContain(
        "numberOfHMetrics"
      )
    expect((yield* Effect.flip(fonts({ T: yield* write("short-hmtx.ttf", makeSfnt({ numHMetrics: 10 })) }))).reason)
      .toContain(
        "hmtx"
      )
    // cmap format 12 with huge range 0..0xFFFFFFFF must cap <= 0x10FFFF and binary search without OOM.
    const cmap12 = new Uint8Array(4 + 8 + 16 + 12)
    const c12 = new DataView(cmap12.buffer)
    c12.setUint16(2, 1) // numTables
    c12.setUint16(4, 3) // platform 3 (Windows)
    c12.setUint16(6, 10) // encoding 10 (Unicode full)
    c12.setUint32(8, 12) // offset
    c12.setUint16(12, 12) // format 12
    c12.setUint32(12 + 12, 1) // numGroups
    c12.setUint32(12 + 16, 0x41) // start = 'A'
    c12.setUint32(12 + 20, 0xffffffff) // end = 4B DoS range
    c12.setUint32(12 + 24, 1) // startGlyphID = 1
    const otfFile = yield* write("myfont.constructor", makeSfnt({ sfntTag: 0x4f54544f, cmapBytes: cmap12 }))
    const loaded = yield* fonts({ Otf: otfFile })
    const t = yield* loaded.table(font("Otf"))
    expect(t.advance(0x41)).toBe(650)
    expect(t.advance(0x200000)).toBe(500) // above 0x10FFFF -> notdef
    expect((yield* loaded.inline(font("Otf"))).src).toMatch(/^data:font\/otf;base64,/)
    // TTF with .constructor extension derives font/ttf from magic bytes (never Object.prototype.constructor).
    const ttfCtor = yield* write("evil.constructor", yield* fs.readFile(yield* regular))
    expect((yield* (yield* fonts({ C: ttfCtor })).inline(font("C"))).src).toMatch(/^data:font\/ttf;base64,/)
    // Prefer Unicode cmap (3,1) over Symbol cmap (3,0) even when Symbol appears first.
    const fmt4 = (cp: number, glyph: number) => {
      const b = new Uint8Array(32)
      const v = new DataView(b.buffer)
      v.setUint16(0, 4) // format 4
      v.setUint16(6, 4) // segCountX2 = 4 (2 segs)
      v.setUint16(14, cp)
      v.setUint16(16, 0xffff)
      v.setUint16(20, cp)
      v.setUint16(22, 0xffff)
      v.setInt16(24, glyph - cp)
      v.setInt16(26, 1)
      return b
    }
    const sym = fmt4(0x41, 1)
    const uni = fmt4(0x41, 2)
    const hmtx3 = new Uint8Array(12)
    const hv3 = new DataView(hmtx3.buffer)
    hv3.setUint16(0, 400)
    hv3.setUint16(4, 111) // glyph 1 (symbol)
    hv3.setUint16(8, 777) // glyph 2 (unicode)
    const dual = new Uint8Array(4 + 16 + sym.length + uni.length)
    const dv = new DataView(dual.buffer)
    dv.setUint16(2, 2)
    dv.setUint16(4, 3)
    dv.setUint16(6, 0)
    dv.setUint32(8, 20) // (3,0) symbol first
    dv.setUint16(12, 3)
    dv.setUint16(14, 1)
    dv.setUint32(16, 20 + sym.length) // (3,1) unicode second
    dual.set(sym, 20)
    dual.set(uni, 20 + sym.length)
    const dualFonts = yield* fonts({
      Dual: yield* write("dual.ttf", makeSfnt({ numHMetrics: 3, hmtxBytes: hmtx3, cmapBytes: dual }))
    })
    expect((yield* dualFonts.table(font("Dual"))).advance(0x41)).toBe(777)
  }).pipe(Effect.provide(local)))

it.effect("bounds every read by its own table: a short or lying file is a FontError naming what does not read", () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "fontfiles-bounds-" })
    /** Why the file `data` does not read as a face. */
    const reason = (name: string, data: Uint8Array) =>
      Effect.gen(function*() {
        const file = path.join(dir, name)
        yield* fs.writeFile(file, data)
        const e = yield* Effect.flip(fonts({ F: file }))
        expect(e).toMatchObject({ _tag: "FontError", family: "F" })
        expect(String.startsWith(e.reason, `${file}: `)).toBe(true)
        return e.reason
      })
    const good = makeSfnt({})
    const view = (b: Uint8Array) => new DataView(b.buffer)
    /** `good` with one table's directory record changed: its offset or its length. */
    const lying = (table: number, field: "offset" | "length", value: number) => {
      const b = good.slice()
      view(b).setUint32(12 + table * 16 + (field === "offset" ? 8 : 12), value)
      return b
    }
    expect(yield* reason("short.ttf", good.subarray(0, 11))).toContain("too short")
    expect(yield* reason("dir.ttf", good.subarray(0, 12 + 3 * 16))).toContain("truncated table directory")
    expect(yield* reason("offset.ttf", lying(0, "offset", good.length - 2))).toContain("truncated font table")
    expect(yield* reason("length.ttf", lying(3, "length", 1 << 30))).toContain("truncated font table")
    // A head table whose own length stops short of unitsPerEm, though the file goes on past it.
    expect(yield* reason("head.ttf", makeSfnt({ headBytes: new Uint8Array(18) }))).toContain("truncated head table")
    // A cmap directory that names more subtables than the table holds.
    const cmapDir = new Uint8Array(4)
    view(cmapDir).setUint16(2, 5)
    expect(yield* reason("cmap-dir.ttf", makeSfnt({ cmapBytes: cmapDir }))).toContain("truncated cmap directory")
    /** A cmap of one Unicode subtable of `format` at offset 12, `body` long. */
    const cmapOf = (format: number, body: number, fill: (v: DataView) => void = () => {}) => {
      const b = new Uint8Array(12 + body)
      const v = view(b)
      v.setUint16(2, 1)
      v.setUint16(4, 3)
      v.setUint16(6, 10)
      v.setUint32(8, 12)
      v.setUint16(12, format)
      fill(v)
      return b
    }
    // Format 12: a header cut by the table's end, then more groups than the table holds.
    expect(yield* reason("c12-head.ttf", makeSfnt({ cmapBytes: cmapOf(12, 8) }))).toContain(
      "truncated cmap format 12 header"
    )
    expect(
      yield* reason("c12-groups.ttf", makeSfnt({ cmapBytes: cmapOf(12, 16, (v) => v.setUint32(12 + 12, 0xffffff)) }))
    ).toContain("truncated cmap format 12 table")
    // Format 4: more segments than the table holds, and an idRangeOffset that points past the table.
    expect(
      yield* reason("c4-segs.ttf", makeSfnt({ cmapBytes: cmapOf(4, 16, (v) => v.setUint16(12 + 6, 40)) }))
    ).toContain("truncated cmap format 4 table")
    const pastEnd = cmapOf(4, 24, (v) => {
      v.setUint16(12 + 6, 2) // one segment
      v.setUint16(12 + 14, 0x41) // endCode
      v.setUint16(12 + 18, 0x41) // startCode
      v.setUint16(12 + 22, 200) // idRangeOffset, far past the table
    })
    expect(yield* reason("c4-range.ttf", makeSfnt({ cmapBytes: pastEnd }))).toContain(
      "truncated cmap format 4 glyphIdArray"
    )
  }).pipe(Effect.provide(local)))

it.effect("reads a family of several files: each weight and slant from the file that says it is the nearest", () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "fontfiles-family-" })
    /** A face whose every character is `advance` thousandths of an em wide. */
    const write = (name: string, advance: number, weight: number, italic = false) => {
      const hmtxBytes = new Uint8Array(4)
      new DataView(hmtxBytes.buffer).setUint16(0, advance)
      const file = path.join(dir, name)
      return Effect.as(fs.writeFile(file, makeSfnt({ numHMetrics: 1, hmtxBytes, weight, italic })), file)
    }
    const family = yield* fonts({
      Brand: [
        yield* write("bold.ttf", 700, 700),
        yield* write("regular.ttf", 400, 400),
        yield* write("medium.ttf", 500, 500),
        yield* write("italic.ttf", 440, 400, true)
      ]
    })
    const measure = Text.fromTables(new Map([["Brand", yield* family.table({ family: "Brand", size: 10 })]]))
    /** The width of ten characters at 10 px: a tenth of a face's own number. */
    const wide = (cut: Partial<Text.Font>) =>
      measure({ text: "aaaaaaaaaa", font: { family: "Brand", size: 10, ...cut } }).width
    expect(wide({})).toBeCloseTo(40)
    expect(wide({ weight: 700 })).toBeCloseTo(70)
    expect(wide({ style: "italic" })).toBeCloseTo(44)
    // As CSS picks them: 450 looks to 500 first, 300 to what is lighter and then heavier, 600 to what is heavier.
    expect(wide({ weight: 450 })).toBeCloseTo(50)
    expect(wide({ weight: 300 })).toBeCloseTo(40)
    expect(wide({ weight: 600 })).toBeCloseTo(70)
    // The only italic there is, also at a weight it has not.
    expect(wide({ weight: 700, style: "italic" })).toBeCloseTo(44)
    // And the file each is drawn from is the one it is measured with.
    const src = (cut: Partial<Text.Font>) =>
      Effect.map(family.inline({ family: "Brand", size: 10, ...cut }), (f) => f.src)
    expect(yield* src({ weight: 600 })).toBe(yield* src({ weight: 700 }))
    expect(yield* src({ weight: 700 })).not.toBe(yield* src({}))
  }).pipe(Effect.provide(local)))

/** A font whose every character is `thousandths` of an em wide. */
const even = (thousandths: number): Uint8Array => {
  const hmtxBytes = new Uint8Array(4)
  new DataView(hmtxBytes.buffer).setUint16(0, thousandths)
  return makeSfnt({ numHMetrics: 1, hmtxBytes })
}

it.effect("measures in its own faces whatever other measure the same build makes", () => {
  const two = FontFiles.layerBytes({ Two: even(700) })
  const font = { family: "Two", size: 10 }
  const wide = Effect.gen(function*() {
    return (yield* (yield* Text.TextMetrics).prepare([font]))({ text: "aaaaaaaaaa", font }).width
  })
  return Effect.gen(function*() {
    // Ten characters of 7 px, beside other files and beside the bundled face's own measure.
    expect(yield* Effect.provide(wide, Layer.merge(FontFiles.layerBytes({ One: even(400) }), two))).toBeCloseTo(70)
    const bundled = Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin))
    expect(yield* Effect.provide(wide, Layer.merge(bundled, two))).toBeCloseTo(70)
  })
})

it.effect("reads the faces from bytes with no file system, and measures text in them over a preset's own measure", () => {
  const face = even(400)
  const brand = FontFiles.layerBytes({ Brand: face })
  return Effect.gen(function*() {
    const font = { family: "Brand", size: 10 }
    const measure = yield* (yield* Text.TextMetrics).prepare([font])
    expect(measure({ text: "aaaaaaaaaa", font }).width).toBeCloseTo(40)
    const inlined = yield* (yield* Text.Fonts).inline(font)
    expect(inlined.src).toBe(`data:font/ttf;base64,${Base64.encode(face)}`)
    // Bytes that are no font say so of their family, with no file to name.
    const none = yield* Effect.flip(Effect.provide(Text.Fonts, FontFiles.layerBytes({ Brand: new Uint8Array(40) })))
    expect(none.reason).toMatch(/^not a TrueType/)
  }).pipe(Effect.provide(Layer.merge(Layers.headless, brand)))
})
