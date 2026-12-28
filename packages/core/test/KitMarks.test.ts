/** `kit/Sheet`'s painter: what each mark is named, what it says it draws, and the shapes, words and arrows it makes. */
import * as Draw from "@effect-diagram/core/kit/Draw"
import * as Sheet from "@effect-diagram/core/kit/Sheet"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { isEllipse, isPath, isRect, isText } from "./fixtures.ts"
import { look, sheet } from "./sheets.ts"

type Pen = ReturnType<typeof Sheet.painter>

/** The marks a pen draws. */
const drawn = (draw: (pen: Pen) => void): ReadonlyArray<Scene.Mark> => {
  const out = Array.empty<Scene.Mark>()
  draw(Sheet.painter(look.metrics, out))
  return out
}
const fill = { fill: "surface" }
/** The lines a path is made of, each as its points; an arrow's is its line, then its heads. */
const lines = (marks: ReadonlyArray<Scene.Mark>): ReadonlyArray<ReadonlyArray<number>> => {
  const paths = Array.filter(marks, isPath)
  return Array.flatMap(paths, (m) => Array.map(m.outline.contours, (c) => c.points))
}

describe("what a mark of kit/Sheet draws", () => {
  const cases: ReadonlyArray<readonly [string, Sheet.Of, name: string, expected: Partial<Scene.Mark>]> = [
    ["a part and what it is of the part", "items/a", "box", { id: "items/a#box", part: "items/a" }],
    ["a part alone", "items/a", "", { id: "items/a", part: "items/a" }],
    ["no part", undefined, "axis", { id: "axis" }],
    ["a part drawn more than once", { part: "items/a", id: "items/a/2" }, "box", {
      id: "items/a/2#box",
      part: "items/a"
    }],
    [
      "a part with a link, a key, a row and other parts",
      { part: "items/a", link: "https://example.test", key: "k", row: 3, parts: ["items/b"] },
      "",
      { id: "items/a", part: "items/a", link: "https://example.test", key: "k", row: 3, parts: ["items/b"] }
    ]
  ]
  for (const [name, of, what, expected] of cases) {
    it(`is said of ${name}`, () => {
      const box = { _tag: "Rect", role: "node", x: 1, y: 2, width: 3, height: 4, radius: 0, paint: fill }
      expect(drawn((pen) => pen.rect(of, what, [1, 2, 3, 4], fill))).toEqual([{ ...box, ...expected }])
    })
  }

  it("is a node for a box and a circle, an edge for a line and a label for words, unless told", () => {
    const words = sheet().words("a", "body")
    const all = (o: Sheet.Options) => (pen: Pen) => {
      pen.rect("items/a", "box", [0, 0, 1, 1], fill, o)
      pen.circle("items/a", "dot", [0, 0, 1], fill, o)
      pen.path("items/a", "line", [0, 0, 1, 1], fill, o)
      pen.text("items/a", "words", words, [0, 0], o)
    }
    expect(Array.map(drawn(all({})), (m) => m.role)).toEqual(["node", "node", "edge", "label"])
    expect(Array.map(drawn(all({ role: "axis" })), (m) => m.role)).toEqual(Array.replicate("axis", 4))
  })

  it("has the words a reader hears, when given some", () => {
    const [said, not] = drawn((pen) => {
      pen.rect("items/a", "", [0, 0, 1, 1], fill, { label: "Ada" })
      pen.rect("items/b", "", [0, 0, 1, 1], fill)
    })
    expect([said?.label, not && "label" in not]).toEqual(["Ada", false])
  })
})

describe("the shapes of kit/Sheet", () => {
  it("rounds a box's corners when told", () => {
    const [box] = drawn((pen) => pen.rect("items/a", "", [0, 0, 9, 9], fill, { radius: 5 }))
    expect(box && isRect(box) && box.radius).toBe(5)
  })

  it("draws a circle by its radius, an ellipse by its two", () => {
    const made = drawn((pen) => {
      pen.circle("items/a", "", [10, 20, 5], fill)
      pen.circle("items/b", "", [10, 20, 5, 7], fill)
    })
    expect(Array.map(Array.filter(made, isEllipse), (m) => [m.cx, m.cy, m.rx, m.ry])).toEqual([
      [10, 20, 5, 5],
      [10, 20, 5, 7]
    ])
  })

  it("draws one path of one run or of several, closed only when told", () => {
    const a = Draw.poly([0, 0, 9, 0])
    const b = Draw.poly([0, 9, 9, 9])
    const made = drawn((pen) => {
      pen.path("items/a", "", a, fill)
      pen.paths("items/b", "", [a, b], fill, { closed: true })
    })
    expect(Array.map(Array.filter(made, isPath), (m) => m.outline.contours)).toEqual([
      [{ points: a, closed: false }],
      [{ points: a, closed: true }, { points: b, closed: true }]
    ])
  })
})

