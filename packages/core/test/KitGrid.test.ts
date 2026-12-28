import * as Grid from "@effect-diagram/core/kit/Grid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

type Cell = { readonly col: number; readonly span: number; readonly w: number }

/** Whether every cell fits the columns it spans, with `gap` between them. */
const fits = (widths: ReadonlyArray<number>, cells: ReadonlyArray<Cell>, gap: number) =>
  Array.every(
    cells,
    (c) => Number.sumAll(widths.slice(c.col, c.col + c.span)) + (c.span - 1) * gap >= c.w - 1e-9
  )

describe("kit/Grid's fitted tracks", () => {
  it("make each column as wide as its widest one-column part", () => {
    const { passes, widths } = Grid.fitTracks(3, [{ col: 0, span: 1, w: 40 }, { col: 2, span: 1, w: 90 }], 10)
    expect(widths).toStrictEqual([40, 0, 90])
    expect(passes).toBe(1)
  })

  it("share a spanning part's shortfall among its columns by their widths", () => {
    const { widths } = Grid.fitTracks(2, [{ col: 0, span: 1, w: 30 }, { col: 1, span: 1, w: 90 }, {
      col: 0,
      span: 2,
      w: 250
    }], 10)
    // 120 wide with the gap, short 120: a quarter to the first column, three quarters to the second.
    expect(widths[0]).toBeCloseTo(60, 9)
    expect(widths[1]).toBeCloseTo(180, 9)
  })

  it("leave a column alone that no spanning part is over", () => {
    const one = Array.map([10, 30, 50], (w, col) => ({ col, span: 1, w }))
    // The first two are short 60: a quarter to the first, three quarters to the second.
    expect(Grid.fitTracks(3, [...one, { col: 0, span: 2, w: 100 }], 0).widths).toEqual([25, 75, 50])
  })

  it("grow for a part that is short by less than a pixel", () => {
    const one = Array.map([10, 30], (w, col) => ({ col, span: 1, w }))
    const { widths } = Grid.fitTracks(2, [...one, { col: 0, span: 2, w: 40.5 }], 0)
    expect(Number.sumAll(widths)).toBeCloseTo(40.5, 9)
  })

  it("repeat while overlapping spans short each other, and stop with every part fitting", () => {
    const cells: ReadonlyArray<Cell> = [
      { col: 0, span: 1, w: 10 },
      { col: 1, span: 1, w: 10 },
      { col: 2, span: 1, w: 10 },
      { col: 0, span: 2, w: 200 },
      { col: 1, span: 2, w: 300 },
      { col: 0, span: 3, w: 320 }
    ]
    const { passes, widths } = Grid.fitTracks(3, cells, 8)
    expect(passes).toBeGreaterThan(1)
    expect(passes).toBeLessThanOrEqual(9)
    expect(fits(widths, cells, 8)).toBe(true)
  })

  it("always fits, however the spans tangle", () => {
    for (let seed = 1; seed <= 200; seed++) {
      let s = seed
      const next = () => (s = (s * 48271) % 2147483647) / 2147483647
      const C = 1 + Math.floor(next() * 6)
      const cells = Array.makeBy(1 + Math.floor(next() * 10), () => {
        const col = Math.floor(next() * C)
        return { col, span: 1 + Math.floor(next() * (C - col)), w: Math.floor(next() * 400) }
      })
      const { widths } = Grid.fitTracks(C, cells, 12)
      expect(fits(widths, cells, 12), `seed ${seed}`).toBe(true)
    }
  })
})
