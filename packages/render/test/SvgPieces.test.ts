/**
 * What a renderer of one's own (a DOM, a canvas, a virtual DOM) draws from: a scene as elements, and the formats and
 * checks of what `Svg.write` writes.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const rect = (id: string, paint: Scene.Paint, over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  part: id,
  role: "node",
  x: 20,
  y: 20,
  width: 40,
  height: 40,
  paint,
  ...over
})
const image = (id: string, href: string, paint?: Scene.Paint): Scene.Image => ({
  _tag: "Image",
  id,
  part: id,
  role: "node",
  x: 10,
  y: 10,
  width: 60,
  height: 40,
  href,
  paint
})
const defs: Scene.Defs = {
  fills: {
    sky: { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#00f" }] }
  },
  effects: {
    lift: { _tag: "Shadow", dx: 0, dy: 4, blur: 8, color: "#000", opacity: 0.2 },
    soft: { _tag: "Blur", radius: 2 }
  }
}
const sceneOf = (marks: ReadonlyArray<Scene.Mark>, over: Partial<Scene.Scene> = {}): Scene.Scene => ({
  ...Scene.repaint({ ...Scene.empty(100, 100), type: "test", title: "t", marks, ...over }, Look.standard),
  defs
})
/** The one element a scene of one mark is drawn with. */
const only = (scene: Scene.Scene, options?: Svg.ElementOptions): Svg.Element | undefined =>
  Svg.elements(scene, options).nodes[0]

