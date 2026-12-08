/**
 * Pictures: which addresses an image may load, where its picture sits in its box, how the writers draw it (or a
 * dashed placeholder), what lint and motion make of it, and `Assets`: pictures from memory or files, inlined into a
 * standalone SVG and handed to the rasterizer as bytes beside the SVG.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Assets from "effect-diagram/Assets"
import * as Look from "effect-diagram/Look"
import * as Motion from "effect-diagram/Motion"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Path from "effect/Path"
import * as fs from "node:fs"
import * as os from "node:os"
import * as nodePath from "node:path"
import { rasterizer, sizeOf } from "./host.ts"

const image = (over: Partial<Omit<Scene.Image, "_tag">> = {}): Scene.Image => ({
  _tag: "Image",
  id: "photo",
  role: "node",
  x: 10,
  y: 20,
  width: 100,
  height: 100,
  href: "https://example.test/cat.png",
  ...over
})
const sceneOf = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene =>
  Scene.repaint({ ...Scene.empty(200, 160), type: "test", title: "t", description: "d", marks }, Look.standard)
const box = { x: 10, y: 20, width: 100, height: 100 }

/** Bytes that open as `kind` would, with a size in the header: enough to sniff and probe, not to draw. */
const header = (
  kind: "png" | "gif" | "jpeg" | "webp" | "webp-lossless" | "webp-lossy" | "avif",
  w: number,
  h: number
) => {
  const b = new Uint8Array(64)
  const v = new DataView(b.buffer)
  const put = (at: number, s: string) => b.set(new TextEncoder().encode(s), at)
  if (kind === "png") {
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
    put(12, "IHDR")
    v.setUint32(16, w)
    v.setUint32(20, h)
  } else if (kind === "gif") {
    put(0, "GIF89a")
    v.setUint16(6, w, true)
    v.setUint16(8, h, true)
  } else if (kind === "jpeg") {
    b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8])
    v.setUint16(13, h)
    v.setUint16(15, w)
  } else if (kind === "avif") {
    put(4, "ftypavif")
    put(24, "ispe")
    v.setUint32(32, w)
    v.setUint32(36, h)
  } else {
    put(0, "RIFF")
    put(8, "WEBP")
    if (kind === "webp") {
      put(12, "VP8X")
      v.setUint32(24, (w - 1) | ((h - 1) << 24), true)
      b.set([(h - 1) & 0xff, ((h - 1) >> 8) & 0xff, (h - 1) >> 16], 27)
    } else if (kind === "webp-lossless") {
      put(12, "VP8L")
      v.setUint32(21, (w - 1) | ((h - 1) << 14), true)
    } else {
      put(12, "VP8 ")
      v.setUint16(26, w, true)
      v.setUint16(28, h, true)
    }
  }
  return b
}

/** resvg in the test itself: a picture drawn from SVG, and the pixels of a PNG read back. */
const resvg = Effect.promise(async () => {
  const wasm = await import("@resvg/resvg-wasm")
  const file = fs.readFileSync(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))
  await wasm.initWasm(file).catch((e: unknown) => {
    if (!String(e).includes("Already initialized")) throw e
  })
  return wasm
})
/** A 40 × 20 picture, red on its left half and blue on its right. */
const halves = Effect.map(resvg, (r) =>
  new r.Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#f00"/><rect x="20" width="20" height="20" fill="#00f"/></svg>`
  ).render().asPng())
/** A PNG's pixel at x, y as "r,g,b,a". */
const pixels = (png: Uint8Array) =>
  Effect.map(resvg, (r) => {
    const [w, h] = sizeOf(png)
    const drawn = new r.Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:image/png;base64,${
        Base64.encode(png)
      }"/></svg>`
    ).render()
    return (x: number, y: number) => Array.from(drawn.pixels.slice((y * w + x) * 4, (y * w + x) * 4 + 4)).join(",")
  })

/** Warnings an effect logs, kept from the console. */
const warned = <A, E, R>(f: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    const keep = Logger.layer([Logger.make((o) => void seen.push(globalThis.String(o.message)))])
    const out = yield* Effect.provide(f, keep)
    return [out, seen] as const
  })

