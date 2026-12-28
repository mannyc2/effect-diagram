/** A picture as `Svg.write` draws it: placed, cut, named for a reader, or its box in a dashed line where none loads. */
import * as Assets from "@effect-diagram/render/Assets"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Logger from "effect/Logger"
import { pngOf } from "./pictures.ts"
import { colourOf, drawn, inside, named, read, rect, sceneOf, writtenMark } from "./svgText.ts"

/** A picture's box, 90 × 60 at (10, 20). */
const image = (over: Partial<Omit<Scene.Image, "_tag">> = {}): Scene.Image => ({
  _tag: "Image",
  id: "photo",
  role: "node",
  x: 10,
  y: 20,
  width: 90,
  height: 60,
  href: "https://example.test/cat.png",
  ...over
})

describe("a picture", () => {
  const placed = (over: Partial<Omit<Scene.Image, "_tag">>) => {
    const { own, root } = writtenMark(image(over))
    const { height, preserveAspectRatio, width, x, y } = own.attributes
    const cut = named(root, own, "clip-path")
    return {
      tag: own.name,
      at: [x, y, width, height],
      aspect: preserveAspectRatio,
      cut: cut === undefined ? undefined : Array.map(inside(cut), (n) => n.attributes)
    }
  }

  it("of a size not known fills its box, how it keeps its shape left to the reader", () => {
    const at = ["10", "20", "90", "60"]
    expect(placed({})).toEqual({ tag: "image", at, aspect: "xMidYMid slice", cut: undefined })
    expect(placed({ fit: "contain", focus: [0, 1] }).aspect).toBe("xMinYMax meet")
    // The middle, all of it inside, is what SVG does unless told.
    expect(placed({ fit: "contain" }).aspect).toBeUndefined()
    expect(placed({ fit: "fill" }).aspect).toBe("none")
  })

  it("of a known size is as large as covers its box, and cut to that", () => {
    // 400 × 200 at 0.3 is 120 × 60: 30 px too wide, 15 of them on the left.
    expect(placed({ natural: { width: 400, height: 200 }, radius: 8 })).toEqual({
      tag: "image",
      at: ["-5", "20", "120", "60"],
      aspect: "none",
      cut: [{ x: "10", y: "20", width: "90", height: "60", rx: "8" }]
    })
  })

  it("of a known size that is contained stands inside its box, uncut", () => {
    // 400 × 200 at 0.225 is 90 × 45: 15 px too low, half of them above.
    expect(placed({ natural: { width: 400, height: 200 }, fit: "contain" })).toEqual({
      tag: "image",
      at: ["10", "27.5", "90", "45"],
      aspect: "none",
      cut: undefined
    })
  })

  it("is named by what it shows, and takes no colour of its own", () => {
    const { own, root } = writtenMark(
      image({ alt: "A cat & a \"dog\"", paint: { fill: "ink", stroke: "ink", opacity: 0.4 } })
    )
    expect([own.attributes["aria-label"], own.attributes["opacity"], own.attributes["stroke-width"]]).toEqual(
      ["A cat & a \"dog\"", "0.4", undefined]
    )
    expect([colourOf(root, own, "fill"), colourOf(root, own, "stroke")]).toEqual([undefined, undefined])
    expect(writtenMark(image()).own.attributes["aria-label"]).toBeUndefined()
  })
})

describe("a picture's address", () => {
  const hrefOf = (href: string, images?: Svg.Options["images"]) => {
    const { own } = writtenMark(image({ href }), {}, { images })
    return own.name === "image" ? own.attributes["href"] : own.name
  }

  it("is written as it is where it is safe", () => {
    for (const href of ["https://example.test/a.png?w=1&h=2", "art/a.png", "data:image/png;base64,iVBORw0KGgo="]) {
      expect(hrefOf(href)).toBe(href)
    }
  })

  for (
    const href of [
      "javascript:alert(1)",
      "data:image/svg+xml;base64,PHN2Zy8+",
      "asset:logo",
      "ASSET:logo",
      "//evil.test/a.png"
    ]
  ) {
    it(`is not written for ${href}: a box is drawn`, () => {
      expect(hrefOf(href)).toBe("rect")
      expect(Svg.write(sceneOf([image({ href })]))).not.toContain(href)
    })
  }

  it("is the one the page gives for it, if that is safe", () => {
    const images = (href: string) =>
      ({ "asset:logo": "https://cdn.test/logo.png", "asset:bad": "javascript:alert(1)", "asset:loop": "asset:logo" })[
        href
      ]
    expect(
      Array.map(
        ["asset:logo", "asset:bad", "asset:loop", "https://example.test/none.png"],
        (href) => hrefOf(href, images)
      )
    )
      .toEqual(["https://cdn.test/logo.png", "rect", "rect", "rect"])
  })
})

