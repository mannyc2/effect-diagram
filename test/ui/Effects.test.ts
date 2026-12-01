/**
 * Paints and effects on a mark: a gradient fill, an opacity mask, a blur, a glow and grain. Paint writes each as
 * SVG's own gradient, mask, filter and pattern, in the mark's group and in its own box's coordinates, so the board
 * and the SVG string draw it alike. resvg draws the SVG string here and the pixels are read with no browser; a script
 * outside the gates (the lane's handoff) held resvg to Chromium and WebKit.
 */
import { Resvg } from "@resvg/resvg-js"
import { Html, HtmlServer } from "@effect/ui/html"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Window } from "happy-dom"
import { Mark, Paint, Picture, Svg } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Marks } from "effect-diagram/ui"

const square = (extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id: "a", role: "node", of: ["nodes", 0], shape: { type: "box", x: 20, y: 10, width: 100, height: 40 }, fill: "accent", ...extra })

const picture = (...marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "Effects", width: 140, height: 60, marks })

/** The elements of one tag in an SVG string, each as its attributes by name. */
const tags = (svg: string, tag: string): ReadonlyArray<Readonly<Record<string, string>>> =>
  [...svg.matchAll(new RegExp(`<${tag} ([^>]*?)/?>`, "g"))].map((match) => Object.fromEntries([...(match[1] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g)].map((pair) => [pair[1] ?? "", pair[2] ?? ""])))

/** What resvg draws of a picture in light, on white. */
const drawnBy = (drawn: Mark.Picture) => new Resvg(Svg.render(drawn, { theme: "light", background: "bg" }), { fitTo: { mode: "zoom", value: 1 } }).render()

/** The colour resvg draws at a point of a picture drawn in light, on white. */
const pixel = (drawn: Mark.Picture, x: number, y: number): readonly [number, number, number] => {
  const image = drawnBy(drawn)
  const at = (Math.round(y) * image.width + Math.round(x)) * 4
  return [image.pixels[at] ?? 0, image.pixels[at + 1] ?? 0, image.pixels[at + 2] ?? 0]
}

/** The green of each pixel resvg draws in a box of a picture, row by row. */
const greens = (drawn: Mark.Picture, box: Readonly<{ x: number; y: number; width: number; height: number }>): ReadonlyArray<number> => {
  const image = drawnBy(drawn)
  return Array.from({ length: box.width * box.height }, (_, index) => image.pixels[((box.y + Math.floor(index / box.width)) * image.width + box.x + (index % box.width)) * 4 + 1] ?? 0)
}

const GRADIENT: Mark.Gradient = { stops: [{ at: 0, tone: "series-1" }, { at: 1, tone: "series-2" }] }

describe("a gradient", () => {
  it("runs across the mark's own box, left to right unless an angle turns it, and fills its shape", () => {
    const svg = Svg.render(picture(square({ gradient: GRADIENT })))
    const [line] = tags(svg, "linearGradient")
    expect(line).toMatchObject({ gradientUnits: "userSpaceOnUse", x1: "20", y1: "30", x2: "120", y2: "30" })
    expect(tags(svg, "rect").at(-1)?.["fill"]).toBe(`url(#${line?.["id"]})`)
    expect(tags(svg, "stop")).toEqual([
      { offset: "0", "stop-color": "var(--ed-series-1,var(--ed0-series-1,#4e79a7))" },
      { offset: "1", "stop-color": "var(--ed-series-2,var(--ed0-series-2,#f28e2b))" }
    ])
    // At 90 degrees it runs top to bottom, and at 45 from corner to corner of the box's own shape.
    expect(tags(Svg.render(picture(square({ gradient: { ...GRADIENT, angle: 90 } }))), "linearGradient")[0]).toMatchObject({ x1: "70", y1: "10", x2: "70", y2: "50" })
  })

  it("is drawn by resvg from the first stop's colour at the box's left to the last's at its right", () => {
    const drawn = picture(square({ gradient: GRADIENT }))
    // series-1 is #4e79a7 and series-2 #f28e2b in light: a pixel in from each side is within a few steps of each.
    const [left, right] = [pixel(drawn, 21, 30), pixel(drawn, 119, 30)]
    expect(left.map((value, index) => Math.abs(value - [0x4e, 0x79, 0xa7][index]!))).toSatisfy((off: ReadonlyArray<number>) => off.every((value) => value <= 3))
    expect(right.map((value, index) => Math.abs(value - [0xf2, 0x8e, 0x2b][index]!))).toSatisfy((off: ReadonlyArray<number>) => off.every((value) => value <= 3))
  })

  it("writes each stop's tone as its colour for a rasterizer", () => {
    expect(tags(Svg.render(picture(square({ gradient: GRADIENT })), { theme: "dark" }), "stop").map((stop) => stop["stop-color"])).toEqual(["#7aa6d6", "#f7a85a"])
  })
})

