/**
 * Where a chart's places and values are drawn (src/internal/kit/Coord.ts): a cartesian coordinate, its places across
 * and its values up or, flipped, its places down and its values across, and a polar one, an angle clockwise from the
 * top and a distance from the middle, with a slice between two angles. Held through the xy chart's, the radar's and the
 * pie's drawings, which are drawn on it.
 */
import { describe, expect, it } from "@effect/vitest"
import { Mark, Picture } from "effect-diagram"
import { Pie, Radar, XyChart } from "effect-diagram/types"

/** Numbers each within a billionth of the one expected at its place. */
const near = (found: ReadonlyArray<number>, expected: ReadonlyArray<number>): void => {
  expect(found).toHaveLength(expected.length)
  expected.forEach((value, index) => expect(found[index]).toBeCloseTo(value, 9))
}

/** A picture's marks of a role, as their paths' points: each move, line and curve's end. */
const pointsOf = (picture: Picture.Picture, role: string): ReadonlyArray<ReadonlyArray<Mark.Point>> =>
  Picture.withRole(picture, role).map((mark) =>
    mark.shape.type !== "path" ? [] : mark.shape.segments.flatMap((segment) => (segment[0] === "M" || segment[0] === "L" ? [{ x: segment[1], y: segment[2] }] : segment[0] === "C" ? [{ x: segment[5], y: segment[6] }] : []))
  )

describe("a cartesian coordinate", () => {
  const chart: XyChart.Model = { xAxis: { categories: ["a", "b", "c"] }, yAxis: { min: 0, max: 4 }, series: [{ kind: "bar", values: [1, 2, 4] }] }
  const bars = (model: XyChart.Model): ReadonlyArray<Mark.Box> => Picture.withRole(XyChart.type.draw(model), "bar").flatMap((mark) => (mark.shape.type === "box" ? [mark.shape] : []))

  it("puts a vertical chart's places across and its values up, from one base, and a flipped one's places down and its values across", () => {
    const upright = bars(chart)
    near(upright.map((box) => box.y + box.height), upright.map(() => (upright[0]?.y ?? 0) + (upright[0]?.height ?? 0)))
    near(upright.map((box) => box.height / (upright[2]?.height ?? 1)), [0.25, 0.5, 1])
    expect(upright.map((box) => box.x)).toEqual([...upright.map((box) => box.x)].sort((a, b) => a - b))
    const turned = bars({ ...chart, orientation: "horizontal" })
    near(turned.map((box) => box.x), turned.map(() => turned[0]?.x ?? 0))
    near(turned.map((box) => box.width / (turned[2]?.width ?? 1)), [0.25, 0.5, 1])
    expect(turned.map((box) => box.y)).toEqual([...turned.map((box) => box.y)].sort((a, b) => a - b))
    const step = (turned[1]?.y ?? 0) - (turned[0]?.y ?? 0)
    near(turned.map((box) => box.height / step), [0.7, 0.7, 0.7])
  })

  it("draws a line's points higher for larger values, and flipped, further across", () => {
    const line: XyChart.Model = { ...chart, series: [{ kind: "line", values: [1, 2, 4] }] }
    const dots = (model: XyChart.Model) => Picture.withRole(XyChart.type.draw(model), "point").flatMap((mark) => (mark.shape.type === "ellipse" ? [mark.shape] : []))
    const upright = dots(line)
    expect(upright.map((dot) => dot.cy)).toEqual([...upright.map((dot) => dot.cy)].sort((a, b) => b - a))
    near(upright.map((dot) => ((upright[0]?.cy ?? 0) - dot.cy) / ((upright[0]?.cy ?? 0) - (upright[2]?.cy ?? 0))), [0, 1 / 3, 1])
    const turned = dots({ ...line, orientation: "horizontal" })
    near(turned.map((dot) => (dot.cx - (turned[0]?.cx ?? 0)) / ((turned[2]?.cx ?? 0) - (turned[0]?.cx ?? 0))), [0, 1 / 3, 1])
    expect(turned.map((dot) => dot.cy)).toEqual([...turned.map((dot) => dot.cy)].sort((a, b) => a - b))
  })

  it("rules a value across the places, level on a vertical chart and upright on a flipped one", () => {
    const rules = (model: XyChart.Model) => pointsOf(XyChart.type.draw(model), "grid")
    for (const [from, to] of rules(chart)) expect(from?.y).toBe(to?.y)
    for (const [from, to] of rules({ ...chart, orientation: "horizontal" })) expect(from?.x).toBe(to?.x)
  })
})

describe("a polar coordinate", () => {
  it("puts the angle 0 straight up from the middle, a quarter turn to the right and a half turn straight down, as a radar's axes run", () => {
    const radar = Radar.type.draw({ axes: ["a", "b", "c", "d"].map((id) => ({ id })), curves: [{ id: "x", values: [1, 2, 3, 4] }] })
    const ways = pointsOf(radar, "axis").map(([middle, end]) => ({ x: (end?.x ?? 0) - (middle?.x ?? 0), y: (end?.y ?? 0) - (middle?.y ?? 0) }))
    const radius = -(ways[0]?.y ?? 0)
    expect(radius).toBeGreaterThan(0)
    near(ways.flatMap((way) => [way.x, way.y]), [0, -radius, radius, 0, 0, radius, -radius, 0])
  })

  it("draws a slice between two angles from its inner radius to its outer, as a ring's half from the top round to the bottom", () => {
    const [half] = pointsOf(Pie.type.draw({ slices: [{ label: "a", value: 1 }, { label: "b", value: 1 }], ring: 0.5 }), "slice")
    const top = half?.[0] ?? { x: 0, y: 0 }
    const bottom = half?.find((point, index) => index > 0 && Math.abs(point.x - top.x) < 1e-9) ?? top
    const middle = { x: top.x, y: (top.y + bottom.y) / 2 }
    const radius = (bottom.y - top.y) / 2
    expect(radius).toBeGreaterThan(0)
    const distances = (half ?? []).map((point) => Math.hypot(point.x - middle.x, point.y - middle.y))
    const at = (reach: number): number => distances.filter((distance) => Math.abs(distance - reach) < 1e-9).length
    expect([at(radius), at(radius / 2), distances.length]).toEqual([3, 3, 6])
    for (const point of half ?? []) expect(point.x).toBeGreaterThanOrEqual(middle.x - 1e-9)
  })
})