describe("Scene.safeImageHref", () => {
  it("passes web addresses, relative paths, asset ids and raster data", () => {
    for (
      const href of [
        "https://example.test/a.png",
        "HTTP://example.test/a.jpg?w=2&h=3",
        "photos/cat.png",
        "./a.png",
        "../a.png",
        "/a.png",
        "asset:logo",
        "asset:logos/acme.png",
        "data:image/png;base64,iVBORw0KGgo=",
        "DATA:IMAGE/AVIF;BASE64,AAAA"
      ]
    ) expect(Scene.safeImageHref(href)).toBe(href)
  })

  it("refuses SVG data, other schemes, protocol-relative addresses and unsafe characters", () => {
    for (
      const href of [
        "",
        "data:image/svg+xml;base64,PHN2Zy8+",
        "data:image/svg+xml,<svg/>",
        "data:text/html;base64,PGI+",
        "data:image/png;base64,",
        "data:image/png;base64,a b",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "blob:https://example.test/1",
        "https://",
        "//evil.test/a.png",
        "asset:",
        "a b.png",
        "a\u0000.png",
        "a\n.png",
        "https://example.test/\"onload=x",
        "a\\b.png",
        "https://example.test/a .png"
      ]
    ) expect(Scene.safeImageHref(href)).toBeUndefined()
  })
})

describe("Scene.placeImage", () => {
  it("leaves the crop to the writer when the picture's size is unknown, its focus to the nearest third", () => {
    expect(Scene.placeImage(image())).toEqual({ rect: box, aspect: "xMidYMid slice", clip: undefined })
    expect(Scene.placeImage(image({ fit: "contain", focus: [0, 1] })).aspect).toBe("xMinYMax meet")
    expect(Scene.placeImage(image({ fit: "fill", natural: { width: 400, height: 200 } })).aspect).toBe("none")
  })

  it("places a picture of known size exactly, as object-fit and object-position do", () => {
    const natural = { width: 400, height: 200 }
    expect(Scene.placeImage(image({ natural }))).toEqual({
      rect: { x: -40, y: 20, width: 200, height: 100 },
      aspect: "none",
      clip: { box, radius: 0 }
    })
    expect([0, 1].map((u) => Scene.placeImage(image({ natural, focus: [u, 0.5] })).rect.x)).toEqual([10, -90])
    expect(Scene.placeImage(image({ natural, fit: "contain" }))).toEqual({
      rect: { x: 10, y: 45, width: 100, height: 50 },
      aspect: "none",
      clip: undefined
    })
  })

  it("rounds corners no further than half the box", () => {
    expect(Scene.placeImage(image({ radius: 80 })).clip).toEqual({ box, radius: 50 })
  })
})

describe("Svg.write", () => {
  it("writes an image placed, labelled and escaped", () => {
    const svg = Svg.write(sceneOf(image({ href: "https://example.test/a.png?w=1&h=2", alt: "A cat" })), {
      idPrefix: "p-"
    })
    expect(svg).toContain(
      `<image x="10" y="20" width="100" height="100" href="https://example.test/a.png?w=1&#38;h=2" preserveAspectRatio="xMidYMid slice" aria-label="A cat" id="p-photo" data-mark="photo"/>`
    )
  })

  it("cuts a picture of known size to its box with a clip path named for the mark", () => {
    const svg = Svg.write(sceneOf(image({ natural: { width: 400, height: 200 }, radius: 8 })), { idPrefix: "p-" })
    expect(svg).toContain(
      `<clipPath id="p-photo:clip"><rect x="10" y="20" width="100" height="100" rx="8"/></clipPath>`
    )
    expect(svg).toContain(
      `<image x="-40" y="20" width="200" height="100" href="https://example.test/cat.png" preserveAspectRatio="none" id="p-photo" data-mark="photo" clip-path="url(#p-photo:clip)"/>`
    )
  })

  it("draws a dashed placeholder for a refused address, and for an asset with no service", () => {
    for (const href of ["javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+", "asset:logo"]) {
      const svg = Svg.write(sceneOf(image({ href, radius: 6 })), { idPrefix: "p-" })
      expect(svg).not.toContain("<image")
      expect(svg).not.toContain(href)
      expect(svg).toMatch(
        /<rect x="10" y="20" width="100" height="100" rx="6" id="p-photo" data-mark="photo" class="ed-s-text" fill="none" stroke-width="1" stroke-dasharray="4 4" opacity="0.5"\/>/
      )
    }
  })

  it("writes the address the images option gives, if it is safe", () => {
    const images = (href: string) => (href === "asset:logo" ? "https://cdn.test/logo.png" : "javascript:alert(1)")
    const svg = Svg.write(sceneOf(image({ href: "asset:logo" }), image({ id: "bad", href: "asset:bad" })), { images })
    expect(svg.match(/<image [^>]*>/g)).toEqual([expect.stringContaining(`href="https://cdn.test/logo.png"`)])
    expect(svg).not.toContain("javascript")
  })
})