describe("an opacity mask", () => {
  const faded = square({ mask: { stops: [{ at: 0, opacity: 1 }, { at: 1, opacity: 0 }] } })

  it("fades the mark across its box, in a region grown by its stroke so the stroke shows", () => {
    const svg = Svg.render(picture(faded))
    const [mask] = tags(svg, "mask")
    expect(mask).toMatchObject({ maskUnits: "userSpaceOnUse", x: "19", y: "9", width: "102", height: "42" })
    expect(svg).toContain(`<g class="ed-m ed-node" data-mark="ed-a" mask="url(#${mask?.["id"]})">`)
    expect(tags(svg, "stop")).toEqual([{ offset: "0", "stop-color": "#fff", "stop-opacity": "1" }, { offset: "1", "stop-color": "#fff", "stop-opacity": "0" }])
  })

  it("is drawn by resvg with all of the mark at its left and none of it at its right", () => {
    // accent is #c2410c in light, and the page is white.
    expect(pixel(picture(faded), 21, 30)[1]).toBeLessThan(0x41 + 8)
    expect(Math.min(...pixel(picture(faded), 119, 30))).toBeGreaterThanOrEqual(250)
  })
})

describe("a blur and a glow", () => {
  it("are one filter, the blur and then the glow, in a region grown by three times both and the stroke", () => {
    const svg = Svg.render(picture(square({ blur: 2, glow: { tone: "accent", blur: 4, opacity: 0.8 } })))
    const [filter] = tags(svg, "filter")
    // 1 for the stroke, and 3 times 2 and 4.
    expect(filter).toMatchObject({ filterUnits: "userSpaceOnUse", x: "1", y: "-9", width: "138", height: "78" })
    expect(svg).toMatch(/<filter [^>]*><feGaussianBlur stdDeviation="2"\/><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="var\(--ed-accent[^"]*" flood-opacity="0.8"\/><\/filter>/)
    expect(svg).toContain(`filter="url(#${filter?.["id"]})"`)
  })

  it("is drawn by resvg: a blur softens the box's edge, and a glow lights the page around it", () => {
    const sharp = picture(square())
    // Just inside the box's left edge, a blur lets the white page in; just outside it, a glow tints the page.
    expect(pixel(picture(square({ blur: 3 })), 21, 30)[1]).toBeGreaterThan(pixel(sharp, 21, 30)[1] + 40)
    expect(pixel(picture(square({ glow: { tone: "accent", blur: 4 } })), 17, 30)[1]).toBeLessThan(pixel(sharp, 17, 30)[1] - 20)
  })
})

describe("grain", () => {
  it("is a tile of dots, dark and light, laid over the shape as the shape again with no stroke, from the box's corner on a whole pixel", () => {
    const svg = Svg.render(picture(square({ stroke: "line", grain: 0.3, shape: { type: "box", x: 20.4, y: 10, width: 100, height: 40 } })))
    const [tile] = tags(svg, "pattern")
    expect(tile).toMatchObject({ patternUnits: "userSpaceOnUse", x: "20", y: "10", width: "32", height: "32" })
    expect(tags(svg, "path").map((path) => [path["fill"], path["fill-opacity"]])).toEqual([["#000", "0.3"], ["#fff", "0.3"]])
    expect(tags(svg, "rect").at(-1)).toMatchObject({ x: "20.4", fill: `url(#${tile?.["id"]})`, stroke: "none" })
  })

  it("is drawn by resvg as darker and lighter pixels over the fill, the same pixels wherever the mark moves", () => {
    const plain = greens(picture(square()), { x: 24, y: 14, width: 90, height: 30 })
    const grained = greens(picture(square({ grain: 0.4 })), { x: 24, y: 14, width: 90, height: 30 })
    // accent's green is 0x41 in light: a dark dot at 0.4 takes it to 39, a light one to 141.
    expect(grained.filter((green, index) => green < (plain[index] ?? 0) - 20).length).toBeGreaterThan(100)
    expect(grained.filter((green, index) => green > (plain[index] ?? 0) + 20).length).toBeGreaterThan(100)
    expect(greens(picture(Mark.move(square({ grain: 0.4 }), 10, 0)), { x: 34, y: 14, width: 90, height: 30 })).toEqual(grained)
  })

  it("lays none over a mark with no area, such as a line", () => {
    const line: Mark.Mark = { id: "l", role: "line", of: ["edges", 0], shape: { type: "path", segments: [["M", 0, 0], ["L", 100, 0]] }, stroke: "line", grain: 0.5 }
    expect(Svg.render(picture(line))).not.toContain("<pattern")
  })
})

