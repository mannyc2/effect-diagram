/** Svg: many drawings share a page without a class or id colliding; links, ids, fonts, schemes and responsive. */
import * as Svg from "@effect-diagram/render/Svg"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Geist from "@effect-diagram/text/fonts/geist"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { isText } from "./tags.ts"

const edge: Scene.Outline = Scene.cubicOutline([{ points: [130, 30, 150, 30, 180, 30, 200, 30], closed: false }])

/** A small drawing in a look, a face and an author's colour: a tinted node, a node in the author's own fill, a link. */
const drawing = (n: number, look: Look.Look, family: string, author: string, second?: string): Scene.Scene => {
  const font = { family, size: 14 }
  const token = `tint-${n}`
  const marks: ReadonlyArray<Scene.Mark> = [
    {
      _tag: "Rect",
      id: "a",
      part: "a",
      role: "node",
      x: 10,
      y: 10,
      width: 120,
      height: 40,
      radius: 8,
      paint: { fill: "surface", stroke: "border" }
    },
    {
      _tag: "Rect",
      id: "b",
      part: "b",
      role: "node",
      x: 200,
      y: 10,
      width: 120,
      height: 40,
      paint: { fill: token, stroke: "border" }
    },
    {
      _tag: "Rect",
      id: "c c",
      part: "c",
      role: "node",
      x: 10,
      y: 100,
      width: 120,
      height: 40,
      paint: { fill: author }
    },
    {
      _tag: "Path",
      id: "e",
      part: "e",
      role: "edge",
      outline: edge,
      paint: { stroke: "edge", strokeWidth: 1.5, dash: [4, 3] }
    },
    {
      _tag: "Text",
      id: "a-label",
      part: "a",
      role: "label",
      x: 70,
      y: 35,
      lines: ["Start"],
      widths: [32],
      font,
      anchor: "middle",
      paint: { fill: "text" }
    },
    {
      _tag: "Text",
      id: "b-label",
      part: "b",
      role: "label",
      x: 260,
      y: 35,
      lines: [`Step ${n}`],
      widths: [40],
      font: { ...font, family: second ?? family, weight: 600 },
      anchor: "middle",
      link: "https://example.com/b"
    },
    { _tag: "Icon", id: "i", role: "decoration", x: 300, y: 100, size: 16, name: "★" }
  ]
  const painted = Scene.repaint({
    ...Scene.empty(340, 160),
    type: "test",
    title: `Drawing ${n}`,
    description: "a test",
    marks
  }, look)
  return { ...painted, palette: { ...painted.palette, [token]: Look.tint(look, author).swatch } }
}

/** Every rule on a page, keyed by its at-rule context and selector. */
const rulesOf = (page: string): Array<readonly [string, string]> => {
  const out: Array<readonly [string, string]> = []
  for (const [, css = ""] of String.matchAll(page, /<style>([\s\S]*?)<\/style>/g)) {
    const stack: Array<string> = []
    let buffer = ""
    for (const ch of css) {
      if (ch === "{") {
        stack[stack.length] = String.trim(buffer)
        buffer = ""
      } else if (ch === "}") {
        const selector = stack.pop() ?? ""
        if (!String.startsWith(selector, "@") || String.trim(buffer) !== "") {
          out.push([Array.join([...stack, selector], " | "), String.trim(buffer)])
        }
        buffer = ""
      } else buffer += ch
    }
  }
  return out
}
const collisions = (page: string): Array<string> => {
  const bodies = new Map<string, Set<string>>()
  for (const [selector, body] of rulesOf(page)) bodies.set(selector, (bodies.get(selector) ?? new Set()).add(body))
  return Array.map(Array.filter([...bodies], ([, b]) => b.size > 1), ([selector]) => selector)
}
const duplicateIds = (page: string): Array<string> => {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const [, id = ""] of String.matchAll(page, /\sid="([^"]+)"/g)) (seen.has(id) ? twice : seen).add(id)
  return [...twice]
}

