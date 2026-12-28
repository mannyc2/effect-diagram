/**
 * The pen a drawing that is no type is made with: what its marks are named and what they are for, groups that are there
 * only when something is drawn in them, and the names it gives gradients.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Geometry from "effect-diagram/Geometry"
import * as Pen from "effect-diagram/Pen"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"

const ink = { fill: "surface" }
const font: Text.Font = { family: "Geist ED", size: 14 }
/** One line of words, 40 by 20 px, its baseline 15 px down. */
const words: Pen.Words = {
  box: { width: 40, height: 20, ascent: 15, lines: ["Load"], widths: [40], truncated: false },
  font,
  fill: "text"
}
const names = (pen: Pen.Pen) => Array.map(pen.drawn().marks, ({ group, id, part, role }) => [id, part, role, group])

describe("the names of a pen's marks", () => {
  it("are the part's own, then what each mark is of it, and a mark of no part has its name alone", () => {
    const pen = Pen.make()
    pen.rect("a", "", [0, 0, 10, 10], ink)
    pen.text("a", "label", words, [0, 0])
    pen.path("a->b", "head", [0, 0, 1, 1, 2, 2, 3, 3], ink)
    pen.circle(undefined, "dot", [5, 5, 2], ink, { role: "decoration" })
    pen.rect({ part: "a", id: "a2", link: "https://example.test" }, "box", [0, 0, 1, 1], ink)
    expect(names(pen)).toEqual([
      ["a", "a", "node", undefined],
      ["a#label", "a", "label", undefined],
      ["a->b#head", "a->b", "edge", undefined],
      ["dot", undefined, "decoration", undefined],
      ["a2#box", "a", "node", undefined]
    ])
    expect(pen.drawn().marks[4]).toMatchObject({ link: "https://example.test" })
    expect(Pen.under("label", "back")).toBe("label#back")
    expect(Pen.under("", "back")).toBe("back")
  })
})

describe("what a pen draws", () => {
  const first = (draw: (pen: Pen.Pen) => void) => {
    const pen = Pen.make()
    draw(pen)
    return pen.drawn().marks[0]
  }

  it("a box with one radius, or with one for each corner as a closed path", () => {
    expect(first((pen) => pen.rect("a", "", [1, 2, 30, 20], ink, { radius: 4 })))
      .toMatchObject({ _tag: "Rect", x: 1, y: 2, width: 30, height: 20, radius: 4 })
    const mark = first((pen) => pen.rect("a", "", [1, 2, 30, 20], ink, { radius: [4, 0, 0, 0] }))
    const points = Geometry.boxOutline(1, 2, 30, 20, [4, 0, 0, 0])
    expect(mark).toMatchObject({ _tag: "Path", outline: { contours: [{ closed: true, points }] } })
    // A straight side is one cubic, 6 numbers, and so is a round corner: after the start, 4 sides and 1 corner.
    expect(points).toHaveLength(2 + 5 * 6)
    expect(points.slice(0, 2)).toEqual([5, 2])
    expect(points.slice(-2)).toEqual([5, 2])
  })

  it("a circle, or an ellipse", () => {
    expect(first((pen) => pen.circle("a", "", [5, 6, 3], ink))).toMatchObject({ cx: 5, cy: 6, rx: 3, ry: 3 })
    expect(first((pen) => pen.circle("a", "", [5, 6, 3, 2], ink))).toMatchObject({ rx: 3, ry: 2 })
  })

  it("words by the top of their first line, over a box of the canvas's colour where they have a halo", () => {
    const pen = Pen.make()
    pen.text("a", "label", words, [100, 50], { anchor: "middle", halo: 0.8 })
    expect(pen.drawn().marks).toMatchObject([
      // 3 px wider on each side and 1 px taller than the words.
      { id: "a#label#back", x: 77, y: 49, width: 46, height: 22, paint: { fill: "canvas", opacity: 0.8 } },
      { id: "a#label", x: 100, y: 65, anchor: "middle", lines: ["Load"], widths: [40], font, paint: { fill: "text" } }
    ])
  })

  it("nothing for words that were not given", () => {
    const none: Pen.Words = { ...words, box: { ...words.box, lines: [], widths: [], width: 0, height: 0 } }
    expect(first((pen) => pen.text("a", "label", none, [0, 0], { halo: true }))).toBeUndefined()
  })

  it("a gradient by the name it is given", () => {
    const pen = Pen.make()
    const stops = [{ offset: 0, color: "surface" }, { offset: 1, color: "accent" }]
    const fill = pen.fill({ _tag: "LinearGradient", angle: 90, stops })
    pen.rect("a", "", [0, 0, 10, 10], { fill })
    const { defs, marks } = pen.drawn()
    expect(marks[0]?.paint?.fill).toBe(fill)
    expect(defs.fills?.[fill]).toEqual({ _tag: "LinearGradient", angle: 90, stops })
  })
})

