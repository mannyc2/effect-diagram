/**
 * What `Png.write` hands its rasterizer (one of the tests' own): the SVG on its background, the scale, each face and
 * picture once, as bytes; what it refuses; and why it failed.
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import { pngOf } from "./pictures.ts"
import { imagesIn, studio } from "./studio.ts"
import { read, rect, sceneOf, tagged, text } from "./svgText.ts"

const written = (scene: Scene.Scene, options?: Png.WriteOptions) => {
  const by = studio()
  return Effect.map(
    Png.write(scene, options).pipe(Effect.provide([by.layer, Text.layerFontsBuiltin])),
    (png) => ({ png, svg: by.rasterized[0]?.svg ?? "", options: by.rasterized[0]?.options, calls: by.calls })
  )
}

/** The colour behind the marks: the one box as large as the drawing. */
const behind = (svg: string) =>
  Array.map(
    Array.filter(tagged(read(svg), "rect"), (r) => r.attributes["width"] === "100%"),
    (r) => r.attributes["fill"]
  )

/** A look whose canvas is `light`, and `dark` in the dark scheme when it has one. */
const lookOf = (light: string, dark?: string): Look.Look => ({
  ...Look.standard,
  light: { ...Look.standard.light, canvas: light },
  dark: dark === undefined ? undefined : { ...Look.standard.light, canvas: dark }
})

describe("the background Png.write lays a drawing on", () => {
  const both = { palette: { canvas: { light: "#123450", dark: "#054321" } } }
  const cases: ReadonlyArray<
    readonly [string, Partial<Scene.Scene>, Png.WriteOptions | undefined, ReadonlyArray<string>]
  > = [
    ["white, with no look and no canvas of the scene's own", {}, undefined, ["#fff"]],
    ["white in the dark scheme too", {}, { scheme: "dark" }, ["#fff"]],
    ["the scene's own canvas", both, undefined, ["#123450"]],
    ["the scene's own canvas in the dark scheme", both, { scheme: "dark" }, ["#054321"]],
    ["the scene's light canvas where it has no dark one", { palette: { canvas: { light: "#123450" } } }, {
      scheme: "dark"
    }, ["#123450"]],
    ["the look's canvas over the scene's", both, { look: lookOf("#a1b2c3", "#c3b2a1") }, ["#a1b2c3"]],
    ["the look's dark canvas in the dark scheme", both, { look: lookOf("#a1b2c3", "#c3b2a1"), scheme: "dark" }, [
      "#c3b2a1"
    ]],
    ["the light canvas of a look with no dark theme", both, { look: lookOf("#a1b2c3"), scheme: "dark" }, ["#a1b2c3"]],
    ["the canvas when asked for it by name", both, { background: "canvas" }, ["#123450"]],
    ["a colour given", both, { background: "#445566", look: lookOf("#a1b2c3") }, ["#445566"]],
    ["a colour of the scene's palette by name", { palette: { ink: { light: "#101112", dark: "#e1e2e3" } } }, {
      background: "ink",
      scheme: "dark"
    }, ["#e1e2e3"]],
    ["nothing, for a clear background", both, { background: "transparent" }, []],
    ["a canvas with an alpha", {}, { look: lookOf("rgb(255 255 255 / 0.9)") }, ["rgb(255 255 255 / 0.9)"]],
    ["white for a canvas that would leave its attribute", {}, { look: lookOf("red\" onload=\"x") }, ["#fff"]],
    ["white for a canvas that names an address", {}, { look: lookOf("url(//evil.example/x.svg)") }, ["#fff"]],
    ["white for a canvas whose brackets do not close", {}, { look: lookOf("rgb(1, 2") }, ["#fff"]]
  ]
  it.effect.each(cases)(
    "is %s",
    ([, over, options, expected]) =>
      Effect.map(written(sceneOf([], over), options), ({ svg }) => expect(behind(svg)).toEqual(expected))
  )
})

