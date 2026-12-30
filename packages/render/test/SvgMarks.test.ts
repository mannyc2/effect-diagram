/** Each kind of mark as the element `Svg.write` draws it with: its place, its lines, its map, what holds it, its words. */
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import {
  colourOf,
  drawn,
  holding,
  inside,
  named,
  path,
  rect,
  sceneOf,
  tagged,
  text,
  words,
  written,
  writtenMark
} from "./svgText.ts"

/** An element's attributes but the ones that say which mark it is. */
const shapeOf = (mark: Scene.Mark) => {
  const { id: _id, "data-mark": _mark, ...attributes } = writtenMark(mark).own.attributes
  return [writtenMark(mark).own.name, attributes]
}

describe("a mark's place and size", () => {
  const icon: Scene.Icon = { _tag: "Icon", id: "i", role: "decoration", x: 7, y: 9, size: 20, name: "★" }
  const oval: Scene.Ellipse = { _tag: "Ellipse", id: "o", role: "node", cx: 50, cy: 40, rx: 21, ry: 13 }
  const cases: ReadonlyArray<readonly [string, Scene.Mark, string, Record<string, string>]> = [
    ["a box", rect(), "rect", { x: "11", y: "23", width: "60", height: "40", fill: "none" }],
    ["a box with round corners", rect({ radius: 7 }), "rect", {
      x: "11",
      y: "23",
      width: "60",
      height: "40",
      rx: "7",
      fill: "none"
    }],
    ["a box whose corners are rounder than half its height", rect({ radius: 90 }), "rect", {
      x: "11",
      y: "23",
      width: "60",
      height: "40",
      rx: "20",
      fill: "none"
    }],
    ["a box whose corners are rounder than half its width", rect({ radius: 90, width: 18 }), "rect", {
      x: "11",
      y: "23",
      width: "18",
      height: "40",
      rx: "9",
      fill: "none"
    }],
    ["a box with corners of less than no radius", rect({ radius: -3 }), "rect", {
      x: "11",
      y: "23",
      width: "60",
      height: "40",
      fill: "none"
    }],
    ["an ellipse", oval, "ellipse", { cx: "50", cy: "40", rx: "21", ry: "13", fill: "none" }],
    ["an ellipse of less than no size", { ...oval, rx: -1, ry: -2 }, "ellipse", {
      cx: "50",
      cy: "40",
      rx: "0",
      ry: "0",
      fill: "none"
    }],
    // A glyph stands on its baseline, four fifths down its box: 9 + 20 × 0.8 = 25.
    ["an icon", icon, "text", { x: "7", y: "25", "font-size": "20" }],
    ["an icon of less than no size", { ...icon, size: -5 }, "text", { x: "7", y: "9", "font-size": "0" }]
  ]
  for (const [what, mark, tag, attributes] of cases) {
    it(`is written for ${what}`, () => {
      expect(shapeOf(mark)).toEqual([tag, attributes])
    })
  }

  it("is written to a hundredth of a px", () => {
    const { own } = writtenMark(rect({ x: -0.004, y: 1.2349, width: 1e6 + 0.126, height: 0.004 }))
    expect([own.attributes["x"], own.attributes["y"], own.attributes["width"], own.attributes["height"]]).toEqual(
      ["0", "1.23", "1000000.13", "0"]
    )
  })

  it("is 0 where it is no number, and nothing says NaN or Infinity", () => {
    const svg = Svg.write(
      sceneOf([rect({ x: Number.NaN, y: Infinity, transform: [1, 0, 0, 1, Number.NaN, -Infinity] })])
    )
    expect(svg).toContain(`x="0" y="0"`)
    expect(svg).toContain(`matrix(1 0 0 1 0 0)`)
    expect(svg).not.toMatch(/NaN|Infinity/)
  })

  it("names the icon it draws in the palette's quiet ink, when the palette has one", () => {
    const quiet = { text2: { light: "#777" } }
    const { own, root } = writtenMark(icon, { palette: quiet })
    expect([words(own), colourOf(root, own, "fill")]).toEqual(["★", "var(--ed-text2)"])
    const bare = writtenMark(icon, { palette: {} })
    expect(colourOf(bare.root, bare.own, "fill")).toBeUndefined()
  })
})