describe("a page of twelve drawings", () => {
  const derived = Look.derive({ accent: "#e11d48" })
  const same = drawing(10, Look.standard, "Geist ED", "teal")
  const drawn = [
    Svg.write(drawing(0, Look.standard, "Geist ED", "Purple")),
    Svg.write(drawing(1, Look.print, "Georgia", "#ff8800"), { scheme: "attribute" }),
    Svg.write(drawing(2, Look.contrast, "JetBrains Mono", "rgb(10, 200, 30)"), { scheme: "auto" }),
    Svg.write(drawing(3, Look.standard, "Geist ED", "hsl(200, 80%, 40%)", "Georgia"), { scheme: "dark" }),
    Svg.write(drawing(4, Look.mermaid, "trebuchet ms", "gold")),
    Svg.write(drawing(5, derived, "Geist ED", "#7c3aed80"), { scheme: "attribute" }),
    Svg.write(drawing(6, Look.standard, "Inter", "Purple"), { font: Geist.geist }),
    Svg.write(drawing(7, Look.print, "Geist ED", "crimson"), { size: "fill" }),
    Svg.write(drawing(8, Look.contrast, "Georgia", "navy", "JetBrains Mono"), { scheme: "attribute" }),
    Svg.write(drawing(9, derived, "Geist ED", "transparent"), { scheme: "auto", size: "none" }),
    Svg.write(same, { idPrefix: "first-" }),
    Svg.write(same, { idPrefix: "second-" })
  ]
  const page = Array.join(drawn, "\n")

  it("has no class collisions and no duplicate ids", () => {
    expect(collisions("<style>.x{fill:red}</style><style>.x{fill:blue}</style>")).toEqual([".x"])
    expect(rulesOf(page).length).toBeGreaterThan(100)
    expect(collisions(page)).toEqual([])
    expect(duplicateIds(page)).toEqual([])
  })

  it("labels each drawing by its own title and description", () => {
    for (const svg of drawn) {
      const [, labels = ""] = /aria-labelledby="([^"]+)"/.exec(svg) ?? []
      for (const id of String.split(labels, " ")) expect(svg).toContain(` id="${id}"`)
    }
    expect(drawn[10]).toContain(`<title id="first-:title">Drawing 10</title>`)
  })

  it("would collide if the same drawing were written twice without a prefix, which is why idPrefix exists", () => {
    expect(duplicateIds(Svg.write(same) + Svg.write(same)).length).toBeGreaterThan(0)
  })

  it("names token classes by property and token, and literals by a hash of their rule", () => {
    expect(drawn[0]).toContain(".ed-f-surface{fill:var(--ed-surface)}")
    expect(drawn[0]).toMatch(/\.ed-f[0-9a-z]{7}\{fill:Purple\}/)
    expect(drawn[0]).toContain("--ed-face:\"Geist ED\", system-ui, sans-serif")
    expect(drawn[2]).toContain("--ed-face:\"JetBrains Mono\", ui-monospace, monospace")
    expect(drawn[3]).toContain(`style="font-family:'Georgia', system-ui, sans-serif"`)
    expect(drawn[1]).toContain(`[data-theme="dark"] .ed-p`)
    expect(drawn[2]).toContain("@media (prefers-color-scheme:dark)")
  })

  it("carries font data only when asked", () => {
    expect(Array.filter(drawn, (svg) => String.includes(svg, "base64"))).toHaveLength(1)
    expect(drawn[6]).toContain(`@font-face{font-family:"Geist ED";src:url("data:font/woff2;base64,`)
    const linked = { ...drawing(0, Look.standard, "Geist ED", "red") }
    const withUrl = {
      ...linked,
      marks: Array.map(
        linked.marks,
        (m) => (isText(m) ? { ...m, font: { ...m.font, src: "/fonts/geist.woff2" } } : m)
      )
    }
    expect(Svg.write(withUrl)).toContain(`src:url("/fonts/geist.woff2");font-weight:400 600`)
  })
})

