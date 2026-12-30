/** What a whole drawing says of itself: its name for a reader, its size, its palettes, its faces and its ids. */
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { colourOf, drawn, every, inside, read, rect, sceneOf, tagged, text, words, written } from "./svgText.ts"

const styleOf = (scene: Scene.Scene, options?: Svg.Options) =>
  words(tagged(written(scene, options), "style")[0] ?? written(scene))
const facesIn = (scene: Scene.Scene, options?: Svg.Options) =>
  Array.map([...String.matchAll(styleOf(scene, options), /@font-face\{([^}]*)\}/g)], (m) => m[1])

describe("what a drawing says to a reader", () => {
  const labels = (scene: Scene.Scene) => {
    const root = written(scene, { idPrefix: "p-" })
    const ids = String.split(root.attributes["aria-labelledby"] ?? "", " ")
    return Array.map(ids, (id) => {
      const n = Array.findFirst(every(root), (e) => e.attributes["id"] === id)
      return Option.match(n, { onNone: () => `no ${id}`, onSome: (e) => `${e.name}: ${words(e)}` })
    })
  }

  it("is its title, then its description, as one picture", () => {
    expect(labels(sceneOf([], { title: "Sales & <costs>", description: "Up\nand \"down\"" }))).toEqual(
      ["title: Sales & <costs>", "desc: Up\nand \"down\""]
    )
    expect(written(sceneOf([])).attributes["role"]).toBe("img")
  })

  it("is what kind of drawing it is where it has no title, and no more where it has no description", () => {
    const bare = sceneOf([], { title: "", description: "" })
    expect(labels(bare)).toEqual(["title: sketch"])
    expect(tagged(written(bare), "desc")).toEqual([])
  })

  it("comes before all it draws, and its marks in the order they are drawn in", () => {
    const root = written(sceneOf([rect({ id: "z" }), text({ id: "a" }), rect({ id: "m" })], { description: "d" }))
    const names = Array.map(inside(root), (n) => n.attributes["data-mark"] ?? n.name)
    expect(names).toEqual(["title", "desc", "style", "z", "a", "m"])
  })
})

describe("a drawing's size", () => {
  const scene = sceneOf([], { fit: { ...Scene.empty(1, 1).fit, scale: 0.25 } })
  const sizes: ReadonlyArray<readonly [string, Svg.Options["size"], string | undefined, string | undefined]> = [
    ["its own through its fit's scale, unless told", undefined, "50", "30"],
    ["its own", "natural", "50", "30"],
    ["all the width there is, its height left to its shape", "fill", "100%", undefined],
    ["left to the page", "none", undefined, undefined]
  ]
  for (const [what, size, width, height] of sizes) {
    it(`is ${what}`, () => {
      const { attributes } = written(scene, { size })
      expect([attributes["width"], attributes["height"]]).toEqual([width, height])
      expect(attributes["viewBox"]).toBe("0 0 200 120")
    })
  }
})

describe("what shows behind a drawing", () => {
  const palette = { canvas: { light: "#fff8ee", dark: "#0a0b0c" }, ink: { light: "#111" } }
  const behind = (over: Partial<Scene.Scene>, options?: Svg.Options) => {
    const root = written(sceneOf([rect()], over), options)
    const [first] = Array.filter(inside(root), (n) => n.name === "rect")
    return first?.attributes["data-mark"] === undefined && first !== undefined
      ? [first.attributes["width"], first.attributes["height"], colourOf(root, first, "fill")]
      : undefined
  }

  it("is the palette's canvas over all of it, and nothing where the palette has none", () => {
    expect(behind({ palette })).toEqual(["100%", "100%", "var(--ed-canvas)"])
    expect(behind({ palette }, { background: "canvas", colorMode: "literal", scheme: "dark" })).toEqual(
      ["100%", "100%", "#0a0b0c"]
    )
    expect(behind({})).toBeUndefined()
  })

  it("is what is asked for: a token, a colour or nothing", () => {
    expect(behind({ palette }, { background: "ink" })?.[2]).toBe("var(--ed-ink)")
    expect(behind({ palette }, { background: "teal" })?.[2]).toBe("teal")
    expect(behind({ palette }, { background: "transparent" })).toBeUndefined()
    expect(behind({ palette }, { background: "red;}" })).toBeUndefined()
  })
})