describe("an outline", () => {
  const d = (...contours: ReadonlyArray<Scene.Contour>) =>
    writtenMark(path(Scene.cubicOutline(contours))).own.attributes["d"]

  it("is written segment by segment, a curve with both its handles", () => {
    expect(d({ points: [1, 2, 3, 14, 5, 16, 7, 8, 9, 30, 11, 32, 13, 4], closed: false })).toBe(
      "M1 2C3 14 5 16 7 8C9 30 11 32 13 4"
    )
  })

  it("closes only a contour that is closed, each contour a run of its own", () => {
    expect(d({ points: [0, 0, 1, 9, 2, 9, 3, 0], closed: true }, { points: [5, 5, 6, 9, 7, 9, 8, 5], closed: false }))
      .toBe("M0 0C1 9 2 9 3 0ZM5 5C6 9 7 9 8 5")
  })

  // The chord runs 100 px along x, so a handle is as far off it as its y.
  const straight: ReadonlyArray<readonly [string, ReadonlyArray<number>, string]> = [
    ["a line where both handles lie on it", [30, 0, 60, 0], "L100 0"],
    ["a line where the handles are less than a hundredth of a px off", [30, 0.009, 60, -0.009], "L100 0"],
    ["a curve where only the first handle is off it", [30, 0.02, 60, 0], "C30 0.02 60 0 100 0"],
    ["a curve where only the second handle is off it", [30, 0, 60, 0.02], "C30 0 60 0.02 100 0"],
    ["a curve where the first handle is on its line but before its start", [-50, 0, 60, 0], "C-50 0 60 0 100 0"],
    ["a curve where the second handle is on its line but past its end", [30, 0, 150, 0], "C30 0 150 0 100 0"]
  ]
  for (const [what, handles, segment] of straight) {
    it(`is ${what}`, () => {
      expect(d({ points: [0, 0, ...handles, 100, 0], closed: false })).toBe(`M0 0${segment}`)
    })
  }

  it("is a line for a chord neither level nor upright whose handles lie on it", () => {
    expect(d({ points: [10, 20, 13, 24, 16, 28, 19, 32], closed: false })).toBe("M10 20L19 32")
  })

  it("is a curve where it comes back to where it began, or to a hair beside it", () => {
    expect(d({ points: [10, 10, 50, -20, 50, 40, 10, 10], closed: false })).toBe("M10 10C50 -20 50 40 10 10")
    expect(d({ points: [10, 10, 50, -20, 50, 40, 10.0001, 10], closed: false })).toBe("M10 10C50 -20 50 40 10 10")
  })

  it("is a line of no length where its ends and its handles are one place", () => {
    expect(d({ points: [5, 6, 5, 6, 5, 6, 5, 6], closed: false })).toBe("M5 6L5 6")
  })

  it("draws nothing for a contour with no point, a move for one with no segment", () => {
    expect(d({ points: [], closed: true })).toBe("")
    expect(d({ points: [4, 5], closed: false })).toBe("M4 5")
  })

  it("says its fill rule only where it is by parity", () => {
    const outline = [{ points: [0, 0, 1, 9, 2, 9, 3, 0], closed: true }]
    expect(writtenMark(path(Scene.cubicOutline(outline, "evenodd"))).own.attributes["fill-rule"]).toBe("evenodd")
    expect(writtenMark(path(Scene.cubicOutline(outline, "nonzero"))).own.attributes["fill-rule"]).toBeUndefined()
  })
})

