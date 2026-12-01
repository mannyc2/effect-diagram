import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Mark, Motion, Paint, Svg } from "effect-diagram"

// A line drawn on, and a point that rides a line (REWRITE.md at f57f40e5a, step 7: "lines drawn on"): a mark's `trace` is the share
// of its path drawn from its start, and `Mark.along` the point and heading at a share of a path's length, as a token
// riding a line takes it.

/** A line from (0, 0) right 30, then down 40: 70 long, its corner at 30. */
const ELL: Mark.Mark = { id: "edge:a>b", role: "line", of: [], shape: { type: "path", segments: [["M", 0, 0], ["L", 30, 0], ["L", 30, 40]] }, stroke: "fg" }

/** A quarter circle of radius 100 as one cubic, from (100, 0) to (0, 100): about 157 long. */
const ARC: Mark.Mark = { ...ELL, id: "edge:arc", shape: { type: "path", segments: [["M", 100, 0], ["C", 100, 55.23, 55.23, 100, 0, 100]] } }

const near = (a: number, b: number, within = 0.05): boolean => Math.abs(a - b) <= within

/** A point along, to a millionth: its x, its y and its heading. */
const at = (point: Mark.Along): ReadonlyArray<number> => [point.x, point.y, point.angle].map((value) => Math.round(value * 1e6) / 1e6)

describe("a point along a line", () => {
  it("is at its share of the path's length, by arc length, with its heading", () => {
    expect(Mark.length(ELL)).toBeCloseTo(70, 9)
    // 30 of 70 is the corner, still heading right; past it, the line goes down, at 90 degrees.
    expect(at(Mark.along(ELL, 3 / 7))).toEqual([30, 0, 0])
    expect(at(Mark.along(ELL, 50 / 70))).toEqual([30, 20, 90])
    expect(at(Mark.along(ELL, 0))).toEqual([0, 0, 0])
    expect(at(Mark.along(ELL, 1))).toEqual([30, 40, 90])
    // Held to the line's ends outside 0 to 1, and in a pipe.
    expect(at(Mark.along(ELL, 2))).toEqual(at(Mark.along(1)(ELL)))
    expect(at(Mark.along(ELL, -1))).toEqual([0, 0, 0])
    // On the page: a line turned a quarter about its start rides down, then left.
    expect(at(Mark.along({ ...ELL, turn: { angle: 90, x: 0, y: 0 } }, 50 / 70))).toEqual([-20, 30, 180])
  })

  it("rides a curve: halfway round a quarter circle is on the circle, heading down and left", () => {
    expect(near(Mark.length(ARC), (Math.PI * 100) / 2, 0.2)).toBe(true)
    const half = Mark.along(ARC, 0.5)
    expect(near(Math.hypot(half.x, half.y), 100, 0.1)).toBe(true)
    expect(near(half.x, half.y, 0.2)).toBe(true)
    expect(near(half.angle, 135, 0.5)).toBe(true)
  })

  it("is on the curve itself, however long the curve is, and as far along as its share within a hundredth", () => {
    // An S 700 across, bent 400 each way: its 16 straight pieces cut inside each bend by more than half a pixel.
    const s: Mark.Mark = { ...ELL, id: "edge:s", shape: { type: "path", segments: [["M", 0, 0], ["C", 0, 400, 700, -400, 700, 0]] } }
    const curve = Array.from({ length: 8193 }, (_, n) => {
      const t = n / 8192
      const u = 1 - t
      return { x: 3 * u * t * t * 700 + t * t * t * 700, y: 3 * u * u * t * 400 - 3 * u * t * t * 400 }
    })
    const lengths = curve.map((point, at) => Math.hypot(point.x - (curve[at - 1]?.x ?? 0), point.y - (curve[at - 1]?.y ?? 0)))
    const arc = lengths.map((_, at) => lengths.slice(1, at + 1).reduce((sum, piece) => sum + piece, 0))
    const total = arc[arc.length - 1] ?? 0
    for (const share of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) {
      const point = Mark.along(s, share)
      const nearest = curve.reduce((best, each, at) => (Math.hypot(each.x - point.x, each.y - point.y) < Math.hypot((curve[best]?.x ?? 0) - point.x, (curve[best]?.y ?? 0) - point.y) ? at : best), 0)
      expect(Math.hypot((curve[nearest]?.x ?? 0) - point.x, (curve[nearest]?.y ?? 0) - point.y)).toBeLessThan(0.1)
      expect(Math.abs((arc[nearest] ?? 0) - share * total)).toBeLessThan(total / 100)
    }
  })

  it("is a box's middle for a mark that isn't a path", () => {
    const box: Mark.Mark = { id: "node:a", role: "node", of: [], shape: { type: "box", x: 0, y: 0, width: 40, height: 20 } }
    expect([Mark.length(box), Mark.along(box, 0.7)]).toEqual([0, { x: 20, y: 10, angle: 0 }])
  })
})

