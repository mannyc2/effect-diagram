/**
 * The SVG writer's pieces, public for a renderer of one's own (a DOM, a canvas, a virtual DOM): each mark's element
 * and paint, what a drawing defines, and the formats and checks of what it writes, each as `Svg.write` writes it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** A group among a scene's nested nodes. */
const isGroup = /*#__PURE__*/ Data.taggedEnum<Scene.Nested>().$is("Group")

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
/** Each colour as its value, as `write` writes it with literal colours when the value is no token. */
const literal = (c: Svg.DefColour): string => ` ${c.property}="${c.value}"`
/** What `write` writes with literal colours, its ids left out. */
const written = (scene: Scene.Scene): string =>
  String.replace(Svg.write(scene, { colorMode: "literal" }), / (?:id|clip-path|filter)="[^"]*"/g, "")

describe("the SVG writer's pieces", () => {
  it("describes each mark as its element, with the paint it is drawn with", () => {
    const paint: Scene.Paint = { fill: "sky", stroke: "accent", strokeWidth: 2 }
    const box = Svg.describeMark(rect("a", paint, { radius: 6 }), sceneOf([]).palette)
    expect(box).toStrictEqual({
      tag: "rect",
      fill: "none",
      attrs: { x: "20", y: "20", width: "40", height: "40", rx: "6" },
      paint
    })
    expect(box.paint).toBe(paint)
    const picture = Svg.describeMark(image("p", "https://example.com/a.png", { opacity: 0.5, fill: "accent" }), {})
    expect(picture.tag).toBe("image")
    expect(picture.paint).toStrictEqual({ opacity: 0.5 })
    expect(Svg.describeMark(image("q", "https://example.com/a.png"), {}).paint).toBeUndefined()
  })

  it("draws a picture it cannot load as a placeholder, in the line write draws it with", () => {
    const missing = image("m", "asset:logo", { opacity: 0.8 })
    const scene = sceneOf([missing])
    const d = Svg.describeMark(missing, scene.palette)
    expect(d.tag).toBe("placeholder")
    // The first quiet ink the palette has: this one has no `border` or `text2`.
    expect(d.paint).toStrictEqual({ fill: "none", stroke: "text", strokeWidth: 1, dash: [4, 4], opacity: 0.4 })
    const out = Svg.write(scene)
    expect(out).toContain(`class="ed-s-text"`)
    expect(out).toContain(`stroke-dasharray="4 4"`)
    expect(out).toContain(`opacity="${Svg.num(0.4)}"`)
    const inks = { text: { light: "#111" }, border: { light: "#999" } }
    expect(Svg.describeMark(missing, inks).paint?.stroke).toBe("border")
    expect(Svg.describeMark(missing, {}).paint?.stroke).toBe("currentColor")
  })

  it("gives the definitions write defines: a mark's filter, a group's, a fill and a clip", () => {
    const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 30, height: 30, radius: 4 }
    const lifted = rect("a", { fill: "sky", stroke: "#333", strokeWidth: 3, effect: ["lift", "soft"] }, { clip })
    const inGroup = rect("b", { fill: "#eee" }, { group: "g" })
    const scene = sceneOf([lifted, inGroup], { groups: [{ id: "g", effect: "lift", blend: "multiply" }] })
    const out = written(scene)

    const filter = Option.getOrUndefined(Svg.markFilter(lifted, scene.defs))
    expect(filter?.tag).toBe("filter")
    expect(out).toContain(Svg.writeNode(filter!, literal))
    const group = Option.getOrUndefined(
      Array.findFirst(Scene.nested(scene), isGroup)
    )
    const shadow = Option.getOrUndefined(Svg.groupFilter(group!, scene.defs))
    expect(shadow?.tag).toBe("filter")
    expect(out).toContain(Svg.writeNode(shadow!, literal))
    expect(out).toContain(Svg.writeNode(Svg.fillNode(defs.fills!["sky"]!), literal))
    expect(out).toContain(Svg.writeNode(Svg.clipNode(clip), literal))

    expect(Svg.markFilter(inGroup, scene.defs)).toStrictEqual(Option.none())
    expect(Svg.markFilter(lifted, undefined)).toStrictEqual(Option.none())
    expect(Svg.groupFilter({ _tag: "Group", id: "g", blend: "multiply", children: group!.children }, scene.defs))
      .toStrictEqual(Option.none())
    expect([Svg.styledMark(lifted), Svg.styledMark(inGroup)]).toStrictEqual([true, false])
    expect(Svg.styledMark(rect("c", { blend: "multiply" }))).toBe(true)
    expect(Svg.styledMark(rect("d", { blend: "normal" }))).toBe(false)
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

    expect(Svg.safeText("a\u0000b\uD800c")).toBe("abc")
    expect(Svg.safeText(`<a & "b">`)).toBe(`<a & "b">`)
    expect(Svg.safeHref(" https://example.com/x ")).toStrictEqual(Option.some("https://example.com/x"))
    expect(Svg.safeHref("mailto:a@example.com")).toStrictEqual(Option.some("mailto:a@example.com"))
    expect([Svg.safeHref("javascript:alert(1)"), Svg.safeHref("//evil.example")]).toStrictEqual([
      Option.none(),
      Option.none()
    ])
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
    const filter = Option.getOrUndefined(Svg.markFilter(dusted, dusty))
    expect(Svg.writeNode(filter!, literal)).toContain(`baseFrequency="0"`)
    expect(Svg.write({ ...sceneOf([dusted]), defs: dusty })).not.toMatch(/Infinity|NaN/)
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