describe("words", () => {
  const lines = (mark: Scene.Text) =>
    Array.map(
      inside(writtenMark(mark).own),
      (n) => [words(n), n.attributes["x"], n.attributes["y"], n.attributes["textLength"]]
    )

  it("are written a line each, a line's height below the one before, as wide as they were measured", () => {
    // No line height given is 1.25 of the size: 31, then 31 + 12.5.
    expect(lines(text())).toEqual([["one", "17", "31", "30"], ["two more", "17", "43.5", "44"]])
    expect(lines(text({ font: { family: "Inter", size: 10, lineHeight: 2 } }))).toEqual([
      ["one", "17", "31", "30"],
      ["two more", "17", "51", "44"]
    ])
  })

  it("stretch their glyphs with their spaces to the width they were measured", () => {
    expect(Array.map(inside(writtenMark(text()).own), (n) => n.attributes["lengthAdjust"])).toEqual(
      ["spacingAndGlyphs", "spacingAndGlyphs"]
    )
  })

  it("are held to no width where a line has none", () => {
    const [first, second, third] = inside(writtenMark(text({ lines: ["a", "b", "c"], widths: [0, -4] })).own)
    for (const line of [first, second, third]) {
      expect([line?.attributes["textLength"], line?.attributes["lengthAdjust"]]).toEqual([undefined, undefined])
    }
  })

  it("stand on one place where their size is less than nothing", () => {
    const { own } = writtenMark(text({ font: { family: "Inter", size: -10 } }))
    expect([own.attributes["font-size"], ...Array.map(inside(own), (n) => n.attributes["y"])]).toEqual([
      "0",
      "31",
      "31"
    ])
  })

  for (const [anchor, said] of [["start", undefined], ["middle", "middle"], ["end", "end"]] as const) {
    it(`say where a line sits at its x when that is its ${anchor}: ${said ?? "nothing, as it is SVG's own"}`, () => {
      expect(writtenMark(text({ anchor })).own.attributes["text-anchor"]).toBe(said)
    })
  }

  it("say a weight and a style only where they are not the plain ones", () => {
    const said = (font: Partial<Scene.Text["font"]>) => {
      const { attributes } = writtenMark(text({ font: { family: "Inter", size: 10, ...font } })).own
      return [attributes["font-size"], attributes["font-weight"], attributes["font-style"]]
    }
    expect(said({})).toEqual(["10", undefined, undefined])
    expect(said({ weight: 400, style: "normal" })).toEqual(["10", undefined, undefined])
    expect(said({ weight: 650, style: "italic" })).toEqual(["10", "650", "italic"])
  })

  it("take the palette's ink where they are given none", () => {
    const { own, root } = writtenMark(text(), { palette: { text: { light: "#222" }, text2: { light: "#777" } } })
    expect(colourOf(root, own, "fill")).toBe("var(--ed-text)")
  })

  it("name a face only where it is not the drawing's, which is its first words'", () => {
    const second = text({ id: "other", font: { family: "Fira \"Code\"", size: 10 } })
    const root = written(sceneOf([rect(), text(), second, text({ id: "none", font: { family: "", size: 10 } })]))
    expect(Array.map(["words", "other", "none"], (id) => drawn(root, id).attributes["style"])).toEqual([
      undefined,
      "font-family:'Fira Code', ui-monospace, monospace",
      undefined
    ])
    expect(words(tagged(root, "style")[0] ?? root)).toContain("--ed-face:\"Inter\", system-ui, sans-serif")
  })
})

describe("a mark's lines", () => {
  const said = (paint: Scene.Paint) => {
    const { own, root } = writtenMark(rect({ paint }))
    return { own: own.attributes, stroke: colourOf(root, own, "stroke") }
  }

  it("are 1 px wide unless given, and have no width where they have no colour", () => {
    expect(said({ stroke: "ink" })).toMatchObject({ stroke: "var(--ed-ink)", own: { "stroke-width": "1" } })
    expect(said({ stroke: "ink", strokeWidth: 2.5 }).own["stroke-width"]).toBe("2.5")
    for (const stroke of ["none", "no-token-of-mine;", undefined]) {
      expect([stroke, said({ stroke, strokeWidth: 3 }).own["stroke-width"]]).toEqual([stroke, undefined])
      expect(said({ stroke, strokeWidth: 3 }).stroke).toBeUndefined()
    }
  })

  it("carry their dashes, where these start, and how they end", () => {
    expect(said({ stroke: "ink", dash: [4, 2.125, 1], dashOffset: -3, cap: "round" }).own).toMatchObject({
      "stroke-dasharray": "4 2.13 1",
      "stroke-dashoffset": "-3",
      "stroke-linecap": "round"
    })
    const plain = said({ stroke: "ink", dash: [] }).own
    expect([plain["stroke-dasharray"], plain["stroke-dashoffset"], plain["stroke-linecap"]]).toEqual(
      [undefined, undefined, undefined]
    )
  })

  it("keep their width however they are zoomed only where they are asked to", () => {
    expect(said({ stroke: "ink", strokeScaling: "fixed" }).own["vector-effect"]).toBe("non-scaling-stroke")
    expect(said({ stroke: "ink", strokeScaling: "scale" }).own["vector-effect"]).toBeUndefined()
  })
})

