/**
 * kit/Chart's shared scales and settled axes: sibling charts resolved onto one domain per axis, as Vega-Lite's
 * `resolve` (an axis `"independent"` keeps each chart's own), and an axis settled with its plot in at most two passes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Chart from "effect-diagram/kit/Chart"
import * as Testing from "effect-diagram/testing"
import { Gantt, resolve as resolveGantt, timeSpan } from "effect-diagram/types/gantt"
import type { Model_ as GanttModel } from "effect-diagram/types/gantt"
import { resolve as resolveTimeline } from "effect-diagram/types/timeline"
import { resolve } from "effect-diagram/types/xychart"
import type { Model_ as XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isRect } from "./tags.ts"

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
    const a = chart([1, 4, 9])
    const b = chart([40, 130, 170])
    const [ra, rb] = resolve([a, b])
    expect(ra?.y).toEqual(rb?.y)
    expect([ra?.y?.min, ra?.y?.max]).toEqual([0, 180])
    const [ia, ib] = resolve([a, b], { scale: { y: "independent" } })
    expect([ia?.y, ib?.y]).toEqual([a.y, b.y])
  })

  it.effect("puts gantt charts side by side on one time scale: drawn at one width, a date sits at one x in each", () =>
    Effect.gen(function*() {
      const chart = (start: string, days: number): GanttModel => ({
        tasks: [{ id: "t", name: "Task", start, duration: `${days}d` }]
      })
      const a = chart("2024-01-01", 10)
      const b = chart("2024-01-20", 5)
      const [ra, rb] = resolveGantt([a, b])
      expect(ra?.domain).toEqual(rb?.domain)
      expect(ra?.domain).toEqual([timeSpan(a)?.[0], timeSpan(b)?.[1]])
      expect(resolveGantt([a, b], { scale: { x: "independent" } })).toEqual([a, b])
      // A task's bar starts where the shared axis puts its date: b's bar is right of a's start by the days between.
      const left = (m: GanttModel) =>
        Diagram.draw(Gantt, m, { width: 800 }).pipe(
          Effect.map(({ scene }) => Array.findFirst(scene.marks, (k) => k.id === "tasks/t" && isRect(k)))
        )
      const ba = yield* left(ra ?? a)
      const bb = yield* left(rb ?? b)
      const x = (o: typeof ba) => (Option.isSome(o) && isRect(o.value) ? o.value.x : Number.NaN)
      expect(x(bb)).toBeGreaterThan(x(ba))
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))

  it("puts timelines on one scale of periods: numbers in order, a missing period added empty", () => {
    const a = { periods: [{ name: "2004", events: ["Gmail"] }, { name: "1991", events: ["Web"] }] }
    const b = { periods: [{ name: "2010", events: ["iPad"] }] }
    const [ra, rb] = resolveTimeline([a, b])
    expect(Array.map(ra?.periods ?? [], (p) => p.name)).toEqual(["1991", "2004", "2010"])
    expect(Array.map(rb?.periods ?? [], (p) => [p.name, p.events?.length ?? 0])).toEqual([["1991", 0], ["2004", 0], [
      "2010",
      1
    ]])
    const named = resolveTimeline([{ periods: [{ name: "Spring", events: [] }] }, {
      periods: [{ name: "Fall", events: [] }]
    }])
    expect(Array.map(named[1]?.periods ?? [], (p) => p.name)).toEqual(["Spring", "Fall"])
    expect(resolveTimeline([a, b], { scale: { x: "independent" } })).toEqual([a, b])
  })

  it("formats extreme, scientific, negative-zero, and fractional numbers identically to en-US ICU", () => {
    const cases = [
      0,
      -0,
      1,
      -1,
      12.345,
      1.005,
      -1.005,
      999.999,
      1_234_567.891,
      1e-7,
      -1e-7,
      5e-7,
      4.999e-7,
      1e-20,
      5e-324,
      1e21,
      1.5e21,
      1.23e21,
      1.234e21,
      -1.23456789e25,
      1e100,
      Number.MAX_VALUE,
      -Number.MAX_VALUE
    ]
    for (const digits of [0, 1, 2, 6, 8]) {
      for (const v of cases) {
        expect(Chart.formatNumber(v, digits), `${v} (${digits})`).toBe(
          v.toLocaleString("en-US", { maximumFractionDigits: digits })
        )
      }
    }
    expect(Chart.formatNumber(Number.NaN)).toBe("NaN")
    expect(Chart.formatNumber(Infinity)).toBe("Infinity")
    expect(Chart.formatNumber(-Infinity)).toBe("-Infinity")
  })
})
