/**
 * `Agent.draw`: a diagram as a scene, its parts, words, SVG or a PNG, at a width or at several side by side. The
 * rasterizer stands in for one: it answers with bytes of its own and keeps what it was given to draw.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { Boxes, drawing, host, LINES, marksOf, type Model, options } from "./boxes.ts"

const isScene = Data.taggedEnum<Agent.DrawResult>().$is("Scene")
const isSvg = Data.taggedEnum<Agent.DrawResult>().$is("Svg")
const REF = expect.stringMatching(/^\S+$/)
const NO_PNG = {
  code: "unsupported",
  severity: "warning",
  at: "",
  message:
    "PNG drawing unavailable: no rasterizer provided, so this is the SVG; provide Png.layerWasm or Png.layerNative " +
    "to draw PNGs"
}
const boxes = (model: Model) => ({ type: "boxes", model })
/** Boxes named n1, n2 and so on, with a line from each to the next. */
const row = (count: number) =>
  boxes({
    nodes: Array.makeBy(count, (i) => ({ id: `n${i + 1}` })),
    links: Array.makeBy(count - 1, (i) => ({ from: `n${i + 1}`, to: `n${i + 2}` }))
  })
/** The type with its own words, `2 boxes`. */
const Told = Diagram.make(
  Boxes.schema,
  { ...options, describe: ({ nodes }) => `${nodes.length} boxes` } satisfies Diagram.Options<Model>
)
const told = host([Told])
/** An SVG's size, from its view box. */
const sizeOf = (svg: string) => /viewBox="0 0 (\S+) (\S+)"/.exec(svg)?.slice(1)
/** Where an SVG puts each of its groups: the last two numbers of its map. */
const groupsOf = (svg: string) =>
  Array.map(
    [...String.matchAll(svg, /data-group="([^"]*)"[^>]*transform="matrix\(1 0 0 1 (\S+) (\S+)\)"/g)],
    (m) => m.slice(1)
  )
/** What a drawing as SVG is. */
const svgOf = (params: Omit<Agent.DrawParams, "as">) =>
  Effect.map(Agent.draw({ ...params, as: "svg" }), (drawn) => isSvg(drawn) ? drawn.svg : "")

describe("draw, as data", () => {
  it.effect("as words, says what the type says of the model", () =>
    Effect.gen(function*() {
      expect(yield* Agent.draw({ diagram: LINES, as: "words" })).toEqual({
        _tag: "Words",
        problems: [],
        words: "2 boxes",
        ref: REF
      })
    }).pipe(Effect.provide(told)))

  it.effect("as parts, gives each part's pointer, role, words and box", () =>
    Effect.gen(function*() {
      expect(yield* Agent.draw({ diagram: LINES, as: "parts" })).toEqual({
        _tag: "Parts",
        problems: [],
        words: "2 boxes",
        ref: REF,
        parts: [
          // As they are read, from the top; one with no words is told by its key.
          { at: "/nodes/a", role: "node", label: "Hi", box: [0, 0, 40, 20] },
          { at: "/nodes/b", role: "node", label: "nodes/b", box: [100, 0, 40, 20] },
          {
            at: "/links/a->b",
            role: "edge",
            label: "links/a->b",
            box: [20, expect.closeTo(10), 100, expect.closeTo(0)]
          }
        ]
      })
    }).pipe(Effect.provide(told)))

  it.effect("as the scene, gives the drawing", () =>
    Effect.gen(function*() {
      const drawn = yield* Agent.draw({ diagram: LINES, as: "scene" })
      if (!isScene(drawn)) throw new Error("no scene")
      expect([drawn.scene.width, drawn.scene.height]).toEqual([140, 20])
      expect(Array.map(drawn.scene.marks, (m) => m.id)).toEqual(["links/a->b", "nodes/a", "nodes/a#label", "nodes/b"])
    }).pipe(Effect.provide(told)))

  // A row has place for as many boxes as fit 100 px apart: 1 in 100 px, 2 in 150, and 8 in the 816 px of a page.
  const widths: ReadonlyArray<
    readonly [string, Pick<Agent.DrawParams, "width" | "widths">, readonly [number, number]]
  > = [
    ["the width it is given", { width: 100 }, [40, 420]],
    ["another width", { width: 150 }, [140, 220]],
    ["the width of a page where none is given", {}, [740, 70]],
    ["the first width of several", { widths: [150, 100] }, [140, 220]],
    ["its own width where it is given no widths", { width: 150, widths: [] }, [140, 220]]
  ]
  for (const [name, width, size] of widths) {
    it.effect(`draws in ${name}`, () =>
      Effect.gen(function*() {
        const drawn = yield* Agent.draw({ diagram: row(9), as: "scene", ...width })
        expect(isScene(drawn) && [drawn.scene.width, drawn.scene.height]).toEqual(size)
      }).pipe(Effect.provide(host())))
  }

  it.effect("says each thing wrong with the diagram once, however many widths it is drawn in", () =>
    Effect.gen(function*() {
      const diagram = boxes({
        nodes: [{ id: "a" }, { id: "b" }],
        links: [{ from: "a", to: "b" }, { from: "a", to: "zz" }]
      })
      const { problems } = yield* Agent.draw({ diagram, as: "words", widths: [100, 300, 500] })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["dangling-ref", "/links/a->zz/to"]])
    }).pipe(Effect.provide(host())))

  it.effect("refuses a diagram it cannot read, saying why", () =>
    Effect.gen(function*() {
      const message = "no type here is named rings; served: boxes"
      expect(yield* Agent.draw({ diagram: { type: "rings", model: {} } })).toEqual({
        _tag: "Refused",
        problems: [{ code: "unsupported", severity: "error", at: "", message }],
        words: `1 error, 0 warnings (first: unsupported at /: ${message})`
      })
    }).pipe(Effect.provide(host())))

  const broken = (more: Partial<Diagram.Options<Model>>) =>
    host([Diagram.make(Boxes.schema, { ...options, drawing: () => Effect.die("no ink"), ...more })])
  it.effect("says what the type says of the model where its drawing fails", () =>
    Effect.gen(function*() {
      const drawn = yield* Agent.draw({ diagram: LINES, as: "words" })
      expect(drawn.words).toBe("2 boxes")
      expect(drawn.problems).toHaveLength(1)
    }).pipe(Effect.provide(broken({ describe: ({ nodes }) => `${nodes.length} boxes` }))))

  it.effect("says nothing of a model where the type's own words fail with its drawing", () =>
    Effect.gen(function*() {
      const describe = () => {
        throw new Error("no words")
      }
      const drawn = yield* Agent.draw({ diagram: LINES, as: "words" }).pipe(Effect.provide(broken({ describe })))
      expect(drawn.words).toBe("")
    }))
})