describe("Svg.write", () => {
  const one = (mark: Scene.Mark) => Svg.write(Scene.overlay(Scene.empty(100, 100), [mark]))
  const box = (link: string): Scene.Mark => ({
    _tag: "Rect",
    id: "r",
    role: "node",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    link
  })

  it("links only http, https, mailto, tel and relative addresses", () => {
    expect(one(box("https://example.com/?a=1&b=2"))).toContain(
      `<a href="https://example.com/?a=1&#38;b=2" rel="noopener">`
    )
    expect(one(box("mailto:a@example.com"))).toContain(`<a href="mailto:a@example.com"`)
    expect(one(box("/docs/page"))).toContain(`<a href="/docs/page"`)
    expect(one(box("javascript:alert(1)"))).not.toContain("<a ")
    expect(one(box(" java\tscript:alert(1)"))).not.toContain("<a ")
    expect(one(box("data:text/html,x"))).not.toContain("<a ")
  })

  it("keeps ids apart and text escaped", () => {
    const svg = Svg.write(
      Scene.overlay(Scene.empty(100, 100), [
        { _tag: "Rect", id: "a b", role: "node", x: 0, y: 0, width: 10, height: 10 },
        { _tag: "Rect", id: "a-b", role: "node", x: 20, y: 0, width: 10, height: 10 },
        {
          _tag: "Text",
          id: "t",
          role: "label",
          x: 0,
          y: 50,
          lines: [`<script>&"\u0007`],
          widths: [],
          font: { family: "Geist ED", size: 14 },
          anchor: "start"
        }
      ]),
      { idPrefix: "p-" }
    )
    expect(svg).toContain(`id="p-a_20_b" data-mark="a b"`)
    expect(svg).toContain(`id="p-a-b" data-mark="a-b"`)
    expect(svg).toContain("&#60;script&#62;&#38;&#34;</tspan>")
    expect(svg).not.toContain("\u0007")
  })

  it("writes an outline's straight cubics as lines", () => {
    expect(one({ _tag: "Path", id: "p", role: "edge", outline: edge })).toContain(`d="M130 30L200 30"`)
  })

  it.effect("embeds every face through the Fonts service", () =>
    Effect.gen(function*() {
      const svg = yield* Svg.writeWithFonts(drawing(0, Look.standard, "Geist ED", "red"))
      expect(svg).toContain(`@font-face{font-family:"Geist ED";src:url("${Geist.geist.src}");font-weight:400 600`)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})

describe("Svg.toCss and Svg.responsive", () => {
  it("writes the palette as custom properties per scheme", () => {
    const palette = { accent: { light: "#3764cd", dark: "#94b7fe" } }
    expect(Svg.toCss(palette, "light")).toBe(".ed-root{--ed-accent:#3764cd}")
    expect(Svg.toCss(palette, "attribute", ".view")).toBe(
      `.view{--ed-accent:#3764cd}[data-theme="dark"] .view,.view[data-theme="dark"]{--ed-accent:#94b7fe}`
    )
    expect(Svg.toCss({ bad: { light: "red;}body{display:none" } }, "light")).toBe(".ed-root{}")
  })

  it("switches drawings by container queries", () => {
    const html = Svg.responsive([
      { from: 600, scene: drawing(1, Look.standard, "Geist ED", "red") },
      { from: 0, scene: drawing(2, Look.standard, "Geist ED", "red") }
    ], { idPrefix: "r-" })
    expect(html).toContain("@container (width < 600px)")
    expect(html).toContain("@container (min-width:600px)")
    expect(Option.getOrNull(String.match(html, /<svg /g))).toHaveLength(2)
    expect(duplicateIds(html)).toEqual([])
    expect(collisions(html)).toEqual([])
  })

  it("fills the room up to a form's own width, and never past it", () => {
    // A phone's form, 200 px wide, holds until the next one starts at 600: it is not drawn three times its size at 599.
    const phone = drawing(1, Look.standard, "Geist ED", "red")
    const wide = Scene.empty(640, 100)
    const html = Svg.responsive([{ from: 0, scene: phone }, {
      from: 600,
      scene: { ...wide, fit: { ...wide.fit, scale: 0.5 } }
    }])
    const caps = Array.fromIterable(
      String.matchAll(html, /<div class="ed-r[^"]*" style="max-width:([\d.]+)px"><svg [^>]*width="100%"/g)
    )
    // The second, half its size at the width it starts at, may grow back to its own 640.
    expect(Array.map(caps, (m) => m[1])).toEqual([`${phone.width}`, "640"])
  })

  it("lets the gaps between a monospaced face's letters give where another face stands in, and not the letters", () => {
    const adjusts = (family: string) =>
      Array.map(
        Array.fromIterable(
          String.matchAll(Svg.write(drawing(1, Look.standard, family, "red")), /lengthAdjust="(\w+)"/g)
        ),
        (m) => m[1]
      )
    // The drawing has two texts of a line each.
    expect(adjusts("JetBrains Mono")).toEqual(["spacing", "spacing"])
    expect(adjusts("Geist ED")).toEqual(["spacingAndGlyphs", "spacingAndGlyphs"])
  })

  it("embeds the font data it is given once, whatever the number of forms", () => {
    const forms = Array.map([0, 400, 800], (from) => ({ from, scene: drawing(1, Look.standard, "Geist ED", "red") }))
    const html = Svg.responsive(forms, { font: Geist.geist })
    expect(String.split(html, "@font-face")).toHaveLength(2)
    // Each form still names the face it is measured in.
    expect(String.split(html, "--ed-face:")).toHaveLength(4)
  })

  it("hardens CSS values, font.src, XML 1.0 forbidden chars, facesOf styles, and responsive ids (S1, S2, S9)", () => {
    // S1: rejects empty, url(...), unbalanced parens; allows CSS Color 4 slash alpha.
    expect(
      Svg.toCss({
        empty: { light: "" },
        blank: { light: "   " },
        ssrf: { light: "url(//evil.example/x.svg#p)" },
        unbal: { light: "rgb(1, 2" },
        ok: { light: "rgb(255 255 255 / 0.9)" }
      }, "light")
    ).toBe(".ed-root{--ed-ok:rgb(255 255 255 / 0.9)}")

    // S2: rejects javascript:, file:, svg data URIs, protocol-relative, and PREFIX (\u0001).
    const badFaces: ReadonlyArray<Text.FontFace> = [
      { family: "A", weight: 400, style: "normal", src: "javascript:alert(1)" },
      { family: "B", weight: 400, style: "normal", src: "file:///etc/passwd" },
      { family: "C", weight: 400, style: "normal", src: "data:image/svg+xml;base64,AAAA" },
      { family: "D", weight: 400, style: "normal", src: "//evil.example/f.woff2" },
      { family: "E", weight: 400, style: "normal", src: "/fonts/\u0001x.woff2" },
      { family: "F", weight: 400, style: "normal", src: "#" },
      { family: "G", weight: 400, style: "normal", src: "#!" },
      { family: "Good", weight: 400, style: "italic", src: "https://cdn.example/g.woff2" }
    ]
    const withFonts = Svg.write(Scene.empty(10, 10), { font: badFaces })
    expect(withFonts).not.toContain("javascript:")
    expect(withFonts).not.toContain("file:")
    expect(withFonts).not.toContain("image/svg+xml")
    expect(withFonts).not.toContain("evil.example")
    expect(withFonts).not.toContain(`url("#`)
    expect(withFonts).toContain(`@font-face{font-family:"Good";src:url("https://cdn.example/g.woff2")`)

    // S9: strips U+FFFE, U+FFFF, and lone UTF-16 surrogates while preserving valid emoji pairs.
    const textScene = Scene.overlay(Scene.empty(100, 50), [
      {
        _tag: "Text",
        id: "t",
        role: "label",
        x: 0,
        y: 20,
        lines: ["ok\uFFFE\uFFFF\uD800\uDC00😀\uD83D"],
        widths: [],
        font: { family: "Geist ED", size: 12 },
        anchor: "start"
      },
      {
        _tag: "Text",
        id: "empty-fam",
        role: "label",
        x: 0,
        y: 40,
        lines: ["plain"],
        widths: [],
        font: { family: "", size: 12 },
        anchor: "start"
      },
      { _tag: "Rect", id: "neg", role: "node", x: 0, y: 0, width: -10, height: -5 }
    ])
    const out = Svg.write(textScene, { idPrefix: "x-" })
    expect(out).toContain("ok\uD800\uDC00😀</tspan>")
    expect(out).not.toContain("\uFFFE")
    expect(out).not.toContain("\uFFFF")
    expect(out).not.toContain("\uD83D<")
    expect(out).not.toContain(`style=""`)
    expect(out).toContain(`width="0" height="0"`)

    // responsive() without idPrefix still emits unique DOM ids and skips duplicate `from` entries.
    const same = drawing(1, Look.standard, "Geist ED", "red")
    const resp = Svg.responsive([
      { from: 0, scene: drawing(2, Look.standard, "Geist ED", "blue") },
      { from: 0, scene: same },
      { from: 600, scene: same }
    ])
    expect(Option.getOrNull(String.match(resp, /<svg /g))).toHaveLength(2)
    expect(duplicateIds(resp)).toEqual([])
  })
})

describe("Svg.write for renderers (Frames)", () => {
  const tinted = Scene.repaint({
    ...Scene.overlay(Scene.empty(200, 100), [{
      _tag: "Rect",
      id: "a",
      role: "node",
      x: 10,
      y: 10,
      width: 50,
      height: 30,
      paint: { fill: "surface", stroke: "border" }
    }]),
    type: "t",
    title: "t"
  }, Look.standard)
  const surface = tinted.palette["surface"]
  const backing = (svg: string) => /<rect width="100%" height="100%"([^>]*)\/>/.exec(svg)?.[1]

  it("lays the canvas behind the marks, nothing, a token or a CSS colour", () => {
    expect(backing(Svg.write(tinted))).toMatch(/^ class="ed-/)
    expect(backing(Svg.write(tinted, { background: "transparent" }))).toBeUndefined()
    expect(backing(Svg.write(tinted, { background: "#123456", colorMode: "literal" }))).toBe(` fill="#123456"`)
    expect(backing(Svg.write(tinted, { background: "surface", colorMode: "literal" }))).toBe(
      ` fill="${surface?.light}"`
    )
    expect(backing(Svg.write(tinted, { background: "red\" onload=\"x", colorMode: "literal" }))).toBeUndefined()
    expect(backing(Svg.write(tinted, { background: "url(//evil.example/x.svg)", colorMode: "literal" })))
      .toBeUndefined()
  })

  it("writes colours as the scheme's values with colorMode literal, and reads no custom property", () => {
    const light = Svg.write(tinted, { colorMode: "literal" })
    expect(light).not.toContain("--ed-")
    expect(light).toContain(`fill="${surface?.light}"`)
    expect(light).toContain(`stroke="${tinted.palette["border"]?.light}"`)
    const dark = Svg.write(tinted, { colorMode: "literal", scheme: "dark" })
    expect(dark).toContain(`fill="${surface?.dark ?? surface?.light}"`)
    // Each mark's look is the same as with variables: the same elements, the colours moved into attributes.
    expect(Option.getOrNull(String.match(Svg.write(tinted), /<rect/g))).toHaveLength(
      Option.getOrNull(String.match(light, /<rect/g))?.length ?? 0
    )
  })

  it("writes a map's turn and scale to a millionth and its move to a hundredth of a px", () => {
    const zoomed = Scene.overlay(Scene.empty(100, 100), [{
      _tag: "Rect",
      id: "z",
      role: "node",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      transform: [0.84389123, 0.000_000_4, -0.25, 0.84389123, 10.123456, 5.5]
    }])
    expect(Svg.write(zoomed)).toContain(`transform="matrix(0.843891 0 -0.25 0.843891 10.12 5.5)"`)
  })

  it("repeats a grain tile where it is given one, and computes the noise where it is not", () => {
    const grainy: Scene.Scene = {
      ...Scene.overlay(Scene.empty(100, 100), [{
        _tag: "Rect",
        id: "g",
        role: "node",
        x: 10,
        y: 10,
        width: 50,
        height: 50,
        paint: { fill: "#888", effect: "grain" }
      }]),
      defs: { effects: { grain: { _tag: "Grain", amount: 0.3, size: 2, seed: 7 } } }
    }
    const tile = "data:image/png;base64,iVBORw0KGgo="
    expect(Svg.write(grainy)).toContain("<feTurbulence")
    expect(Svg.write(grainy, { noise: () => undefined })).toContain("<feTurbulence")
    const asked: Array<readonly [number, number]> = []
    const tiled = Svg.write(grainy, { noise: (size, seed) => (asked.push([size, seed]), tile), idPrefix: "p-" })
    expect(asked).toEqual([[2, 7]])
    expect(tiled).not.toContain("<feTurbulence")
    const [, id] = /<image id="(p-:fx-[^"]+)"/.exec(tiled) ?? []
    expect(tiled).toContain(`<image id="${id}" href="${tile}" width="256" height="256"/>`)
    expect(tiled).toMatch(new RegExp(`<feImage [^>]*href="#${id}"`))
    expect(tiled).toContain("<feTile")
    // A tile that is not a picture's address is refused: the noise is computed.
    expect(Svg.write(grainy, { noise: () => "javascript:alert(1)" })).toContain("<feTurbulence")
  })
})