describe("the ids of a mark's effects", () => {
  const ids = (svg: string) => [...svg.matchAll(/ id="(ed-fx-[^"]+)"/g)].map((match) => match[1])

  it("come from what each draws, after the prefix, so the same effect shares an id and a moved one doesn't", () => {
    const one = Svg.render(picture(square({ gradient: GRADIENT })))
    expect(ids(one)).toEqual(ids(Svg.render(picture(square({ gradient: GRADIENT }), square({ id: "b", fill: "bg" })))))
    const moved = Mark.move(square({ gradient: GRADIENT }), 10, 0)
    expect(ids(Svg.render(picture(moved)))).not.toEqual(ids(one))
    expect(Paint.mark(square({ gradient: GRADIENT }), { idPrefix: "board-1-" }).children[0]).toMatchObject({ tag: "defs", children: [{ attrs: { id: expect.stringMatching(/^board-1-fx-/) } }] })
  })

  it("stay apart on a contact sheet, where two cells hold a mark of one id at two places", () => {
    const drawn = picture(square({ gradient: GRADIENT }))
    const sheet = Svg.render(Drag.sheet(drawn, [{ label: "A", state: null, picture: drawn, changes: "" }]))
    const [first, second] = ids(sheet)
    expect(first).not.toBe(second)
    expect(sheet).toContain(`fill="url(#${first})"`)
    expect(sheet).toContain(`fill="url(#${second})"`)
  })
})

describe("effects on a mark", () => {
  it("turn with the mark, since each is in the mark's own box", () => {
    const turned = square({ gradient: GRADIENT, turn: { angle: 30, x: 70, y: 30 } })
    expect(tags(Svg.render(picture(turned)), "linearGradient")[0]).toEqual(tags(Svg.render(picture(square({ gradient: GRADIENT }))), "linearGradient")[0])
  })

  it("blend a blur and grain by weight, and take a gradient, a mask and a glow from the heaviest", () => {
    const blurred = square({ blur: 4, glow: { tone: "accent", blur: 2 }, grain: 0.4 })
    const plain = square({ gradient: GRADIENT })
    const half = Mark.lerp(blurred, plain, 0.25)
    expect(half.blur).toBe(3)
    expect(half.grain).toBeCloseTo(0.3, 6)
    expect(half.glow).toEqual(blurred.glow)
    expect(half.gradient).toBeUndefined()
    expect(Mark.lerp(blurred, plain, 0.75).gradient).toEqual(GRADIENT)
  })

  it("read back from JSON as they were written", () => {
    const drawn = picture(square({ gradient: { angle: 45, stops: [{ at: 0, tone: "bg", opacity: 0.5 }, { at: 1, tone: "fg" }] }, mask: { angle: 90, stops: [{ at: 0.2, opacity: 1 }, { at: 1, opacity: 0 }] }, blur: 1.5, glow: { tone: "accent", blur: 3, opacity: 0.6 }, grain: 0.25 }))
    const codec = Schema.fromJsonString(Picture.Picture)
    expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)(drawn))).toEqual(drawn)
  })

  it("are drawn on a board as the SVG string writes them: the same defs, attributes and references", () => {
    const value = square({ gradient: GRADIENT, mask: { stops: [{ at: 0, opacity: 1 }, { at: 1, opacity: 0.2 }] }, blur: 1, glow: { tone: "accent", blur: 3 }, grain: 0.2 })
    const Page = Html.component({ name: "MarkPage", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => h.el("svg").children(Marks.mark(value, h))
    })
    const { html } = Effect.runSync(HtmlServer.renderToHtml(Page, {}, { budget: 0 }))
    const win = new Window()
    win.document.body.innerHTML = html
    // Each element as its tag and attributes, in order, from the rendered Effect UI DOM and from Paint's tree.
    const fromDom = (el: Element): ReadonlyArray<string> => {
      const attrs = Object.fromEntries(Array.from(el.attributes).filter((attr) => attr.name !== "class").map((attr) => [attr.name, attr.value]))
      return [`${el.tagName} ${JSON.stringify(attrs)}`, ...Array.from(el.children).flatMap(fromDom)]
    }
    const fromTree = (element: Paint.Element | Paint.Trusted | string): ReadonlyArray<string> =>
      typeof element === "string" || Paint.isTrusted(element)
        ? []
        : [`${element.tag} ${JSON.stringify(Object.fromEntries(Object.entries(element.attrs).filter(([key]) => key !== "class")))}`, ...element.children.flatMap(fromTree)]
    const svgEl = win.document.querySelector("svg")!
    const board = fromDom(svgEl as unknown as Element)
    const drawnParts = /^(defs|linearGradient|stop|mask|rect|filter|fe|pattern|path)/i
    const normalize = (lines: ReadonlyArray<string>) => lines.filter((line) => drawnParts.test(line)).map((line) => line.toLowerCase())
    expect(normalize(board)).toEqual(normalize(fromTree(Paint.mark(value))))
    expect(board.some((line) => /^fedropshadow/i.test(line))).toBe(true)
    expect(board.some((line) => /^pattern/i.test(line))).toBe(true)
  })

  it("leave a mark with none drawn as it was, with no defs", () => {
    expect(Svg.render(picture(square()))).not.toContain("<defs")
  })
})
