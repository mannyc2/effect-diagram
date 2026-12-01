/**
 * Tones blend: a mark between two of different tones is drawn in a mix of them by weight, where it took the
 * heaviest's tone before and jumped halfway. Paint writes a mix as CSS's color-mix() for a browser and as the
 * colour it comes to for a rasterizer; scripts outside the gates (the lane's handoff) held the two to the same
 * pixels in Chromium and WebKit. Each is read here as data and strings.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Mark, Motion, Paint, Picture, Svg } from "effect-diagram"

const square = (fill: Mark.Mark["fill"], extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id: "a", role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 40, height: 40 }, ...(fill === undefined ? {} : { fill }), ...extra })

const words: Mark.Words = { size: 14, lineHeight: 18, align: "middle", lines: [{ runs: [{ text: "Queue" }], width: 40, baseline: 14 }], width: 40, height: 18 }

describe("a blend of two tones", () => {
  it("mixes the two by weight, a quarter of the way along", () => {
    expect(Mark.lerp(square("fg"), square("accent"), 0.25).fill).toEqual({ mix: [["fg", 0.75], ["accent", 0.25]] })
  })

  it("keeps a tone both marks have as its name, and gives the one tone left at either end", () => {
    expect(Mark.lerp(square("fg"), square("fg", { shape: { type: "box", x: 10, y: 0, width: 40, height: 40 } }), 0.5).fill).toBe("fg")
    expect(Mark.blend([square("fg"), square("accent")], [1, 0]).fill).toBe("fg")
  })

  it("mixes a fill coming in from none as clear, and a stroke a mark doesn't have as none", () => {
    expect(Mark.lerp(square(undefined), square("accent"), 0.5).fill).toEqual({ mix: [["none", 0.5], ["accent", 0.5]] })
    expect(Mark.lerp(square("bg", { stroke: "line" }), square("bg"), 0.2).stroke).toEqual({ mix: [["line", 0.8], ["none", 0.2]] })
  })

  it("mixes words from the tone each mark draws them in: a box's foreground, and text alone in its fill", () => {
    expect(Mark.lerp(square("bg", { words }), square("bg", { words, ink: "accent" }), 0.5).ink).toEqual({ mix: [["fg", 0.5], ["accent", 0.5]] })
    const text = (fill: string): Mark.Mark => ({ id: "t", role: "label", of: ["label"], shape: { type: "text", x: 0, y: 0, width: 40, height: 18 }, fill, words })
    const between = Mark.lerp(text("fg"), text("muted"), 0.5)
    expect(between.ink).toBeUndefined()
    expect(Mark.inkOf(between)).toEqual({ mix: [["fg", 0.5], ["muted", 0.5]] })
  })

  it("mixes three by weight, and a mix blended again by the tones in it", () => {
    expect(Mark.blend([square("fg"), square("accent"), square("bg")], [0.5, 0.3, 0.2]).fill).toEqual({ mix: [["fg", 0.5], ["accent", 0.3], ["bg", 0.2]] })
    const half = Mark.lerp(square("fg"), square("accent"), 0.5)
    expect(Mark.lerp(half, square("accent"), 0.5).fill).toEqual({ mix: [["fg", 0.25], ["accent", 0.75]] })
  })

  it("shows the mix in a frame of a motion, where the tone jumped halfway", () => {
    const plan = Motion.plan({ title: "", width: 40, height: 40, marks: [square("fg")] }, { title: "", width: 40, height: 40, marks: [square("accent")] }, { duration: 200, easing: "linear" })
    expect(Motion.frame(plan, 0.25).marks[0]?.fill).toEqual({ mix: [["fg", 0.75], ["accent", 0.25]] })
  })

  it("reads back from JSON as it was written", () => {
    const picture: Mark.Picture = { title: "", width: 40, height: 40, marks: [Mark.lerp(square("fg", { words }), square("accent", { words, ink: "muted", stroke: "line" }), 0.4)] }
    const json = Schema.encodeSync(Schema.fromJsonString(Picture.Picture))(picture)
    expect(Schema.decodeSync(Schema.fromJsonString(Picture.Picture))(json)).toEqual(picture)
  })
})

const FG = "var(--ed-fg,var(--ed0-fg,#18181b))"
const ACCENT = "var(--ed-accent,var(--ed0-accent,#c2410c))"
const BG = "var(--ed-bg,var(--ed0-bg,#ffffff))"

/** The fill the SVG string writes for a square of the tone given, in the theme's own colours, as a rasterizer reads it. */
const filled = (tone: Mark.Tone, theme: "light" | "dark"): string | undefined =>
  /<rect [^>]*fill="([^"]*)"/.exec(Svg.render({ title: "", width: 40, height: 40, marks: [square(tone)] }, { theme }))?.[1]

