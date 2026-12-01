import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Radar } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Radar.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const sample = 'radar-beta\n  title Grades\n  axis m["Math"], s["Science"], e["English"]\n  curve a["Alice"]{85, 90, 80}\n  curve b{e: 70, m: 75, s: 85}\n  max 100\n  graticule polygon\n'

describe("radar", () => {
  const model = read(sample)

  it("reads a chart, with a curve's values by axis name put in the axes' order", () => {
    expect(model.axes).toEqual([{ id: "m", label: "Math" }, { id: "s", label: "Science" }, { id: "e", label: "English" }])
    expect(model.curves).toEqual([{ id: "a", label: "Alice", values: [85, 90, 80] }, { id: "b", values: [75, 85, 70] }])
    expect(model.max).toBe(100)
    expect(model.graticule).toBe("polygon")
  })

  it("says nothing of a curve with no value for an axis", () => {
    expect(Result.isFailure(Mermaid.Radar.decode("radar-beta\n axis a, b\n curve c{a: 1}\n"))).toBe(true)
  })

  it("reads a chart after one that failed as it reads it alone", () => {
    // The lexer looks for the last closing brace once a text, at its first `accDescr {`. The text that fails has
    // none, and the chart's block starts far in, past any brace a text read before it had.
    expect(Result.isFailure(Mermaid.Radar.decode("radar-beta\naccDescr {\n"))).toBe(true)
    const chart = `radar-beta\n${"\n".repeat(9000)}accDescr { Grades }\naxis a, b\ncurve x{1, 2}\n`
    expect(read(chart)).toEqual({ accDescr: "Grades", axes: [{ id: "a" }, { id: "b" }], curves: [{ id: "x", values: [1, 2] }] })
  })

  it("round-trips through Mermaid", () => {
    expect(read(encoded(Mermaid.Radar, model))).toEqual(model)
    const rich = read("---\nconfig:\n  radar:\n    width: 400\n---\nradar-beta\n  accTitle: Grades\n  axis a, b, c\n  curve x{1,2,3}\n  showLegend false\n  ticks 3\n  min 1\n")
    expect(read(encoded(Mermaid.Radar, rich))).toEqual(rich)
  })

  it("draws rings, a spoke and a label for each axis, a shape for each curve, and a legend", () => {
    const picture = Radar.type.draw(model)
    expect(Picture.withRole(picture, "grid")).toHaveLength(5)
    expect(Picture.withRole(picture, "axis")).toHaveLength(3)
    expect(Picture.withRole(picture, "axis-label").map((mark) => mark.of)).toEqual([["axes", 0, "label"], ["axes", 1, "label"], ["axes", 2, "label"]])
    expect(Picture.withRole(picture, "curve").map((mark) => mark.fill)).toEqual(["series-1", "series-2"])
    expect(Picture.withRole(picture, "legend")).toHaveLength(2)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("reaches farther along an axis for a larger value", () => {
    const picture = Radar.type.draw(Radar.make({ axes: ["a", "b", "c"], curves: [{ id: "x", values: { a: 10, b: 5, c: 5 } }], max: 10 }))
    const curve = Picture.find(picture, "curve:x")
    const spoke = Picture.find(picture, "axis:a")
    expect(curve?.shape.type).toBe("path")
    const top = curve?.shape.type === "path" ? curve.shape.segments.find((s) => s[0] === "M") : undefined
    const end = spoke?.shape.type === "path" ? spoke.shape.segments[1] : undefined
    expect(top && end && top[0] === "M" && end[0] === "L" ? Math.abs(top[1] - end[1]) < 0.2 && Math.abs(top[2] - end[2]) < 0.2 : false).toBe(true)
  })

  it("leaves the legend out when asked", () => {
    expect(Picture.withRole(Radar.type.draw({ ...model, legend: false }), "legend")).toHaveLength(0)
  })

  it("is the same drawing for the same model, and puts the legend under the chart when short of room", () => {
    expect(Radar.type.draw(model)).toEqual(Radar.type.draw(model))
    /** Where the legend's names are from the rim: right of it, under it, or neither. */
    const legendIs = (picture: Mark.Picture): string => {
      const rims = Picture.withRole(picture, "grid").map((mark) => Mark.shapeBox(mark.shape))
      const right = Math.max(...rims.map((box) => box.x + box.width))
      const bottom = Math.max(...rims.map((box) => box.y + box.height))
      const names = Picture.withRole(picture, "legend").map((mark) => Mark.shapeBox(mark.shape))
      return names.every((box) => box.x >= right) ? "right" : names.every((box) => box.y >= bottom) ? "under" : "neither"
    }
    expect(legendIs(Radar.type.draw(model))).toBe("right")
    expect(legendIs(Radar.type.draw(model, { room: 360 }))).toBe("under")
  })

  it("gives up only the width its room lacks, and as much of its height", () => {
    /** The room a picture leaves empty under its lowest mark, to a whole pixel, as a picture's height is. */
    const under = (picture: Mark.Picture): number => Math.floor(picture.height - Math.max(...picture.marks.map((mark) => Mark.shapeBox(mark.shape)).map((box) => box.y + box.height)))
    // Four axes on a round rim, with no legend: the lowest mark is the name under the rim, at any size.
    const round = Radar.make({ axes: ["a", "b", "c", "d"], curves: [{ id: "x", values: { a: 1, b: 2, c: 3, d: 4 } }], legend: false })
    expect(Radar.type.draw(round, { room: 300 }).width).toBe(300)
    expect(under(Radar.type.draw(round, { room: 300 }))).toBe(under(Radar.type.draw(round)))
    // A chart wider than it is tall is as wide as its width says, and its rim as its height: the room takes from both alike.
    expect(Radar.type.draw({ ...round, width: 400, height: 200 }, { room: 360 }).width).toBe(360)
  })

  it("sets each axis's name outside the rim, on the side its axis points", () => {
    // Four axes run up, right, down and left from the middle, as a clock's hands at 12, 3, 6 and 9.
    const picture = Radar.type.draw(Radar.make({ axes: ["north", "east", "south", "west"], curves: [{ id: "x", values: { north: 1, east: 2, south: 3, west: 4 } }], legend: false }))
    const rims = Picture.withRole(picture, "grid").map((mark) => Mark.shapeBox(mark.shape))
    const rim = {
      left: Math.min(...rims.map((box) => box.x)),
      right: Math.max(...rims.map((box) => box.x + box.width)),
      top: Math.min(...rims.map((box) => box.y)),
      bottom: Math.max(...rims.map((box) => box.y + box.height))
    }
    const name = (axis: string): Mark.Box => {
      const mark = Picture.find(picture, `axis:${axis}:label`)
      if (mark === undefined) throw new Error(`no name for ${axis}`)
      return Mark.shapeBox(mark.shape)
    }
    expect(name("east").x).toBeGreaterThan(rim.right)
    expect(name("west").x + name("west").width).toBeLessThan(rim.left)
    expect(name("north").y + name("north").height).toBeLessThan(rim.top)
    expect(name("south").y).toBeGreaterThan(rim.bottom)
    // The names over and under the rim are centred on it.
    const middle = (rim.left + rim.right) / 2
    expect(name("north").x + name("north").width / 2).toBeCloseTo(middle, 0)
    expect(name("south").x + name("south").width / 2).toBeCloseTo(middle, 0)
  })

  it("says every value in a table", () => {
    const words = Radar.type.describe(model)
    expect(words).toContain("| Math | 85 | 75 |")
    expect(words).toContain("2 curves on 3 axes")
  })

  describe("make", () => {
    it("takes a curve's values by axis id", () => {
      const made = Radar.make({ axes: ["a", { id: "b", label: "Bee" }], curves: [{ id: "x", values: { b: 2, a: 1 } }] })
      expect(made.curves[0]?.values).toEqual([1, 2])
    })
  })

  describe("check", () => {
    it("finds repeated names, a curve with the wrong number of values and a scale with no height", () => {
      const found = Radar.type.check({ axes: [{ id: "a" }, { id: "a" }, { id: "c" }], curves: [{ id: "x", values: [1, 2] }], max: 0 })
      expect(found.map((problem) => problem.code).sort()).toEqual(["radar-axis-repeated", "radar-range", "radar-values"])
    })

    it("warns of too few axes", () => {
      expect(Radar.type.check({ axes: [{ id: "a" }, { id: "b" }], curves: [{ id: "x", values: [1, 2] }] }).map((problem) => problem.code)).toEqual(["radar-axes"])
    })
  })
})