describe("a picture that does not load", () => {
  const missing = (over: Partial<Omit<Scene.Image, "_tag">>, palette: Scene.Scene["palette"] = {}) => {
    const { own, root } = writtenMark(image({ href: "asset:logo", ...over }), { palette })
    return {
      opacity: own.attributes["opacity"],
      own: own.attributes,
      stroke: colourOf(root, own, "stroke"),
      fill: colourOf(root, own, "fill")
    }
  }

  it("is its box in a dashed line, half as clear as the picture was to be", () => {
    expect(missing({ radius: 6 })).toMatchObject({
      own: {
        x: "10",
        y: "20",
        width: "90",
        height: "60",
        rx: "6",
        "stroke-width": "1",
        "stroke-dasharray": "4 4"
      },
      opacity: "0.5",
      fill: "none"
    })
    expect(missing({ paint: { opacity: 0.6 } }).opacity).toBe("0.3")
  })

  it("takes the quietest line the palette has, or the page's own ink", () => {
    const border = { light: "#111" }
    const text2 = { light: "#222" }
    const text = { light: "#333" }
    expect(missing({}, { text, text2, border }).stroke).toBe("var(--ed-border)")
    expect(missing({}, { text, text2 }).stroke).toBe("var(--ed-text2)")
    expect(missing({}, { text }).stroke).toBe("var(--ed-text)")
    expect(missing({}).stroke).toBe("currentColor")
  })
})

describe("Svg.writeSelfContained", () => {
  /** What a scene is written as, and the warnings that came with it. */
  const alone = (scene: Scene.Scene) =>
    Effect.gen(function*() {
      const warnings: Array<string> = []
      const kept = Logger.layer([Logger.make((o) => void warnings.push(globalThis.String(o.message)))])
      const svg = yield* Svg.writeSelfContained(scene).pipe(Effect.provide(kept))
      return { root: read(svg), warnings }
    })
  const data = (bytes: Uint8Array) => `data:image/png;base64,${Base64.encode(bytes)}`

  it.effect("holds each picture's own bytes, and warns of one nothing resolves, which is drawn as a box", () =>
    Effect.gen(function*() {
      const marks = [
        rect(),
        image({ href: "asset:logo" }),
        image({ id: "again", href: "asset:logo" }),
        image({ id: "web", href: "https://example.test/a.png" })
      ]
      const { root, warnings } = yield* alone(sceneOf(marks))
      const hrefs = Array.map(["photo", "again", "web"], (id) => drawn(root, id).attributes["href"])
      expect(hrefs).toEqual([data(pngOf(3, 2)), data(pngOf(3, 2)), undefined])
      expect(warnings).toEqual([
        "missing-image: https://example.test/a.png: no picture has this address; drawn as a placeholder"
      ])
    }).pipe(Effect.provide([Text.layerFontsBuiltin, Assets.layerMemory({ "asset:logo": pngOf(3, 2) })])))

  it.effect("reads a picture written as data where the program has no Assets, and no other", () =>
    Effect.gen(function*() {
      const own = data(pngOf(5, 4))
      const { root, warnings } = yield* alone(
        sceneOf([image({ href: own }), image({ id: "logo", href: "asset:logo" })])
      )
      expect([drawn(root, "photo").attributes["href"], drawn(root, "logo").name]).toEqual([own, "rect"])
      expect(warnings).toEqual(["missing-image: asset:logo: no Assets service resolves it; drawn as a placeholder"])
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})
