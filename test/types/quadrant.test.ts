import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Quadrant } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Quadrant.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const sample = `quadrantChart
  title Reach and engagement
  x-axis Low Reach --> High Reach
  y-axis Low Engagement --> High Engagement
  quadrant-1 Expand
  quadrant-2 Promote
  quadrant-3 Re-evaluate
  quadrant-4 Improve
  Campaign A: [0.3, 0.6]
  Campaign B:::hot: [0.8, 0.1] radius: 12, color: #ff3300
  classDef hot color: #109060, stroke-color: #310085, stroke-width: 4px
`

describe("quadrantChart", () => {
  const model = read(sample)

  it("reads a chart", () => {
    expect(model.title).toBe("Reach and engagement")
    expect(model.xAxis).toEqual({ low: "Low Reach", high: "High Reach" })
    expect(model.quadrants).toEqual({ topRight: "Expand", topLeft: "Promote", bottomLeft: "Re-evaluate", bottomRight: "Improve" })
    expect(model.points[1]).toEqual({ label: "Campaign B", x: 0.8, y: 0.1, class: "hot", radius: 12, color: "#ff3300" })
    expect(model.classes?.["hot"]).toEqual({ color: "#109060", strokeColor: "#310085", strokeWidth: 4 })
  })

  it("says the line a style fails on", () => {
    const failed = Mermaid.Quadrant.decode("quadrantChart\n  A: [0.1, 0.2]\n  B: [0.3, 0.4] radius: big\n")
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("names a text it can't read by a code of one word, the check's `quadrant`, and says it is a quadrant chart's", () => {
    const said = (text: string) => {
      const failed = Mermaid.Quadrant.decode(text)
      return Result.isFailure(failed) ? failed.failure.problems.map((problem) => [problem.code, problem.what, problem.why]) : []
    }
    const why = "A quadrant chart can't be drawn from text it can't read"
    expect(said("quadrantChart\n  Point A: [0.3]")).toEqual([["quadrant-unrecognized", "This text isn't part of a quadrant chart", why]])
    expect(said("quadrantChart\n  Point A: 0.3, 0.6]")).toEqual([["quadrant-syntax", "Expecting 'point_start', got 'COLON'", why]])
  })

  it("round-trips through Mermaid", () => {
    expect(read(encoded(Mermaid.Quadrant, model))).toEqual(model)
    const sized = read("---\nconfig:\n  quadrantChart:\n    chartWidth: 400\n    chartHeight: 300\n---\nquadrantChart\n  A: [1, 0]\n")
    expect(read(encoded(Mermaid.Quadrant, sized))).toEqual(sized)
  })

  it("draws a tile for each quadrant, a dot and a label for each point, and axes", () => {
    const picture = Quadrant.type.draw(model)
    expect(Picture.withRole(picture, "quadrant")).toHaveLength(4)
    expect(Picture.withRole(picture, "point").map((mark) => mark.id)).toEqual(["point:Campaign A", "point:Campaign B"])
    expect(Picture.withRole(picture, "point-label")).toHaveLength(2)
    expect(Picture.withRole(picture, "axis")).toHaveLength(4)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("gives a point its own colours as an allowed style, and its class's", () => {
    const picture = Quadrant.type.draw(model)
    const b = Picture.find(picture, "point:Campaign B")
    expect(b?.style).toEqual({ fill: "#ff3300", stroke: "#310085", "stroke-width": "4px" })
    expect(Picture.find(picture, "point:Campaign A")?.style).toBeUndefined()
    expect(Picture.find(picture, "point:Campaign A")?.fill).toBe("series-1")
  })

  it("puts a point where its two measures say", () => {
    const picture = Quadrant.type.draw(Quadrant.make({ points: [{ label: "p", x: 0, y: 1 }, { label: "q", x: 1, y: 0 }] }))
    const p = Picture.find(picture, "point:p")?.shape
    const q = Picture.find(picture, "point:q")?.shape
    expect(p?.type === "ellipse" && q?.type === "ellipse" && p.cx < q.cx && p.cy < q.cy).toBe(true)
  })

  it("narrows to the room it has", () => {
    expect(Quadrant.type.draw(model, { room: 320 }).width).toBe(320)
  })

  it("says every point and its quadrant in words", () => {
    const words = Quadrant.type.describe(model)
    expect(words).toContain("| Campaign A | 0.3 | 0.6 | top left |")
    expect(words).toContain("Across runs from Low Reach to High Reach.")
  })

  describe("check", () => {
    it("finds a point off the square, a bad colour and an unknown class", () => {
      const found = Quadrant.type.check({ points: [{ label: "a", x: 1.5, y: 0.5, color: "red", class: "nope" }] })
      expect(found.map((problem) => problem.code).sort()).toEqual(["quadrant-class", "quadrant-color", "quadrant-range"])
      expect(found.find((problem) => problem.code === "quadrant-range")?.change).toEqual(Problem.set("points[0].x", 1))
    })
  })
})
