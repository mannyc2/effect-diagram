import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Figure, Mark, Picture, Problem, Svg } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Pie } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Pie.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

describe("pie", () => {
  const model = read('pie showData\n  title Pets\n  "Dogs" : 386\n  "Cats" : 85\n  "Rats" : 15\n')

  it("reads a pie", () => {
    expect(model.title).toBe("Pets")
    expect(model.showData).toBe(true)
    expect(model.slices).toEqual([{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }])
  })

  it("keeps the first of two slices with one name, as Mermaid does", () => {
    expect(read('pie\n "a": 1\n "a": 2\n').slices).toEqual([{ label: "a", value: 1 }])
  })

  it("says where a negative slice is", () => {
    const failed = Mermaid.Pie.decode('pie\n "a": 1\n "b": -2\n')
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("round-trips through Mermaid", () => {
    const rich = read('---\nconfig:\n  pie:\n    donutHole: 0.4\n    legendPosition: bottom\n    textPosition: 0.5\n---\npie showData\n  title A "quoted" one\n  accTitle: Pets\n  accDescr: Who got adopted\n  "A \\"b\\"" : 1.5\n  "c" : 2\n')
    expect(rich.ring).toBe(0.4)
    expect(read(encoded(Mermaid.Pie, rich))).toEqual(rich)
    expect(read(encoded(Mermaid.Pie, model))).toEqual(model)
  })

  it("draws one wedge for each slice with a value, and its share", () => {
    const picture = Pie.type.draw(model)
    expect(Picture.withRole(picture, "slice").map((mark) => mark.id)).toEqual(["slice:Dogs", "slice:Cats", "slice:Rats"])
    expect(Picture.withRole(picture, "slice-label").map((mark) => mark.words?.lines[0]?.runs[0]?.text)).toEqual(["79%", "17%", "3%"])
    expect(Picture.withRole(picture, "slice")[0]?.fill).toBe("series-1")
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a ring and a lone slice", () => {
    const ring = Pie.type.draw({ ...model, ring: 0.5 })
    expect(Picture.problems(ring)).toEqual([])
    const lone = Pie.type.draw(Pie.make({ slices: [["only", 3]] }))
    expect(Picture.withRole(lone, "slice")).toHaveLength(1)
    expect(Svg.render(lone)).toContain("<path")
  })

  it("moves the legend under the pie when there's no room beside it", () => {
    const wide = Pie.type.draw(model)
    const narrow = Pie.type.draw(model, { room: 320 })
    expect(narrow.width).toBeLessThan(wide.width)
    expect(narrow.height).toBeGreaterThan(wide.height)
  })

  it("leaves out a slice a figure's rule hides, and gives the rest their shares of what's left", () => {
    const hidden = Figure.draw(Figure.make(Pie, { rules: [{ select: { slice: "Dogs" }, set: { hidden: true } }] }), model)
    expect(Picture.withRole(hidden, "slice").map((mark) => mark.id)).toEqual(["slice:Cats", "slice:Rats"])
    expect(Picture.withRole(hidden, "slice-label").map((mark) => mark.words?.lines[0]?.runs[0]?.text)).toEqual(["85%", "15%"])
  })

  it("keeps 6 pixels between the legend's rows, however many lines a slice's name takes", () => {
    const picture = Pie.type.draw(Pie.make({ slices: [["Dogs\nand pups", 3], ["Cats", 1]] }))
    const [dogs, cats] = Picture.withRole(picture, "legend").map((mark) => Mark.bounds(mark))
    expect(dogs!.height).toBeGreaterThan(cats!.height)
    expect(cats!.y - (dogs!.y + dogs!.height)).toBeGreaterThanOrEqual(6)
  })

  it("walks the shares of narrow slices round the rim, each clear of the one before", () => {
    const picture = Pie.type.draw(Pie.make({ slices: [["Most", 97], ["a", 1], ["b", 1], ["c", 1]] }))
    const shares = Picture.withRole(picture, "slice-label").slice(1).map((mark) => Mark.bounds(mark))
    expect(shares).toHaveLength(3)
    shares.forEach((box, at) => {
      for (const other of shares.slice(at + 1)) expect(box.x + box.width < other.x || other.x + other.width < box.x || box.y + box.height < other.y || other.y + other.height < box.y).toBe(true)
    })
  })

  it("names each slice's label as the row its wedge and its share draw, and none of the legend's", () => {
    const picture = Pie.type.draw(model)
    expect(picture.marks.filter((mark) => mark.role === "slice" || mark.role === "slice-label").map((mark) => mark.row)).toEqual(["Dogs", "Cats", "Rats", "Dogs", "Cats", "Rats"])
    expect(picture.marks.filter((mark) => mark.role === "legend" || mark.role === "legend-swatch").every((mark) => mark.row === undefined)).toBe(true)
  })

  it("is the same drawing for the same model", () => {
    expect(Pie.type.draw(model)).toEqual(Pie.type.draw(model))
  })

  it("says every value in words", () => {
    const words = Pie.type.describe(model)
    expect(words).toContain("| Dogs | 386 | 79% |")
    expect(words).toContain("3 slices")
  })

  describe("check", () => {
    it("finds a negative value, a repeated name, and a ring too wide", () => {
      const found = Pie.type.check({ slices: [{ label: "a", value: -1 }, { label: "a", value: 2 }], ring: 0.95 })
      expect(found.map((problem) => problem.code).sort()).toEqual(["pie-duplicate", "pie-ring", "pie-value"])
      expect(found.find((problem) => problem.code === "pie-ring")?.change).toEqual(Problem.set("ring", 0.5))
    })

    it("warns of a pie with nothing to draw", () => {
      expect(Pie.type.check({ slices: [] }).map((problem) => problem.code)).toEqual(["pie-no-slices"])
      expect(Pie.type.check({ slices: [{ label: "a", value: 0 }] }).map((problem) => problem.code)).toEqual(["pie-empty"])
    })
  })
})