describe("Scene.lint", () => {
  it("reports an image whose address no writer loads, not one an Assets service may resolve", () => {
    const codes = (href: string) => Scene.lint(sceneOf(image({ href }))).map((p) => p.code)
    expect(codes("javascript:alert(1)")).toContain("missing-image")
    expect(codes("asset:logo")).not.toContain("missing-image")
    expect(codes("https://example.test/a.png")).not.toContain("missing-image")
  })

  it("leaves words over a picture out of contrast, whose ground it cannot know, but not words on a card over it", () => {
    const words: Scene.Mark = {
      _tag: "Text",
      id: "caption",
      role: "label",
      x: 60,
      y: 70,
      lines: ["Cat"],
      widths: [24],
      font: { family: "Geist", size: 14 },
      anchor: "middle",
      paint: { fill: "#ffffff" }
    }
    const card: Scene.Mark = { _tag: "Rect", id: "card", role: "node", ...box, paint: { fill: "#ffffff" } }
    const low = (...marks: ReadonlyArray<Scene.Mark>) =>
      Scene.lint(sceneOf(...marks)).filter((p) => p.code === "low-contrast").length
    expect([low(words), low(image(), words), low(image(), card, words)]).toEqual([1, 0, 2])
  })
})

describe("Motion", () => {
  const halfway = (to: Scene.Image) =>
    Motion.between(sceneOf(image()), sceneOf(to), { duration: 100, easing: "linear" }).at(50).marks

  it("moves a picture between two boxes and pans its focus", () => {
    expect(halfway(image({ x: 50, width: 60, focus: [1, 0.5] }))).toEqual([
      expect.objectContaining({ _tag: "Image", x: 30, width: 80, focus: [0.75, 0.5] })
    ])
  })

  it("cross-fades to another picture", () => {
    const marks = halfway(image({ href: "https://example.test/dog.png" }))
    expect(marks.map((m) => [m.id, m._tag === "Image" ? m.href : "", m.paint?.opacity])).toEqual([
      ["photo~from", "https://example.test/cat.png", 0.5],
      ["photo", "https://example.test/dog.png", 0.5]
    ])
  })
})

describe("Assets", () => {
  it("names a picture's kind and reads its size from its header", () => {
    const kinds = ["png", "gif", "jpeg", "webp", "webp-lossless", "webp-lossy", "avif"] as const
    expect(kinds.map((k) => [Assets.mimeOf(header(k, 300, 150)), Assets.sizeOf(header(k, 300, 150))])).toEqual(
      kinds.map((k) => [`image/${k.replace(/-.*/, "")}`, { width: 300, height: 150 }])
    )
    expect(Assets.mimeOf(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg"/>`))).toBeUndefined()
  })

  it.effect("serves pictures from memory, data URLs decoded, and refuses what is not one", () =>
    Effect.gen(function*() {
      const assets = yield* Assets.Assets
      const png = header("png", 300, 150)
      expect(yield* assets.resolve("asset:logo")).toEqual({ bytes: png, mime: "image/png" })
      expect(yield* assets.probe(`data:image/gif;base64,${Base64.encode(header("gif", 3, 2))}`)).toEqual({
        width: 3,
        height: 2
      })
      const failed = (href: string) => Effect.map(Effect.flip(assets.resolve(href)), (e) => e.reason)
      expect(yield* failed("asset:none")).toContain("no picture has this address")
      expect(yield* failed("asset:svg")).toContain("not a PNG, JPEG, WebP, GIF or AVIF picture")
      expect(yield* failed("javascript:alert(1)")).toContain("the address is refused")
    }).pipe(Effect.provide(Assets.layerMemory({
      "asset:logo": header("png", 300, 150),
      "asset:svg": new TextEncoder().encode("<svg/>")
    }))))

  it.effect("reads files under its folder once each, never outside it or from the web", () => {
    const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "ed-assets-"))
    fs.mkdirSync(nodePath.join(dir, "art"))
    fs.writeFileSync(nodePath.join(dir, "art", "a cat.png"), header("png", 30, 20))
    fs.writeFileSync(nodePath.join(dir, "..", nodePath.basename(dir) + "-secret.png"), header("png", 1, 1))
    fs.symlinkSync(nodePath.join(dir, "..", nodePath.basename(dir) + "-secret.png"), nodePath.join(dir, "out.png"))
    const reads: Array<string> = []
    const files = FileSystem.layerNoop({
      readFile: (file) => Effect.sync(() => (reads.push(file), new Uint8Array(fs.readFileSync(file)))),
      realPath: (file) => Effect.sync(() => fs.realpathSync(file))
    })
    return Effect.gen(function*() {
      const assets = yield* Assets.Assets
      const size = (href: string) =>
        Effect.match(assets.probe(href), { onFailure: (e): Assets.Size | string => e.reason, onSuccess: (s) => s })
      expect(yield* size("asset:art/a%20cat.png")).toEqual({ width: 30, height: 20 })
      expect(yield* size("art/a%20cat.png?v=2")).toEqual({ width: 30, height: 20 })
      expect(yield* size(`../${nodePath.basename(dir)}-secret.png`)).toContain("it leaves the assets folder")
      expect(yield* size("out.png")).toContain("it links outside the assets folder")
      expect(yield* size("https://example.test/a.png")).toContain("reads files, not web addresses")
      yield* size("asset:art/a%20cat.png")
      expect(reads.filter((f) => f.endsWith("a cat.png"))).toHaveLength(2)
    }).pipe(Effect.provide(Assets.layerFiles(dir).pipe(Layer.provide(Layer.merge(files, Path.layer)))))
  })
})