describe("draw, as SVG", () => {
  it.effect("writes the drawing with its font in it", () =>
    Effect.gen(function*() {
      const drawn = yield* Agent.draw({ diagram: LINES, as: "svg" })
      expect(drawn).toEqual({
        _tag: "Svg",
        problems: [],
        words: "2 boxes",
        ref: REF,
        svg: expect.any(globalThis.String)
      })
      const svg = isSvg(drawn) ? drawn.svg : ""
      expect(sizeOf(svg)).toEqual(["140", "20"])
      expect(marksOf(svg)).toEqual(["links/a->b", "nodes/a", "nodes/a#label", "nodes/b"])
      expect(svg).toContain("url(\"data:font/woff2;base64,AAAA\")")
    }).pipe(Effect.provide(told)))

  it.effect("sets several widths side by side, 24 px apart, each drawing's marks under its place", () =>
    Effect.gen(function*() {
      // 40 by 70 in 100 px, then 140 by 20 in 300.
      const svg = yield* svgOf({ diagram: row(2), widths: [100, 300] })
      expect(sizeOf(svg)).toEqual(["204", "70"])
      expect(groupsOf(svg)).toEqual([["0", "0", "0"], ["1", "64", "0"]])
      expect(marksOf(svg)).toEqual([
        ...Array.map(["links/n1->n2", "nodes/n1", "nodes/n2"], (id) => `0/${id}`),
        ...Array.map(["links/n1->n2", "nodes/n1", "nodes/n2"], (id) => `1/${id}`)
      ])
    }).pipe(Effect.provide(host())))

  it.effect("sets no more than six side by side", () =>
    Effect.gen(function*() {
      const svg = yield* svgOf({ diagram: row(2), widths: Array.replicate(300, 7) })
      expect(sizeOf(svg)).toEqual([`${6 * 140 + 5 * 24}`, "20"])
    }).pipe(Effect.provide(host())))

  const look = { light: { surface: "#fdfcfb" }, dark: { surface: "#121314" } }
  for (const [scheme, own, other] of [["light", "#fdfcfb", "#121314"], ["dark", "#121314", "#fdfcfb"]] as const) {
    it.effect(`draws in the ${scheme} colours of a look over the library's own`, () =>
      Effect.gen(function*() {
        const svg = yield* svgOf({ diagram: LINES, look, scheme })
        expect(svg).toContain(own)
        expect(svg).not.toContain(other)
        if (scheme === "light") expect(yield* svgOf({ diagram: LINES, look })).toBe(svg)
      }).pipe(Effect.provide(host())))
  }

  it.effect("keeps both colours where two drawings side by side give one name two", () =>
    Effect.gen(function*() {
      // The second drawing's own surface has another name on the sheet; its line has the colour the first's has.
      const Tinted = Diagram.make(Boxes.schema, {
        ...options,
        drawing: (model, attempt) =>
          Effect.sync(() => {
            const scene = drawing(model, attempt)
            const tint = attempt.width === 300 ? "#ddeeff" : "#ffeedd"
            return {
              ...scene,
              palette: { ...scene.palette, tint: { light: tint }, same: { light: "#010203" } },
              marks: Array.map(scene.marks, (m) =>
                m.role === "node"
                  ? { ...m, paint: { fill: "tint", stroke: "same" } }
                  : { ...m, paint: { fill: "same", stroke: "tint" } })
            }
          })
      })
      const svg = yield* svgOf({ diagram: row(2), widths: [100, 300] }).pipe(Effect.provide(host([Tinted])))
      expect(svg).toContain("#ffeedd")
      expect(svg).toContain("#ddeeff")
      expect(svg).toContain("s1-tint")
      expect(svg).not.toContain("s1-same")
    }))

  it.effect("is no picture but a warning where the font does not load", () =>
    Effect.gen(function*() {
      const lost = Text.Fonts.of({
        table: () => Effect.fail(new Text.FontError({ family: "half", reason: "no such file" })),
        inline: () => Effect.fail(new Text.FontError({ family: "half", reason: "no such file" }))
      })
      const none = { code: "unsupported", severity: "warning", at: "", message: "no SVG: no such file" }
      const draw = (as: "png" | "svg") =>
        Agent.draw({ diagram: LINES, as }).pipe(Effect.provideService(Text.Fonts, lost))
      expect(yield* draw("svg")).toEqual({ _tag: "Refused", problems: [none], words: "2 boxes", ref: REF })
      // Asked for a PNG no rasterizer draws, it says that first.
      expect((yield* draw("png")).problems).toEqual([NO_PNG, none])
    }).pipe(Effect.provide(told)))
})