describe("a mix painted", () => {
  it("is color-mix() in sRGB for a browser, one for each tone after the first", () => {
    expect(Paint.tone({ mix: [["fg", 0.75], ["accent", 0.25]] })).toBe(`color-mix(in srgb,${FG} 75%,${ACCENT})`)
    // The first color-mix holds fg and accent by their shares of the two, and the second gives bg its own.
    expect(Paint.tone({ mix: [["fg", 0.5], ["accent", 0.3], ["bg", 0.2]] })).toBe(`color-mix(in srgb,color-mix(in srgb,${FG} 62.5%,${ACCENT}) 80%,${BG})`)
    expect(Paint.tone({ mix: [["none", 0.5], ["accent", 0.5]] })).toBe(`color-mix(in srgb,transparent 50%,${ACCENT})`)
  })

  it("is the colour itself for a rasterizer, mixed in sRGB with each colour weighed by its alpha", () => {
    // Halfway from #18181b to #c2410c, a channel at a time: 0x18 and 0xc2 make 0x6d, 0x18 and 0x41 make 0x2d, 0x1b and 0x0c make 0x14.
    expect(filled({ mix: [["fg", 0.5], ["accent", 0.5]] }, "light")).toBe("#6d2d14")
    // Clear weighs nothing, so accent keeps its colour at half its alpha.
    expect(filled({ mix: [["none", 0.5], ["accent", 0.5]] }, "light")).toBe("rgba(194, 65, 12, 0.5)")
    // frame-bg is rgba(39, 39, 42, 0.6) in dark: with bg, #18181b, the alpha is 0.8 and the colour leans to bg's.
    expect(filled({ mix: [["frame-bg", 0.5], ["bg", 0.5]] }, "dark")).toBe("rgba(30, 30, 33, 0.8)")
  })

  it("takes the tone that weighs most for a rasterizer where a tone in the mix has no known colour", () => {
    // brand weighs most and has no colour a rasterizer knows, so it is drawn as any tone the SVG string doesn't know
    // is, in the words' colour; where accent weighs most it is accent's own colour, #fb923c in dark.
    expect(filled({ mix: [["brand", 0.7], ["accent", 0.3]] }, "light")).toBe("currentColor")
    expect(filled({ mix: [["brand", 0.3], ["accent", 0.7]] }, "dark")).toBe("#fb923c")
  })

  it("reads the colours a page or a source writes: hex of three, four, six and eight digits, rgb(), rgba() and transparent", () => {
    // Words styled in a colour, as Mermaid's `style a color:#333` styles them, are measured against what they sit
    // on, here the page alone: white in light and #18181b in dark. A colour laid over white by its alpha is worked
    // out here a channel at a time.
    const measured = (css: string): readonly [light: number | undefined, dark: number | undefined] => {
      const [found] = Paint.contrasts({ title: "", width: 40, height: 18, marks: [{ id: "w", role: "label", of: ["label"], shape: { type: "text", x: 0, y: 0, width: 40, height: 18 }, words, style: { fill: css } }] })
      return [found?.light, found?.dark]
    }
    const onWhite = (red: number, green: number, blue: number): number => Math.round(Paint.contrast([red, green, blue, 1], [255, 255, 255, 1]) * 100) / 100
    expect(measured("#fff")).toEqual([1, Math.round(Paint.contrast([255, 255, 255, 1], [24, 24, 27, 1]) * 100) / 100])
    // Black at 0x88 of 0xff over white is 0x77, 119.
    expect(measured("#0008")[0]).toBe(onWhite(119, 119, 119))
    expect(measured("#C2410C")[0]).toBe(onWhite(194, 65, 12))
    // 244 at 0.6 over white is 248.4, and 245 is 249.
    expect(measured("rgba(244, 244, 245, 0.6)")[0]).toBe(onWhite(248.4, 248.4, 249))
    // 1, 2 and 3 at a half over white are 128, 128.5 and 129.
    expect(measured("rgb(1 2 3 / 0.5)")[0]).toBe(onWhite(128, 128.5, 129))
    expect(measured("transparent")).toEqual([1, 1])
    // A colour it can't read leaves the words unmeasured, never guessed.
    expect(measured("hsl(10, 50%, 50%)")).toEqual([undefined, undefined])
    expect(measured("rebeccapurple")).toEqual([undefined, undefined])
  })

  it("draws a mark between two tones in the mix, in the SVG string and its PNG's light colours", () => {
    const picture: Mark.Picture = { title: "Half", width: 40, height: 40, marks: [Mark.lerp(square("fg"), square("accent"), 0.5)] }
    expect(Svg.render(picture)).toContain(`fill="color-mix(in srgb,${FG} 50%,${ACCENT})"`)
    expect(Svg.render(picture, { theme: "light" })).toContain('fill="#6d2d14"')
  })

  it("writes a mark of one tone as it did", () => {
    const picture: Mark.Picture = { title: "One", width: 40, height: 40, marks: [square("accent", { stroke: "line", words })] }
    expect(Svg.render(picture)).not.toContain("color-mix")
  })
})
