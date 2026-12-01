/**
 * Words against what they sit on, as WCAG's contrast ratio, in light and dark, read from a picture with no
 * browser: the tone table once, a node's own style, a frame that lets the page through, large words, and the
 * grounds the check leaves unmeasured because it can't be certain of them.
 */
import { describe, expect, it } from "@effect/vitest"
import { type Mark, Paint } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"

type Theme = "light" | "dark"

/** A colour written as a hex of six digits: its red, green and blue, and an alpha of 1. Any other is no tone here. */
const rgbaOf = (hex: string): readonly [number, number, number, number] => {
  const pairs = /^#([0-9a-f]{6})$/i.exec(hex)?.[1]?.match(/../g)
  if (pairs === undefined || pairs === null) throw new Error(`${hex} is not a colour of six hex digits`)
  const [red = 0, green = 0, blue = 0] = pairs.map((pair) => parseInt(pair, 16))
  return [red, green, blue, 1]
}

/** The colour a named tone is in a theme, as Paint's table of tones gives it. */
const toneOf = (name: string, theme: Theme): readonly [number, number, number, number] => rgbaOf(Paint.tone(name, theme))

const words = (size = 14, text = "Queue"): Mark.Words => ({ size, lineHeight: size * 1.3, align: "middle", lines: [{ runs: [{ text }], width: 40, baseline: size }], width: 40, height: size * 1.3 })

const picture = (marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "", width: 200, height: 100, marks })

const box = (id: string, fill: Mark.Mark["fill"], extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id, role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 120, height: 60 }, ...(fill === undefined ? {} : { fill }), ...extra })

const label = (id: string, extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id, role: "node-label", of: ["nodes", 0, "label"], shape: { type: "text", x: 20, y: 20, width: 80, height: 20 }, fill: "fg", words: words(), ...extra })

describe("contrast", () => {
  it("is 21 to 1 from black to white, and WCAG's 4.48 for #777 on white", () => {
    expect(Paint.contrast([0, 0, 0, 1], [255, 255, 255, 1])).toBeCloseTo(21, 5)
    expect(Paint.contrast([0x77, 0x77, 0x77, 1], [255, 255, 255, 1])).toBeCloseTo(4.48, 2)
  })

  it("measures a node's words on its own fill, in light and in dark, and finds nothing low", () => {
    const drawn = picture([box("node:a", "bg"), label("node:a:label")])
    expect(Paint.contrasts(drawn)).toEqual([{ id: "node:a:label", least: 4.5, light: 17.72, dark: 16.12 }])
    expect(Paint.contrastProblems(drawn)).toEqual([])
  })

  it("warns of muted words on raised in light, 4.4 to 1, and only in light", () => {
    const drawn = picture([box("node:a", "raised"), label("node:a:label", { fill: "muted" })])
    expect(Paint.contrastProblems(drawn).map((problem) => [problem.code, problem.path, problem.what])).toEqual([
      ["low-contrast", "nodes[0].label", 'The words of "node:a:label" are 4.4 to 1 against what they sit on, in light']
    ])
  })

  it("reads a node's own style: a white fill under the foreground's words is fine in light and 1.1 to 1 in dark", () => {
    const drawn = picture([box("node:a", "bg", { style: { fill: "#fff" } }), label("node:a:label")])
    expect(Paint.contrasts(drawn)).toEqual([{ id: "node:a:label", least: 4.5, light: 17.72, dark: 1.1 }])
    expect(Paint.contrastProblems(drawn)[0]?.what).toBe('The words of "node:a:label" are 1.1 to 1 against what they sit on, in dark')
  })

  it("reads the words' own colour from their style, as Mermaid's color is written on a node's words", () => {
    const drawn = picture([box("node:a", "bg", { style: { fill: "#000000" } }), label("node:a:label", { style: { fill: "#333" } })])
    expect(Paint.contrastProblems(drawn)[0]?.what).toBe('The words of "node:a:label" are 1.66 to 1 against what they sit on, in light and dark')
  })

  it("lays a frame's see-through fill over the page under it", () => {
    const frame: Mark.Mark = { id: "frame:g", role: "frame", of: ["groups", 0], shape: { type: "box", x: 0, y: 0, width: 200, height: 100 }, fill: "frame-bg" }
    const [measured] = Paint.contrasts(picture([frame, label("frame:g:label", { fill: "muted" })]))
    // frame-bg is zinc-100 at 0.6 over white in light: #f8f8f9, against muted's #71717a.
    const ground = rgbaOf("#f8f8f9")
    expect(measured?.light).toBeCloseTo(Paint.contrast(rgbaOf("#71717a"), ground), 1)
  })

  it("asks 3 to 1 of words 24 pixels high, or 18.66 and bold", () => {
    const at = (size: number, weight?: number) => Paint.contrasts(picture([label("t", { words: { ...words(size), ...(weight === undefined ? {} : { weight }) } })]))[0]?.least
    expect([at(14), at(24), at(19), at(19, 600)]).toEqual([4.5, 3, 4.5, 3])
  })

  it("leaves unmeasured words over a path's area, an image, a part of a box, or a tone with no known colour", () => {
    const wedge: Mark.Mark = { id: "slice", role: "slice", of: ["slices", 0], shape: { type: "path", segments: [["M", 0, 0], ["L", 200, 0], ["L", 0, 100], ["Z"]] }, fill: "series-1" }
    const image: Mark.Mark = { id: "img", role: "node-image", of: ["nodes", 0, "image"], shape: { type: "box", x: 0, y: 0, width: 200, height: 100 }, fill: "none", image: { href: "a.png" } }
    const part: Mark.Mark = box("half", "accent", { shape: { type: "box", x: 0, y: 0, width: 50, height: 60 } })
    for (const under of [wedge, image, part, box("brand", "brand")]) expect(Paint.contrasts(picture([under, label("t")]))).toEqual([{ id: "t", least: 4.5 }])
  })

  it("finds nothing low in LabelsBank's links as the board draws them", () => {
    expect(Paint.contrastProblems(Flowchart.type.draw(LabelsBank.links))).toEqual([])
  })

  it("finds a source's style that puts light words on a white box in dark", () => {
    const styled = Flowchart.make({ title: "Styled", nodes: { a: { label: "Plain" }, b: { label: "White", style: { fill: "#ffffff" } } }, edges: [{ from: "a", to: "b" }] })
    expect(Paint.contrastProblems(Flowchart.type.draw(styled)).map((problem) => problem.path)).toEqual(["nodes[1].label"])
  })
})