describe("a scene as elements", () => {
  it("gives a mark as its element: geometry, colours as the scene names them, and what they name beside them", () => {
    const paint: Scene.Paint = { fill: "sky", stroke: "accent", strokeWidth: 2 }
    const mark = rect("a", paint, { radius: 6 })
    const box = only(sceneOf([mark]))
    expect([box?.tag, box?.key, box?.children]).toStrictEqual(["rect", "a", undefined])
    expect(box?.mark).toMatchObject(mark)
    expect(box?.attrs).toMatchObject({ x: 20, y: 20, width: 40, height: 40, rx: 6, "stroke-width": 2 })
    expect(box?.colours).toStrictEqual([{ property: "stroke", value: "accent" }])
    expect(box?.refs?.["fill"]?.tag).toBe("linearGradient")
    // A picture takes no fill or stroke, only its opacity.
    const picture = only(sceneOf([image("p", "https://example.com/a.png", { opacity: 0.5, fill: "accent" })]))
    expect([picture?.tag, picture?.attrs["opacity"], picture?.colours]).toStrictEqual(["image", 0.5, []])
  })

  it("draws a picture it cannot load as a placeholder, in the line write draws it with", () => {
    const missing = image("m", "asset:logo", { opacity: 0.8 })
    const scene = sceneOf([missing])
    const d = only(scene)
    // The first quiet ink the palette has: this one has no `border` or `text2`.
    expect([d?.tag, d?.colours]).toStrictEqual(["rect", [
      { property: "fill", value: "none" },
      { property: "stroke", value: "text" }
    ]])
    expect(d?.attrs).toMatchObject({ "stroke-width": 1, "stroke-dasharray": "4 4", opacity: 0.4 })
    const out = Svg.write(scene)
    expect(out).toContain(`class="ed-s-text"`)
    expect(out).toContain(`stroke-dasharray="4 4"`)
    expect(out).toContain(`opacity="${Svg.num(0.4)}"`)
    const inkOf = (palette: Scene.Scene["palette"]) => only({ ...scene, palette })?.colours?.[1]?.value
    expect(inkOf({ text: { light: "#111" }, border: { light: "#999" } })).toBe("border")
    expect(inkOf({})).toBe("currentColor")
    expect(only(scene, { images: () => "https://example.com/logo.png" })?.tag).toBe("image")
  })

  it("holds a mark in a group for its clip, inside one for its effects and blend, and a group's run likewise", () => {
    const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 30, height: 30, radius: 4 }
    const lifted = rect("a", { fill: "sky", stroke: "#333", strokeWidth: 3, effect: ["lift", "soft"] }, { clip })
    const inGroup = rect("b", { fill: "#eee" }, { group: "g" })
    const scene = sceneOf([lifted, inGroup], { groups: [{ id: "g", effect: "lift", blend: "multiply" }] })
    const [mark, group] = Svg.elements(scene).nodes

    expect([mark?.tag, mark?.key, mark?.refs?.["filter"]?.tag]).toStrictEqual(["g", "a", "filter"])
    const cut = mark?.children?.[0] as Svg.Element
    expect(cut.refs?.["clip-path"]).toMatchObject({
      tag: "clipPath",
      children: [{ tag: "rect", attrs: { x: 0, y: 0, width: 30, height: 30, rx: 4 } }]
    })
    expect(cut.children?.[0]).toMatchObject({ tag: "rect", key: "a" })
    expect([group?.attrs["style"], group?.refs?.["filter"]?.tag]).toStrictEqual(["mix-blend-mode:multiply", "filter"])
    expect(group?.children?.[0]).toMatchObject({ tag: "g", attrs: { "data-group": "g" } })

    // An effect the scene does not define draws nothing, so nothing holds the mark; a plain blend neither.
    expect(only({ ...sceneOf([rect("c", { effect: "lift" })]), defs: undefined })?.tag).toBe("rect")
    expect(only(sceneOf([rect("d", { blend: "normal" })]))?.tag).toBe("rect")
    expect(only(sceneOf([rect("e", { blend: "multiply" })]))?.tag).toBe("g")
  })

  it("writes numbers, faces and tokens as write does, and checks what it writes", () => {
    expect([Svg.num(2.345678), Svg.num(-0), Svg.num(Number.NaN), Svg.num(Infinity), Svg.num(3)]).toStrictEqual([
      "2.35",
      "0",
      "0",
      "0",
      "3"
    ])
    expect(Svg.cssVariable("accent")).toBe("--ed-accent")
    expect(Svg.cssVariable("a b")).not.toContain(" ")
    expect(Svg.write(sceneOf([rect("a", { fill: "accent" })]))).toContain(`fill:var(${Svg.cssVariable("accent")})`)
    expect(Svg.fontStack("")).toBe("system-ui, sans-serif")
    expect(Svg.fontStack("Inter")).toBe(`"Inter", system-ui, sans-serif`)
    expect(Svg.fontStack("Geist Mono")).toBe(`"Geist Mono", ui-monospace, monospace`)
    expect(Svg.fontStack("Inter", ["Noto Sans SC", "Inter"])).toBe(`"Inter", "Noto Sans SC", system-ui, sans-serif`)
    expect(Svg.fontStack("", ["Noto Sans SC"])).toBe(`"Noto Sans SC", system-ui, sans-serif`)

    expect(Svg.safeText("a\u0000b\uD800c")).toBe("abc")
    expect(Svg.safeText(`<a & "b">`)).toBe(`<a & "b">`)
    expect(Svg.safeHref(" https://example.com/x ")).toStrictEqual(Option.some("https://example.com/x"))
    expect(Svg.safeHref("mailto:a@example.com")).toStrictEqual(Option.some("mailto:a@example.com"))
    expect([Svg.safeHref("javascript:alert(1)"), Svg.safeHref("//evil.example")]).toStrictEqual([
      Option.none(),
      Option.none()
    ])
    const linked = (link: string) => only(sceneOf([rect("a", {}, { link })]))
    expect(linked(" https://example.com/x ")?.attrs["href"]).toBe("https://example.com/x")
    expect(linked("mailto:a@example.com")?.attrs["href"]).toBe("mailto:a@example.com")
    expect([linked("javascript:alert(1)")?.tag, linked("//evil.example")?.tag]).toStrictEqual(["rect", "rect"])
    expect(Array.map(["#fff", "rgb(1, 2, 3)", "url(#x)", "red;x", "rgb(1, 2"], Svg.safeCssValue)).toStrictEqual([
      true,
      true,
      false,
      false,
      false
    ])
  })

  it("writes no number that is not finite: grain of no size computes its noise at frequency 0 (B8)", () => {
    const dusty: Scene.Defs = { ...defs, effects: { dust: { _tag: "Grain", amount: 0.3, size: 0 } } }
    const dusted = rect("g", { fill: "#eee", effect: "dust" })
    const out = Svg.write({ ...sceneOf([dusted]), defs: dusty })
    expect(out).toContain(`baseFrequency="0"`)
    expect(out).not.toMatch(/Infinity|NaN/)
  })

  it("writes container rules as responsive does", () => {
    const { css, entries } = Svg.containerRules([{ from: 390 }, { from: 0 }, { from: 390 }], (_q, i) => `r${i}`)
    expect(Array.map(entries, (e) => [e.item.from, e.name])).toStrictEqual([[0, "r0"], [390, "r1"]])
    expect(css).toBe(
      ".r0{display:none}@container (width < 390px){.r0{display:block}}" +
        ".r1{display:none}@container (min-width:390px){.r1{display:block}}"
    )
  })
})