describe("Png.write", () => {
  it.effect("asks for twice the scene's size unless told, and gives back what the rasterizer drew", () =>
    Effect.gen(function*() {
      const plain = yield* written(sceneOf([]))
      expect(plain.options?.scale).toBe(2)
      expect(plain.png).toEqual(pngOf(400, 240))
      const scaled = yield* written(sceneOf([]), { scale: 1.5 })
      expect(scaled.options?.scale).toBe(1.5)
      expect(scaled.png).toEqual(pngOf(300, 180))
    }))

  it.effect("takes its options first too, for a pipe", () =>
    Effect.gen(function*() {
      const by = studio()
      const png = yield* Png.write({ scale: 3 })(sceneOf([])).pipe(
        Effect.provide([by.layer, Text.layerFontsBuiltin])
      )
      expect(png).toEqual(pngOf(600, 360))
    }))

  it.effect.each([0, -2, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses a scale of %s before it draws",
    (scale) =>
      Effect.gen(function*() {
        const by = studio()
        const why = yield* Effect.flip(
          Png.write(sceneOf([]), { scale }).pipe(Effect.provide([by.layer, Text.layerFontsBuiltin]))
        )
        expect(why).toBeInstanceOf(Png.PngError)
        expect(why.message).toBe(`scale must be a positive finite number, got ${scale}`)
        expect(by.calls).toEqual([])
      })
  )

  it.effect("writes colours as they are, in the scheme asked, and no face into the SVG", () =>
    Effect.gen(function*() {
      const scene = sceneOf([rect({ paint: { fill: "ink" } }), text()])
      for (const [scheme, ink] of [["light", "#101112"], ["dark", "#e1e2e3"]] as const) {
        const { svg } = yield* written(scene, { scheme })
        expect(svg, scheme).toContain(ink)
        expect(svg, scheme).not.toMatch(/var\(|@font-face/)
      }
    }))

  it.effect("hands over no pictures where the scene has none", () =>
    Effect.map(written(sceneOf([rect()])), ({ options }) => expect(options?.images).toBeUndefined()))

  it.effect("fails with what the rasterizer failed with, its cause kept", () =>
    Effect.gen(function*() {
      const cause = new Error("no memory")
      const broken = new Png.PngError({ reason: "the engine stopped", cause })
      const why = yield* Effect.flip(
        Png.write(sceneOf([])).pipe(Effect.provide([
          Layer.succeed(Png.Rasterizer, Png.Rasterizer.of({ rasterize: () => Effect.fail(broken) })),
          Text.layerFontsBuiltin
        ]))
      )
      expect(why).toBe(broken)
      expect(why.message).toBe("the engine stopped")
    }))
})

describe("the pictures Png.write hands over", () => {
  const image = (id: string, href: string): Scene.Image => ({
    _tag: "Image",
    id,
    role: "node",
    x: 5,
    y: 6,
    width: 30,
    height: 20,
    href
  })

  it.effect("are each read once, and named in the SVG by an address nothing fetches", () =>
    Effect.gen(function*() {
      const asked: Array<string> = []
      const files: Record<string, Uint8Array> = { "asset:cat": pngOf(31, 17), "asset:dog": pngOf(8, 40) }
      const assets = Layer.succeed(
        Assets.Assets,
        Assets.Assets.of({
          resolve: (href) =>
            Effect.suspend(() => {
              asked.push(href)
              const bytes = files[href]
              return bytes === undefined
                ? Effect.fail(new Assets.AssetError({ href, reason: "not here" }))
                : Effect.succeed({ bytes, mime: "image/png" as const })
            }),
          probe: () => Effect.die("no size is asked for")
        })
      )
      const marks = [
        image("a", "asset:cat"),
        image("b", "asset:dog"),
        image("c", "asset:cat"),
        image("d", "asset:gone")
      ]
      const { options, svg } = yield* written(sceneOf(marks)).pipe(Effect.provide(assets))
      expect(Array.sort(asked, Order.String)).toEqual(["asset:cat", "asset:dog", "asset:gone"])
      // The address of each picture in the SVG leads to that picture's bytes; the one not found is no picture at all.
      expect(Array.map(imagesIn(svg), (i) => options?.images?.get(i.attributes["href"] ?? ""))).toEqual([
        files["asset:cat"],
        files["asset:dog"],
        files["asset:cat"]
      ])
      expect([...(options?.images?.keys() ?? [])]).toEqual([
        "https://effect-diagram.invalid/0",
        "https://effect-diagram.invalid/1"
      ])
    }))

  it.effect("are read from data URLs with no Assets", () =>
    Effect.gen(function*() {
      const bytes = pngOf(31, 17)
      const { options, svg } = yield* written(sceneOf([image("a", `data:image/png;base64,${Base64.encode(bytes)}`)]))
      expect([...(options?.images?.values() ?? [])]).toEqual([bytes])
      expect(svg).not.toContain("data:image")
    }))
})

describe("the faces Png.write hands over", () => {
  /** The font files of the tests' own: `inlined` notes each face asked for. */
  const fonts = (sources: Record<string, string>) => {
    const inlined: Array<string> = []
    const layer = Layer.succeed(
      Text.Fonts,
      Text.Fonts.of({
        table: () => Effect.succeed(Text.builtin),
        inline: (font) =>
          Effect.sync(() => {
            const key = `${font.family} ${font.weight ?? 400} ${font.style ?? "normal"}`
            inlined.push(key)
            return { ...font, src: sources[key] }
          })
      })
    )
    return { inlined, layer }
  }
  const words = (id: string, font: Omit<Text.Font, "size">): Scene.Text => text({ id, font: { size: 10, ...font } })
  /** "T1RUTw==" is `OTTO`, "AAEAAA==" the four bytes a TrueType file starts with. */
  const OTTO = new Uint8Array([79, 84, 84, 79])
  const TRUE = new Uint8Array([0, 1, 0, 0])

  it.effect("are each face its text names, once, whatever its size, in the kinds resvg reads", () =>
    Effect.gen(function*() {
      const { inlined, layer } = fonts({
        "Inter 400 normal": "data:font/ttf;base64,AAEAAA==",
        "Inter 700 normal": "DATA:Font/OTF;base64,T1RUTw==",
        "Inter 400 italic": "data:font/woff2;base64,d09GMg==",
        "Odd 400 normal": "https://example.test/odd.ttf"
      })
      const scene = sceneOf([
        words("a", { family: "Inter" }),
        text({ id: "larger", font: { family: "Inter", size: 22 } }),
        words("b", { family: "Inter", weight: 700 }),
        words("c", { family: "Inter", style: "italic" }),
        words("d", { family: "Odd" }),
        words("e", { family: "Unknown" }),
        words("f", { family: "Inter", weight: 400, style: "normal" })
      ])
      expect(yield* Png.faces(scene).pipe(Effect.provide(layer))).toEqual([TRUE, OTTO])
      expect(inlined).toEqual([
        "Inter 400 normal",
        "Inter 700 normal",
        "Inter 400 italic",
        "Odd 400 normal",
        "Unknown 400 normal"
      ])
      const by = studio()
      yield* Png.write(scene).pipe(Effect.provide([by.layer, layer]))
      expect(by.rasterized[0]?.options.fonts).toEqual([TRUE, OTTO])
    }))

  it.effect("are one file where two faces share it", () =>
    Effect.gen(function*() {
      const src = "data:font/sfnt;base64,AAEAAA=="
      const { layer } = fonts({ "Inter 400 normal": src, "Inter 500 normal": src })
      const scene = sceneOf([words("a", { family: "Inter" }), words("b", { family: "Inter", weight: 500 })])
      expect(yield* Png.faces(scene).pipe(Effect.provide(layer))).toEqual([TRUE])
    }))

  it.effect("are none for a drawing without words", () =>
    Effect.gen(function*() {
      const { inlined, layer } = fonts({})
      expect(yield* Png.faces(sceneOf([rect()])).pipe(Effect.provide(layer))).toEqual([])
      expect(inlined).toEqual([])
    }))
})

describe("Png.literalSvg", () => {
  it("is what Png.write hands over, its pictures by the address the caller names them", () => {
    const picture: Scene.Image = {
      _tag: "Image",
      id: "p",
      role: "node",
      x: 5,
      y: 6,
      width: 30,
      height: 20,
      href: "asset:cat"
    }
    const asked: Array<string> = []
    const svg = Png.literalSvg(sceneOf([picture]), { background: "#445566" }, (href) => {
      asked.push(href)
      return "https://pictures.test/1"
    })
    expect(new Set(asked)).toEqual(new Set(["asset:cat"]))
    expect(Array.map(imagesIn(svg), (i) => i.attributes["href"])).toEqual(["https://pictures.test/1"])
    expect(behind(svg)).toEqual(["#445566"])
  })

  it.each([[undefined, "#101112"], [{ scheme: "dark" }, "#e1e2e3"]] as const)(
    "writes no colour as a variable, its options %o",
    (options, ink) => {
      const svg = Png.literalSvg(sceneOf([rect({ paint: { fill: "ink" } })]), options, () => undefined)
      expect(svg).toContain(ink)
      expect(svg).not.toContain("var(")
    }
  )

  it("leaves out a mark drawn at no opacity, and that alone", () => {
    const svg = Png.literalSvg(
      sceneOf([rect({ id: "gone", paint: { opacity: 0 } }), rect({ id: "faint", paint: { opacity: 0.1 } }), rect()]),
      undefined,
      () => undefined
    )
    const ids = Array.map(tagged(read(svg), "rect"), (r) => r.attributes["data-mark"])
    expect(Array.filter(ids, (id) => id !== undefined)).toEqual(["faint", "box"])
  })
})