describe("Svg.writeSelfContained", () => {
  it.effect("inlines pictures through Assets, and draws a placeholder, with a warning, where none resolves", () =>
    Effect.gen(function*() {
      const png = header("png", 300, 150)
      const scene = sceneOf(image({ href: "asset:logo" }), image({ id: "web", href: "https://example.test/a.png" }))
      const [svg, warnings] = yield* warned(
        Svg.writeSelfContained(scene).pipe(Effect.provide(Assets.layerMemory({ "asset:logo": png })))
      )
      expect(svg.match(/<image [^>]*>/g)).toEqual([
        expect.stringContaining(`href="data:image/png;base64,${Base64.encode(png)}"`)
      ])
      expect(warnings).toEqual([expect.stringContaining("missing-image: https://example.test/a.png")])
      const data = `data:image/png;base64,${Base64.encode(header("png", 3, 2))}`
      const [alone, none] = yield* warned(Svg.writeSelfContained(sceneOf(image({ href: data }))))
      expect([alone.includes(`href="${data}"`), none]).toEqual([true, []])
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})

describe("Png.write", () => {
  it.effect("hands the rasterizer each picture's bytes beside the SVG, named by a reserved address", () =>
    Effect.gen(function*() {
      const seen: Array<[string, ReadonlyMap<string, Uint8Array> | undefined]> = []
      const fake = Layer.succeed(Png.Rasterizer, {
        rasterize: (svg, o) => Effect.sync(() => (seen.push([svg, o.images]), new Uint8Array()))
      })
      const data = `data:image/png;base64,${Base64.encode(header("png", 3, 2))}`
      yield* Png.write(sceneOf(image({ href: data }), image({ id: "b", href: data }))).pipe(Effect.provide(fake))
      const [svg, images] = seen[0] ?? ["", undefined]
      expect(svg).not.toContain("base64,")
      expect(svg.match(/href="[^"]*"/g)).toEqual([
        `href="https://effect-diagram.invalid/0"`,
        `href="https://effect-diagram.invalid/0"`
      ])
      expect([...(images ?? new Map()).keys()]).toEqual(["https://effect-diagram.invalid/0"])
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))

  it.effect("draws the picture through resvg, cropped to its box", () =>
    Effect.gen(function*() {
      const picture = yield* halves
      const scene = (fit: Scene.ImageFit, focus?: readonly [number, number]) =>
        ({
          ...sceneOf(image({ href: "asset:halves", x: 0, y: 0, width: 40, height: 40, fit, focus })),
          width: 40,
          height: 40
        }) satisfies Scene.Scene
      const at = (fit: Scene.ImageFit, focus?: readonly [number, number]) =>
        Effect.flatMap(Png.write(scene(fit, focus), { scale: 1 }), pixels).pipe(
          Effect.provide(Assets.layerMemory({ "asset:halves": picture }))
        )
      const fill = yield* at("fill")
      expect([fill(10, 20), fill(30, 20)]).toEqual(["255,0,0,255", "0,0,255,255"])
      const left = yield* at("cover", [0, 0.5])
      expect([left(10, 20), left(30, 20)]).toEqual(["255,0,0,255", "255,0,0,255"])
      const right = yield* at("cover", [1, 0.5])
      expect([right(10, 20), right(30, 20)]).toEqual(["0,0,255,255", "0,0,255,255"])
    }).pipe(Effect.provide(Layer.merge(rasterizer, Text.layerFontsBuiltin))))
})