describe("the words of kit/Sheet", () => {
  // Two lines of a body's 20, each character 7 wide; the letters are as high as the font, 14, in the middle of a line.
  const words = sheet().words("abc\nde", "body", { fill: "text2" })
  const set = (o: Sheet.Options = {}) => drawn((pen) => pen.text("items/a", "name", words, [100, 50], o))

  it("stand under their top, in the font and colour they were measured in", () => {
    const [text] = set()
    expect(text).toEqual({
      _tag: "Text",
      id: "items/a#name",
      part: "items/a",
      role: "label",
      x: 100,
      y: 50 + 3 + 14,
      lines: ["abc", "de"],
      widths: [21, 14],
      font: words.font,
      anchor: "start",
      paint: { fill: "text2" }
    })
  })

  it("are held at the place told", () => {
    const [text] = set({ anchor: "end" })
    expect(text && isText(text) && text.anchor).toBe("end")
  })

  it("are not drawn when there were none to measure", () => {
    expect(drawn((pen) => pen.text("items/a", "", sheet().words(undefined, "body"), [0, 0], { halo: true }))).toEqual(
      []
    )
  })

  it("stand on a box of the canvas's colour round them, drawn first, with a halo", () => {
    const [back, text] = set({ halo: true, anchor: "middle" })
    expect(back).toEqual({
      _tag: "Rect",
      id: "items/a#name#back",
      part: "items/a",
      role: "label",
      x: 100 - 21 / 2 - 3,
      y: 50 - 1,
      width: 21 + 2 * 3,
      height: 40 + 2 * 1,
      radius: 3,
      paint: { fill: "canvas" }
    })
    expect(text?.id).toBe("items/a#name")
  })

  it("name the box of a part's own words after the part", () => {
    const [back] = drawn((pen) => pen.text("items/a", "", words, [0, 0], { halo: true }))
    expect(back?.id).toBe("items/a#back")
  })

  it("show as much of the box as told, and all of it from 1", () => {
    expect(Array.map([0.4, 1, 2], (halo) => set({ halo })[0]?.paint)).toEqual([
      { fill: "canvas", opacity: 0.4 },
      { fill: "canvas" },
      { fill: "canvas" }
    ])
  })

  it("have no box with no halo, or one of nothing", () => {
    expect(Array.map([false, 0, undefined], (halo) => set(halo === undefined ? {} : { halo }).length)).toEqual([
      1,
      1,
      1
    ])
  })
})

describe("the arrows of kit/Sheet", () => {
  // The look's line is 3 wide, and a head 6 of its strokes long and 3 to each side: 18 and 9.
  const arrow = (points: ReadonlyArray<Sheet.At>, o?: Sheet.ArrowOptions, name = "") =>
    drawn((pen) => pen.arrow("items/a", name, points, o))

  it("end in a head whose tip is the last point, the line cut short where the head begins", () => {
    const made = arrow([[0, 50], [100, 50]])
    const [line, head] = lines(made)
    expect(line).toEqual(Draw.poly([0, 50, 82, 50]))
    expect(head).toEqual(Draw.poly([82, 41, 100, 50, 82, 59]))
    expect(Array.map(made, (m) => [m.id, m.role, m.paint])).toEqual([
      ["items/a", "edge", { stroke: "edge", strokeWidth: 3 }],
      ["items/a#head", "edge", { fill: "edge" }]
    ])
    expect(Array.map(Array.filter(made, isPath), (m) => m.outline.contours[0]?.closed)).toEqual([false, true])
  })

  it("point the way their last run goes", () => {
    const made = arrow([[20, 100], [20, 0]])
    const [line, head] = lines(made)
    expect(line).toEqual(Draw.poly([20, 100, 20, 18]))
    // Upwards: the head's sides are 9 to the left and right of the line, and its tip on the last point.
    expect(Scene.bounds(made.slice(1))).toEqual({ x: 11, y: 0, width: 18, height: 18 })
    expect(head?.slice(6, 8)).toEqual([20, 0])
  })

  it("have a head at the first point too when it goes both ways", () => {
    const made = arrow([[0, 50], [100, 50]], { both: true }, "line")
    expect(Array.map(made, (m) => m.id)).toEqual(["items/a#line", "items/a#line#head", "items/a#line#tail"])
    const at = Array.map(made, (m) => Scene.bounds([m]))
    expect(Array.map(at, (b) => [b.x, b.x + b.width])).toEqual([[18, 82], [82, 100], [0, 18]])
    expect(lines(made)[2]?.slice(6, 8)).toEqual([0, 50])
  })

  it("have a head as large as their own stroke makes it, and of its colour", () => {
    const made = arrow([[0, 50], [100, 50]], { paint: { stroke: "accent", strokeWidth: 1, dash: [4, 4] } })
    expect(Array.map(made, (m) => m.paint)).toEqual([
      { stroke: "accent", strokeWidth: 1, dash: [4, 4] },
      { fill: "accent" }
    ])
    expect(lines(made)[0]?.slice(-2)).toEqual([94, 50])
  })

  it("keep the look's width where their paint gives none", () => {
    expect(arrow([[0, 50], [100, 50]], { paint: { stroke: "accent" } })[0]?.paint).toEqual({
      stroke: "accent",
      strokeWidth: 3
    })
  })

  it("round their corners by two of the grid, or as told", () => {
    const bent: ReadonlyArray<Sheet.At> = [[0, 0], [100, 0], [100, 100]]
    // The line ends 18 before the last point.
    const cut: ReadonlyArray<Sheet.At> = [[0, 0], [100, 0], [100, 82]]
    expect(lines(arrow(bent))[0]).toEqual(Sheet.rounded(cut, 8))
    expect(lines(arrow(bent, { radius: 0 }))[0]).toEqual(Sheet.rounded(cut, 0))
    // A corner of 8 leaves the first run 8 before the corner.
    expect(Sheet.rounded(cut, 8).slice(6, 8)).toEqual([92, 0])
  })

  it("take their points as a cubic's when told", () => {
    const curve: ReadonlyArray<Sheet.At> = [[0, 0], [50, 0], [100, 40], [100, 100]]
    expect(lines(arrow(curve, { curve: true }))[0]).toEqual([0, 0, 50, 0, 100, 40, 100, 82])
  })

  it("draw no number that is none for a line of no length", () => {
    expect(Array.every(Array.flatten(lines(arrow([[5, 5], [5, 5]]))), globalThis.Number.isFinite)).toBe(true)
  })
})