describe("a drawing's palette", () => {
  const scene = sceneOf([rect({ paint: { fill: "ink" } })])
  const light = "--ed-ink:#101112;--ed-paper:#fafbfc"
  const dark = "--ed-ink:#e1e2e3;--ed-paper:#fafbfc"
  const own = (options?: Svg.Options) => {
    const { attributes } = written(scene, options)
    const [, name = "none"] = String.split(attributes["class"] ?? "", " ")
    return String.replaceAll(styleOf(scene, options), `.${name}`, "@me")
  }

  it("is one scheme's, the light one unless told", () => {
    expect(own()).toContain(`@me{${light};--ed-face:`)
    expect(own({ scheme: "dark" })).toContain(`@me{${dark};--ed-face:`)
    expect(own()).not.toContain("#e1e2e3")
  })

  it("is both, switched by the page's own attribute or by the reader's system", () => {
    expect(own({ scheme: "attribute" })).toMatch(
      new RegExp(`@me\\{${light};[^}]*\\}\\[data-theme="dark"\\] @me,@me\\[data-theme="dark"\\]\\{${dark};`)
    )
    expect(own({ scheme: "auto" })).toMatch(
      new RegExp(`@me\\{${light};[^}]*\\}@media \\(prefers-color-scheme:dark\\)\\{@me\\{${dark};`)
    )
  })

  it("is not written with literal colours, and its face is said as it is", () => {
    const root = written(scene, { colorMode: "literal" })
    expect(root.attributes["class"]).toBe("ed-root")
    expect(styleOf(sceneOf([text()]), { colorMode: "literal" })).toContain(
      "font-family:\"Inter\", system-ui, sans-serif"
    )
    expect(styleOf(sceneOf([text()]))).toContain("font-family:var(--ed-face)")
  })

  it("is written for a page of one's own on the class it names", () => {
    const palette = { ink: { light: "#111", dark: "#eee" }, "my token": { light: "teal" } }
    expect(Svg.toCss(palette, "dark")).toBe(".ed-root{--ed-ink:#eee;--ed-my_20_token:teal}")
    expect(Svg.toCss(palette, "auto", ".v")).toBe(
      ".v{--ed-ink:#111;--ed-my_20_token:teal}" +
        "@media (prefers-color-scheme:dark){.v{--ed-ink:#eee;--ed-my_20_token:teal}}"
    )
  })
})