describe("how a mark is held", () => {
  it("is its transform, then its pose about its box's middle", () => {
    // Moved to (100, 50), a box of 60 × 40 at (11, 23) has its middle at (141, 93). Twice as wide about it, x = 2x' - 141.
    const mark = rect({ transform: [1, 0, 0, 1, 100, 50], pose: { scale: [2, 1] } })
    expect(writtenMark(mark).own.attributes["transform"]).toBe("matrix(2 0 0 1 59 50)")
  })

  it("is scaled, then skewed, then turned, about the point it is held by", () => {
    // About the drawing's corner, so nothing is moved: a quarter turn of a skew of 45° across of a scale of 3 by 2.
    // Scale: (3x, 2y). Skew: (3x + 2y, 2y). Turn, clockwise as y runs down: (-2y, 3x + 2y).
    const mark = rect({ pose: { scale: [3, 2], skew: [45, 0], rotate: 90, origin: { x: 0, y: 0 } } })
    expect(writtenMark(mark).own.attributes["transform"]).toBe("matrix(0 3 -2 2 0 0)")
  })

  it("is on what the mark is cut to as well, which is in the mark's own space", () => {
    const clip: Scene.ClipShape = { _tag: "Ellipse", cx: 30, cy: 40, rx: 12, ry: 8 }
    const { own, root } = writtenMark(rect({ clip, transform: [1, 0, 0, 1, 5, 6] }))
    const cut = holding(root, own)
    expect([own.attributes["transform"], cut.name, cut.attributes["transform"]]).toEqual(
      [undefined, "g", "matrix(1 0 0 1 5 6)"]
    )
    const [shape, ...more] = inside(named(root, cut, "clip-path") ?? root)
    expect([shape?.name, shape?.attributes, more]).toEqual(["ellipse", { cx: "30", cy: "40", rx: "12", ry: "8" }, []])
  })
})

describe("what a mark is cut to", () => {
  const cutTo = (clip: Scene.ClipShape) => {
    const { own, root } = writtenMark(rect({ clip }))
    const definition = named(root, holding(root, own), "clip-path")
    return [
      definition?.name,
      ...Array.map(definition === undefined ? [] : inside(definition), (n) => [n.name, n.attributes])
    ]
  }
  const outline = [{ points: [0, 0, 1, 9, 2, 9, 3, 0], closed: true }]

  it("is a box, its corners round as given", () => {
    expect(cutTo({ _tag: "Rect", x: 1, y: 2, width: 30, height: 14, radius: 3 })).toEqual(
      ["clipPath", ["rect", { x: "1", y: "2", width: "30", height: "14", rx: "3" }]]
    )
  })

  it("is an outline, by its own fill rule", () => {
    expect(cutTo({ _tag: "Outline", outline: Scene.cubicOutline(outline, "evenodd") })).toEqual(
      ["clipPath", ["path", { d: "M0 0C1 9 2 9 3 0Z", "clip-rule": "evenodd" }]]
    )
    expect(cutTo({ _tag: "Outline", outline: Scene.cubicOutline(outline) })).toEqual(
      ["clipPath", ["path", { d: "M0 0C1 9 2 9 3 0Z" }]]
    )
  })

  it("is inside what its group is cut to", () => {
    const clip = (width: number): Scene.ClipShape => ({ _tag: "Rect", x: 0, y: 0, width, height: 9 })
    const root = written(
      sceneOf([rect({ group: "g", clip: clip(20) })], { groups: [{ id: "g", clip: clip(50) }] })
    )
    const cut = holding(root, drawn(root, "box"))
    const group = holding(root, cut)
    const widthOf = (n: typeof root) =>
      Array.map(inside(named(root, n, "clip-path") ?? root), (shape) => shape.attributes["width"])
    expect([group.attributes["data-group"], widthOf(group), widthOf(cut)]).toEqual(["g", ["50"], ["20"]])
  })
})

