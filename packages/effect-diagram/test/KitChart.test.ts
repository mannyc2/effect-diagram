/**
 * kit/Chart's shared scales and settled axes: sibling charts resolved onto one domain per axis, as Vega-Lite's
 * `resolve` (an axis `"independent"` keeps each chart's own), and an axis settled with its plot in at most two passes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Chart from "effect-diagram/kit/Chart"
import { resolve } from "effect-diagram/types/xychart"
import type { Model_ as XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"

describe("kit/Chart", () => {
  it("resolves siblings' domains: shared is the union on every sibling with one, independent keeps each", () => {
    const siblings: ReadonlyArray<Chart.Domains> = [{ x: [0, 10], y: [0, 5] }, { y: [-2, 3] }, { x: [5, 20] }]
    expect(Chart.resolveDomains(siblings)).toEqual([
      { x: [0, 20], y: [-2, 5] },
      { x: undefined, y: [-2, 5] },
      { x: [0, 20], y: undefined }
    ])
    expect(Chart.resolveDomains(siblings, { scale: { y: "independent" } })).toEqual([
      { x: [0, 20], y: [0, 5] },
      { x: undefined, y: [-2, 3] },
      { x: [0, 20], y: undefined }
    ])
  })

  it("settles an axis with its plot: stops when the room holds, and makes ticks twice at most", () => {
    // Ticks for a room: one per 50 px; the axis is 10 px per tick, and the plot is what 400 px leaves.
    const ticks = (room: number) => Math.max(1, Math.floor(room / 50))
    const held = Chart.settleAxis({ room: 300, ticks, roomFor: () => 300 })
    expect(held).toEqual({ room: 300, ticks: 6, passes: 1 })
    const settled = Chart.settleAxis({ room: 400, ticks, roomFor: (n) => 400 - 10 * n })
    // 400 → 8 ticks → 320 → 6 ticks → 340: two passes, the ticks made for the room before last.
    expect(settled).toEqual({ room: 340, ticks: 6, passes: 2 })
    expect(Chart.settleAxis({ room: 400, ticks, roomFor: (n) => 400 - 10 * n, passes: 5 }).passes).toBeLessThanOrEqual(
      5
    )
  })

  it("puts sibling XY charts on one value axis, on round numbers, unless the axis is independent", () => {
    const chart = (values: ReadonlyArray<number>): XyChart => ({
      series: [{ kind: "bar", title: "s" }],
      rows: Array.map(values, (v, i) => ({ label: `r${i}`, values: [v] }))
    })
    const [a, b] = [chart([1, 4, 9]), chart([40, 130, 170])]
    const [ra, rb] = resolve([a, b])
    expect(ra?.y).toEqual(rb?.y)
    expect([ra?.y?.min, ra?.y?.max]).toEqual([0, 180])
    const [ia, ib] = resolve([a, b], { scale: { y: "independent" } })
    expect([ia?.y, ib?.y]).toEqual([a.y, b.y])
  })
})