describe("a drawing's faces", () => {
  const src = "https://cdn.test/inter.woff2"
  const font = (over: Partial<Text.Font>) => ({ family: "Inter", size: 10, ...over })
  const scene = (...fonts: ReadonlyArray<Partial<Text.Font>>) =>
    sceneOf(Array.map(fonts, (f, i) => text({ id: `t${i}`, font: font(f) })))

  it("are linked by their files where any has one a page can load, a weight's range each", () => {
    expect(facesIn(scene({ src }, { src, weight: 700 }, { src, weight: 300 }))).toEqual([
      `font-family:"Inter";src:url("${src}");font-weight:300 700;font-style:normal;font-display:block`
    ])
  })

  it("are one for each family, style and file", () => {
    const faces = facesIn(scene({ src }, { src, style: "italic" }, { src: "/b.woff2" }, { src, family: "Other" }, {}))
    expect(Array.map(faces, (f) => String.replace(f ?? "", /font-weight:[^;]*;|;font-display:block/g, ""))).toEqual([
      `font-family:"Inter";src:url("${src}");font-style:normal`,
      `font-family:"Inter";src:url("${src}");font-style:italic`,
      `font-family:"Inter";src:url("/b.woff2");font-style:normal`,
      `font-family:"Other";src:url("${src}");font-style:normal`
    ])
  })

  it("are not written where no file is named, where a font is data, or where the page says none", () => {
    const data = "data:font/woff2;base64,d09GMgABAAA="
    expect(facesIn(scene({}))).toEqual([])
    expect(facesIn(scene({ src: data }))).toEqual([])
    expect(facesIn(scene({ src: "javascript:x" }))).toEqual([])
    expect(facesIn(scene({ src }), { font: "none" })).toEqual([])
    // Asked for by name, data is linked too.
    expect(facesIn(scene({ src: data }), { font: "link" })).toHaveLength(1)
  })

  it("are the page's own where it gives them, one or several", () => {
    const face: Text.FontFace = { family: "A\"};x{", weight: [200, 800], style: "italic", src: "/a.woff2" }
    const said = `font-family:"Ax";src:url("/a.woff2");font-weight:200 800;font-style:italic;font-display:block`
    expect(facesIn(scene({ src }), { font: face })).toEqual([said])
    const second = { ...face, family: "B", weight: 500, style: "normal" } as const
    expect(facesIn(scene({ src }), { font: [face, second] })).toEqual([
      said,
      `font-family:"B";src:url("/a.woff2");font-weight:500;font-style:normal;font-display:block`
    ])
  })

  it.effect("are asked of the Fonts service once each when they are embedded", () =>
    Effect.gen(function*() {
      const asked: Array<string> = []
      const fonts = Text.Fonts.of({
        ...(yield* Text.Fonts),
        inline: (f) =>
          Effect.sync(() => {
            asked.push(`${f.family} ${f.weight ?? 400}`)
            return { ...f, src: `/${f.family}-${f.weight ?? 400}.woff2` }
          })
      })
      const drawing = scene({}, { weight: 700 }, { family: "Other" }, {}, { weight: 700, size: 22 })
      const svg = yield* Svg.writeWithFonts(drawing, { size: "none" }).pipe(Effect.provideService(Text.Fonts, fonts))
      expect(asked).toEqual(["Inter 400", "Inter 700", "Other 400"])
      expect(Array.map([...String.matchAll(svg, /src:url\("([^"]+)"\)/g)], (m) => m[1])).toEqual(
        ["/Inter-400.woff2", "/Inter-700.woff2", "/Other-400.woff2"]
      )
      expect(svg).not.toMatch(/<svg[^>]* width=/)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})

describe("a drawing's ids", () => {
  it("are the same for the same drawing, and others for another", () => {
    const id = (scene: Scene.Scene) => drawn(written(scene), "box").attributes["id"]
    expect(id(sceneOf([rect()]))).toBe(id(sceneOf([rect()])))
    expect(id(sceneOf([rect()]))).not.toBe(id(sceneOf([rect({ x: 12 })])))
  })

  it("start with the prefix given, both in letters any page can name", () => {
    const root = written(sceneOf([rect({ id: "a/b.c é" })]), { idPrefix: "page 1:" })
    // A space is 20 in hex, a colon 3a, a slash 2f, é e9.
    expect(drawn(root, "a/b.c é").attributes["id"]).toBe("page_20_1_3a_a_2f_b.c_20__e9_")
  })
})

describe("Svg.cssVariable", () => {
  // Each other letter by its code in hex: a dot 2e, a slash 2f, a colon 3a, an at 40, [ 5b, ` 60, { 7b, é e9.
  const tokens: ReadonlyArray<readonly [string, string]> = [
    ["accent-2", "--ed-accent-2"],
    ["azAZ09", "--ed-azAZ09"],
    ["a.b", "--ed-a_2e_b"],
    ["/:@[`{é", "--ed-_2f__3a__40__5b__60__7b__e9_"],
    ["a_20_b", "--ed-a_5f_20_5f_b"]
  ]
  for (const [token, name] of tokens) {
    it(`names ${token} apart from every other token`, () => {
      expect(Svg.cssVariable(token)).toBe(name)
    })
  }
})

describe("Svg.write", () => {
  it("is the same with its options given first", () => {
    const scene = sceneOf([rect({ paint: { fill: "ink" } })])
    expect(Svg.write({ scheme: "dark" })(scene)).toBe(Svg.write(scene, { scheme: "dark" }))
    expect(Svg.elements({ background: "ink" })(scene)).toEqual(Svg.elements(scene, { background: "ink" }))
  })
})

describe("Svg.responsive", () => {
  const scene = (width: number) => sceneOf([rect({ width })])

  it("shows one drawing in each range of widths, the lowest from the start", () => {
    const { css } = Svg.containerRules([{ from: 300 }, { from: 900 }, { from: 100 }], (_, i) => `d${i}`)
    expect(css).toBe(
      ".d0{display:none}@container (width < 300px){.d0{display:block}}" +
        ".d1{display:none}@container (min-width:300px) and (width < 900px){.d1{display:block}}" +
        ".d2{display:none}@container (min-width:900px){.d2{display:block}}"
    )
  })

  it("shows its only drawing at any width, wherever it starts", () => {
    expect(Svg.containerRules([{ from: 500 }], () => "d").css).toBe(
      ".d{display:none}@container (min-width:0px){.d{display:block}}"
    )
    expect(Svg.containerRules([], () => "d")).toEqual({ css: "", entries: [] })
  })

  it("holds each drawing, the last of its width, in the class its rule names, as wide as there is room up to its own", () => {
    const html = Svg.responsive(
      [
        { from: 500, scene: { ...scene(50), width: 640 } },
        { from: 0, scene: scene(1) },
        { from: 0, scene: { ...scene(2), width: 320 } }
      ],
      { idPrefix: "p-", size: "natural" }
    )
    const parts = Array.map(
      [...String.matchAll(html, /<div class="([^"]+)" style="max-width:(\d+)px">(<svg[\s\S]*?<\/svg>)<\/div>/g)],
      ([, name = "", most = "", svg = ""]) => ({ name, most, root: read(svg) })
    )
    // The rule that shows a class says its range before it.
    const shown = (name: string) =>
      String.split(String.split(html, `{.${name}{display:block}}`)[0], "@container ").at(-1)
    expect(
      Array.map(parts, (p) => [shown(p.name), drawn(p.root, "box").attributes["width"], p.root.attributes["width"]])
    )
      .toEqual([["(width < 500px)", "2", "100%"], ["(min-width:500px)", "50", "100%"]])
    expect(Array.map(parts, (p) => p.most)).toEqual(["320", "640"])
    expect(Array.map(parts, (p) => drawn(p.root, "box").attributes["id"])).toEqual(["p-0-box", "p-1-box"])
    expect(html).toContain("style=\"container-type:inline-size\"")
  })

  it("keeps the ids of one drawing at two widths apart, with no prefix given", () => {
    const html = Svg.responsive([{ from: 0, scene: scene(5) }, { from: 500, scene: scene(5) }])
    const ids = Array.map([...String.matchAll(html, / id="([^"]*box)"/g)], (m) => m[1])
    expect([ids.length, new Set(ids).size]).toEqual([2, 2])
  })
})