describe("a line drawn on", () => {
  /** The SVG attributes of a mark's path. */
  const attrsOf = (mark: Mark.Mark): Readonly<Record<string, string>> => {
    const path = Paint.mark(mark).children.find((child) => typeof child !== "string" && "tag" in child && child.tag === "path")
    return path !== undefined && typeof path !== "string" && "attrs" in path ? path.attrs : {}
  }

  it("draws its share of the path as one dash its length long, and the rest as a gap", () => {
    const attrs = attrsOf({ ...ELL, trace: 0.25 })
    expect([attrs["stroke-dasharray"], attrs["stroke-dashoffset"]]).toEqual(["17.5 70", undefined])
    // Drawn whole, it is the line as it was: no dash of its own, and a dashed line keeps its dashes.
    expect(attrsOf({ ...ELL, trace: 1 })).toEqual(attrsOf(ELL))
    expect(attrsOf({ ...ELL, dash: "dashed", trace: 1 })["stroke-dasharray"]).toBe("5 4")
    expect(Svg.render({ title: "", width: 40, height: 40, marks: [{ ...ELL, trace: 0 }] })).toContain('stroke-dasharray="0 70"')
  })

  it("blends as a number, and a picture's Schema keeps it", () => {
    expect(Mark.lerp({ ...ELL, trace: 0 }, ELL, 0.5).trace).toBe(0.5)
    expect(Mark.lerp(ELL, ELL, 0.5).trace).toBeUndefined()
    expect(Schema.decodeUnknownSync(Mark.Mark)({ ...ELL, trace: 0.3 }, { onExcessProperty: "error" })).toEqual({ ...ELL, trace: 0.3 })
  })

  const picture = (...marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "", width: 120, height: 120, marks })
  const LINEAR: Motion.Transition = { duration: 100, easing: "linear" }

  it("comes drawn on and goes drawn off, in place of a fade, where a plan traces its part", () => {
    const node: Mark.Mark = { id: "node:a", role: "node", of: [], shape: { type: "box", x: 0, y: 0, width: 10, height: 10 } }
    const coming = Motion.traced(Motion.plan(picture(node), picture(node, ELL, { ...ARC, id: "edge:arc:label" }), LINEAR), ["edge:a>b", "edge:arc"])
    const quarter = Motion.frame(coming, 0.25)
    const of = (id: string) => quarter.marks.find((mark) => mark.id === id)
    expect([of("edge:a>b")?.trace, of("edge:a>b")?.opacity]).toEqual([0.25, undefined])
    // A part of a part traced is traced too; a part the plan doesn't name fades as before.
    expect(of("edge:arc:label")?.trace).toBe(0.25)
    const plain = Motion.frame(Motion.plan(picture(node), picture(node, ELL), LINEAR), 0.25)
    expect([plain.marks[1]?.trace, plain.marks[1]?.opacity]).toEqual([undefined, 0.25])
    // Going, it is drawn off from its end.
    const going = Motion.frame(Motion.traced(Motion.plan(picture(node, ELL), picture(node), LINEAR), ["edge:a>b"]), 0.25)
    expect(going.marks.find((mark) => mark.id === "edge:a>b")?.trace).toBe(0.75)
    // A mark that isn't a path can't be drawn on, so it fades.
    const boxes = Motion.frame(Motion.traced(Motion.plan(picture(), picture(node), LINEAR), ["node:a"]), 0.25)
    expect([boxes.marks[0]?.trace, boxes.marks[0]?.opacity]).toEqual([undefined, 0.25])
    expect(Motion.frame(coming, 1)).toBe(coming.to)
  })

  it("brings a traced line's filled head in over the last quarter, as the line reaches it, and takes it over the first as the line goes", () => {
    // An arrowhead at the ell's end: a filled path, whose fill a dash can't draw on.
    const head: Mark.Mark = { id: "edge:a>b:arrow:0", role: "arrow", of: [], shape: { type: "path", segments: [["M", 30, 40], ["L", 26, 32], ["L", 34, 32], ["Z"]] }, fill: "fg" }
    const coming = Motion.traced(Motion.plan(picture(), picture(ELL, head), LINEAR), ["edge:a>b"])
    const going = Motion.traced(Motion.plan(picture(ELL, head), picture(), LINEAR), ["edge:a>b"])
    const of = (plan: Motion.Plan, share: number) => {
      const mark = Motion.frame(plan, share).marks.find((each) => each.id === head.id)
      return [mark?.trace, mark?.opacity]
    }
    expect([of(coming, 0), of(coming, 0.5), of(coming, 0.875)]).toEqual([[undefined, 0], [undefined, 0], [undefined, 0.5]])
    expect([of(going, 0.125), of(going, 0.5)]).toEqual([[undefined, 0.5], [undefined, 0]])
  })
})