describe("a pen's groups", () => {
  it("hold what is drawn in them, one inside another, in the order it is all drawn", () => {
    const pen = Pen.make()
    pen.rect("under", "", [0, 0, 1, 1], ink)
    const card = pen.group({ id: "card", opacity: 0.5 })
    card.rect("card", "", [0, 0, 10, 10], ink)
    card.group().rect("inner", "", [2, 2, 4, 4], ink)
    pen.rect("over", "", [0, 0, 1, 1], ink)
    expect(names(pen)).toEqual([
      ["under", "under", "node", undefined],
      ["card", "card", "node", "card"],
      ["inner", "inner", "node", "g1"],
      ["over", "over", "node", undefined]
    ])
    expect(pen.drawn().groups).toStrictEqual([{ id: "card", opacity: 0.5 }, { id: "g1", parent: "card" }])
  })

  it("are not there when nothing is drawn in them, and leave out what they are not told", () => {
    const pen = Pen.make()
    pen.group({ id: "empty" })
    pen.group({ clip: undefined, transform: undefined, opacity: undefined }).rect("a", "", [0, 0, 1, 1], ink)
    expect(pen.drawn().groups).toStrictEqual([{ id: "g0" }])
  })

  it("are named as no other is: past the ids that are given, and by each pen as it is told to", () => {
    const pen = Pen.make()
    const given = pen.group({ id: "g1" })
    given.rect("a", "", [0, 0, 1, 1], ink)
    given.group().rect("b", "", [0, 0, 1, 1], ink)
    expect(pen.drawn().groups).toStrictEqual([{ id: "g1" }, { id: "g2", parent: "g1" }])
    const notes = Pen.make("note-")
    notes.group().rect("c", "", [0, 0, 1, 1], ink)
    expect(notes.drawn().groups).toStrictEqual([{ id: "note-g0" }])
    const stops = [{ offset: 0, color: "surface" }, { offset: 1, color: "accent" }]
    expect(notes.fill({ _tag: "LinearGradient", angle: 90, stops })).toBe("note-paint-0")
  })

  it("leave an id to the group it is given to, also where one with none was drawn in before it", () => {
    const pen = Pen.make()
    const faint = pen.group({ opacity: 0.25 })
    const strong = pen.group({ id: "g0", opacity: 0.9 })
    faint.rect("a", "", [0, 0, 1, 1], ink)
    strong.rect("b", "", [0, 0, 1, 1], ink)
    faint.group().rect("c", "", [0, 0, 1, 1], ink)
    pen.group({ id: "g1", opacity: 0.5 }).rect("d", "", [0, 0, 1, 1], ink)
    const scene = Scene.modify(Scene.empty(10, 10), pen.drawn)
    // The first is past g0 and g1, and the third, whose own number is 2, past the first's.
    expect(scene.groups).toStrictEqual([
      { id: "g2", opacity: 0.25 },
      { id: "g0", opacity: 0.9 },
      { id: "g3", parent: "g2" },
      { id: "g1", opacity: 0.5 }
    ])
    expect(Array.map(scene.marks, (m) => [m.id, m.group, Scene.effectiveOpacity(scene, m)])).toEqual([
      ["a", "g2", 0.25],
      ["b", "g0", 0.9],
      ["c", "g3", 0.25],
      ["d", "g1", 0.5]
    ])
  })
})

it("gives all that is on its sheet so far, to which nothing drawn later is added", () => {
  const pen = Pen.make()
  pen.rect("a", "", [0, 0, 10, 10], ink)
  const scene = Scene.modify(Scene.empty(100, 50), pen.drawn)
  const card = pen.group()
  card.rect("b", "", [0, 0, 10, 10], ink)
  expect([scene.marks.length, scene.groups?.length]).toEqual([1, 0])
  // A group's pen draws on the same sheet.
  expect(names(card)).toEqual([["a", "a", "node", undefined], ["b", "b", "node", "g0"]])
})

it("draws a scene the writers take", () => {
  const pen = Pen.make()
  pen.group({ transform: Geometry.translation(10, 0) }).rect("a", "", [0, 0, 10, 10], ink)
  const scene = Scene.modify(Scene.empty(100, 50), pen.drawn)
  expect(scene).toMatchObject({ width: 100, height: 50, groups: [{ id: "g0" }], marks: [{ id: "a", group: "g0" }] })
  expect(Svg.write(scene)).toContain("matrix(1 0 0 1 10 0)")
})