/** A rasterizer that answers with four bytes and keeps what it was given. */
const standIn = () => {
  const given: Array<{ readonly svg: string; readonly images: number }> = []
  return {
    given,
    layer: Layer.succeed(
      Png.Rasterizer,
      Png.Rasterizer.of({
        rasterize: (svg, { images }) =>
          Effect.sync(() => {
            given.push({ svg, images: images?.size ?? 0 })
            return new Uint8Array([1, 2, 3, 4])
          })
      })
    )
  }
}

describe("draw, as a PNG", () => {
  it.effect("is what is drawn unless asked otherwise, by the host's rasterizer", () =>
    Effect.gen(function*() {
      const { given, layer } = standIn()
      const drawn = yield* Agent.draw({ diagram: LINES, look: { dark: { surface: "#121314" } }, scheme: "dark" }).pipe(
        Effect.provide(layer)
      )
      expect(drawn).toEqual({
        _tag: "Png",
        problems: [],
        words: "2 boxes",
        ref: REF,
        png: new Uint8Array([1, 2, 3, 4])
      })
      expect(Array.map(given, ({ svg }) => sizeOf(svg))).toEqual([["140", "20"]])
      expect(given[0]?.svg).toContain("#121314")
    }).pipe(Effect.provide(told)))

  it.effect("is the SVG, with a word on how to draw PNGs, where the host has no rasterizer", () =>
    Effect.gen(function*() {
      const drawn = yield* Agent.draw({ diagram: LINES })
      expect(drawn).toMatchObject({ _tag: "Svg", problems: [NO_PNG] })
      expect(isSvg(drawn) && drawn.svg).toBe(yield* svgOf({ diagram: LINES }))
    }).pipe(Effect.provide(told)))

  it.effect("is no picture but a warning where the rasterizer fails", () =>
    Effect.gen(function*() {
      const failing = Png.Rasterizer.of({ rasterize: () => Effect.fail(new Png.PngError({ reason: "no room" })) })
      expect(yield* Agent.draw({ diagram: LINES }).pipe(Effect.provideService(Png.Rasterizer, failing))).toEqual({
        _tag: "Refused",
        problems: [{ code: "unsupported", severity: "warning", at: "", message: "no PNG: no room" }],
        words: "2 boxes",
        ref: REF
      })
    }).pipe(Effect.provide(told)))

  it.effect("of a comparison is before and after side by side, or their SVG without a rasterizer", () =>
    Effect.gen(function*() {
      const { given, layer } = standIn()
      const request = { before: LINES, after: row(3), as: "png" } as const
      const diff = yield* Agent.diff(request).pipe(Effect.provide(layer))
      expect(diff.png).toEqual(new Uint8Array([1, 2, 3, 4]))
      expect(diff).not.toHaveProperty("svg")
      expect(diff.problems).toEqual([])
      // 140 px, then 240 px for three boxes.
      expect(Array.map(given, ({ svg }) => sizeOf(svg))).toEqual([["404", "20"]])
      const plain = yield* Agent.diff(request)
      expect(plain).not.toHaveProperty("png")
      expect(sizeOf(plain.svg ?? "")).toEqual(["404", "20"])
      expect(plain.problems).toEqual([NO_PNG])
      expect([plain.words, plain.patch]).toEqual([diff.words, diff.patch])
    }).pipe(Effect.provide(host())))
})