/**
 * The tone table, once: each tone a type draws words in, on each tone a type fills a ground with, in light and
 * dark, and the pairs under 4.5 to 1. The series tones are a chart's, and no type writes words on them in the
 * foreground's tone in dark, where they fail; a change to `TONES` changes this list.
 */
describe("the tone table", () => {
  const INKS = ["fg", "muted", "accent", "on-accent"]
  const GROUNDS = ["bg", "raised", "accent", ...Array.from({ length: 12 }, (_, index) => `series-${index + 1}`)]
  const low = (theme: Theme) =>
    INKS.flatMap((ink) =>
      GROUNDS.flatMap((ground) => {
        const value = Paint.contrast(toneOf(ink, theme), toneOf(ground, theme))
        return value < Paint.CONTRAST_LEAST.words && ink !== ground ? [`${ink} on ${ground}`] : []
      })
    )

  it("holds the words a diagram draws to 4.5 to 1 on the page and on raised, but muted on raised in light", () => {
    const plain = (theme: Theme) => low(theme).filter((pair) => /on (bg|raised)$/.test(pair) && !pair.startsWith("on-accent"))
    expect(plain("light")).toEqual(["muted on raised"])
    expect(plain("dark")).toEqual([])
    expect(low("light")).toContain("fg on accent")
    expect(low("dark").filter((pair) => pair.startsWith("on-accent on accent"))).toEqual([])
  })

  it("lists the pairs on the series tones under 4.5 to 1", () => {
    const series = (theme: Theme, ink: string) => low(theme).filter((pair) => pair.startsWith(`${ink} on series-`)).map((pair) => pair.replace(`${ink} on `, ""))
    expect(series("light", "fg")).toEqual(["series-1", "series-9", "series-11"])
    expect(series("dark", "fg")).toEqual(GROUNDS.filter((ground) => ground.startsWith("series-")))
    expect(series("light", "on-accent")).toEqual(["series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8", "series-9", "series-10", "series-12"])
  })
})