describe("runs of marks", () => {
  const box = (id: string, over: Partial<Omit<Scene.Rect, "_tag">> = {}) => rect({ id, ...over })
  /** A drawing's marks as they are nested: a mark by its id, what holds some by what it says it is. */
  const outline = (n: ReturnType<typeof written>): ReadonlyArray<unknown> =>
    Array.flatMap(inside(n), (e): ReadonlyArray<unknown> => {
      const { "data-camera": camera, "data-group": group, "data-layer": layer, "data-mark": mark } = e.attributes
      if (mark !== undefined) return [mark]
      const name = camera === undefined ? group === undefined ? layer : `group ${group}` : "camera"
      return e.name === "g" ? [[name, ...outline(e)]] : []
    })

  it("of one layer are held together, and again after a mark that is in none", () => {
    const root = written(
      sceneOf([box("a", { layer: "low" }), box("b", { layer: "low" }), box("c"), box("d", { layer: "low" })])
    )
    expect(outline(root)).toEqual([["low", "a", "b"], "c", ["low", "d"]])
  })

  it("of a group are held by its map and its fade, which are the group's and not each mark's", () => {
    const groups: ReadonlyArray<Scene.Group> = [{ id: "g", opacity: 0.25, transform: [2, 0, 0, 3, 4, 5] }]
    const root = written(sceneOf([box("a", { group: "g" }), box("b", { group: "g" })], { groups }))
    const held = holding(root, drawn(root, "a"))
    expect(held.attributes).toEqual({ "data-group": "g", opacity: "0.25", transform: "matrix(2 0 0 3 4 5)" })
    expect(drawn(root, "a").attributes["opacity"]).toBeUndefined()
  })

  it("in the world are held by the camera, those on the screen beside it", () => {
    const groups: ReadonlyArray<Scene.Group> = [{ id: "screen", space: "viewport" }, { id: "world" }]
    const root = written(sceneOf([box("a", { group: "world" }), box("b"), box("c", { group: "screen" })], {
      groups,
      camera: [2, 0, 0, 2, -30, -70]
    }))
    expect(outline(root)).toEqual([["camera", ["group world", "a"], "b"], ["group screen", "c"]])
    expect(holding(root, drawn(root, "b")).attributes["transform"]).toBe("matrix(2 0 0 2 -30 -70)")
  })
})

describe("a link", () => {
  it("holds all a mark is drawn through: its clip as well", () => {
    const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 9, height: 8 }
    const { own, root } = writtenMark(rect({ link: "docs/page.html#two", clip }))
    const link = holding(root, holding(root, own))
    expect([link.name, link.attributes]).toEqual(["a", { href: "docs/page.html#two", rel: "noopener" }])
  })

  const refused = [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,x",
    "vbscript:x",
    "//evil.test/x"
  ]
  for (const link of refused) {
    it(`is not written for ${JSON.stringify(link)}, and the mark is drawn without it`, () => {
      const root = written(sceneOf([rect({ link })]))
      expect([tagged(root, "a"), drawn(root, "box").name]).toEqual([[], "rect"])
    })
  }

  const kept = ["HTTPS://example.test", "tel:+15550100", "?page=2", "#part", "a/b:c", "../up"]
  for (const link of kept) {
    it(`is written as it is for ${link}`, () => {
      expect(tagged(written(sceneOf([rect({ link })])), "a")[0]?.attributes["href"]).toBe(link)
    })
  }
})