describe("draw, with pictures", () => {
  const PICTURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const album = boxes({
    nodes: [{ id: "a", photo: "asset:here" }, { id: "b", photo: "asset:gone" }, { id: "c", photo: "asset:gone" }],
    links: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
  })
  const GONE = {
    code: "missing-image",
    severity: "warning",
    at: "/nodes/b",
    message: "the picture at asset:gone does not load (not here); it draws as a placeholder"
  }
  /** Assets that hold one picture and keep each address they are asked for. */
  const assets = () => {
    const asked: Array<string> = []
    const service = Assets.Assets.of({
      resolve: (href) =>
        Effect.suspend(() => {
          asked.push(href)
          return href === "asset:here"
            ? Effect.succeed({ bytes: PICTURE, mime: "image/png" as const })
            : Effect.fail(new Assets.AssetError({ href, reason: "not here" }))
        }),
      probe: (href) => Effect.fail(new Assets.AssetError({ href, reason: "not asked" }))
    })
    return { asked, layer: Layer.succeed(Assets.Assets, service) }
  }

  it.effect("names a picture that does not load once, at the first part that shows it, and reads each once", () =>
    Effect.gen(function*() {
      const { asked, layer } = assets()
      const drawn = yield* Agent.draw({ diagram: album, as: "svg", widths: [300, 500] }).pipe(Effect.provide(layer))
      // On a sheet the first part is the first drawing's.
      expect(drawn.problems).toMatchObject([{ code: "missing-image", message: GONE.message }])
      expect(Array.sort(asked, Order.String)).toEqual(["asset:gone", "asset:here"])
      const one = yield* Agent.draw({ diagram: album, as: "svg" }).pipe(Effect.provide(layer))
      expect(one.problems).toEqual([GONE])
      // The one that loads is in the SVG itself.
      const images = isSvg(one) ? Array.map([...String.matchAll(one.svg, /<image [^>]*>/g)], (m) => m[0]) : []
      expect(images).toEqual([expect.stringContaining("href=\"data:image/png;base64,")])
    }).pipe(Effect.provide(host())))

  it.effect("hands the rasterizer the pictures that load, and names the others", () =>
    Effect.gen(function*() {
      const { given, layer } = standIn()
      const drawn = yield* Agent.draw({ diagram: album }).pipe(Effect.provide(Layer.merge(assets().layer, layer)))
      expect(drawn).toMatchObject({ _tag: "Png", problems: [GONE] })
      expect(Array.map(given, ({ images }) => images)).toEqual([1])
    }).pipe(Effect.provide(host())))

  it.effect("names one that both sides of a comparison show once", () =>
    Effect.gen(function*() {
      const { given, layer } = standIn()
      const diff = yield* Agent.diff({ before: album, after: album, as: "png" }).pipe(
        Effect.provide(Layer.merge(assets().layer, layer))
      )
      expect(diff.png).toEqual(new Uint8Array([1, 2, 3, 4]))
      expect(diff.problems).toMatchObject([{ code: "missing-image", message: GONE.message }])
      expect(Array.map(given, ({ images }) => images)).toEqual([1])
    }).pipe(Effect.provide(host())))

  it.effect("reads none where it writes no picture", () =>
    Effect.gen(function*() {
      const { asked, layer } = assets()
      const as = (kind: "scene" | "parts" | "words") => Agent.draw({ diagram: album, as: kind })
      const drawn = yield* Effect.all([as("scene"), as("parts"), as("words")], { concurrency: 1 }).pipe(
        Effect.provide(layer)
      )
      expect(Array.map(drawn, (d) => d.problems)).toEqual([[], [], []])
      expect(asked).toEqual([])
    }).pipe(Effect.provide(host())))
})
