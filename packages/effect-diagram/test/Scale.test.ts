/** Scale: data to positions, and ticks that fit their room: at most ten automatic ones, thinning reported. */
import { describe, expect, it } from "@effect/vitest"
import * as Scale from "effect-diagram/Scale"

/** Labels 7 px a character. */
const width = (label: string) => label.length * 7

describe("Scale.make", () => {
  it("maps linear, log, band and point domains to the range", () => {
    expect(Scale.make({ kind: "linear", domain: [0, 10], range: [0, 100] }).map(2.5)).toBe(25)
    expect(Scale.make({ kind: "log", domain: [1, 1000], range: [0, 300] }).map(100)).toBeCloseTo(200)
    const band = Scale.make({ kind: "band", domain: ["a", "b", "c", "d"], range: [0, 100], padding: 0.2 })
    expect(band.bandwidth).toBeCloseTo((100 / 4.2) * 0.8)
    expect(band.map("a")).toBeCloseTo((100 / 4.2) * 0.2)
    expect(Scale.make({ kind: "point", domain: ["a", "b", "c"], range: [0, 100] }).map("c")).toBe(100)
  })

  it("rounds the domain out to its ticks when nice", () => {
    expect(Scale.make({ kind: "linear", domain: [3, 97], range: [0, 100], nice: true }).domain).toEqual([0, 100])
  })
})

describe("Scale.ticks", () => {
  const linear = Scale.make({ kind: "linear", domain: [0, 1000], range: [0, 1000] })

  it("gives at most ten round steps in a wide room, with no problem", () => {
    const { problems, ticks } = Scale.ticks(linear, { room: 1000, width })
    expect(ticks.length).toBeLessThanOrEqual(10)
    expect(ticks.map((t) => t.label).slice(0, 3)).toEqual(["0", "200", "400"])
    expect(problems).toEqual([])
    const fine = Scale.ticks(Scale.make({ kind: "linear", domain: [0, 100], range: [0, 5000] }), { room: 5000, width })
    expect(fine.ticks.length).toBeLessThanOrEqual(10)
  })

  it("takes a coarser step in a narrow room and says so at severity info", () => {
    const narrow = Scale.make({ kind: "linear", domain: [0, 1000], range: [0, 120] })
    const { problems, ticks } = Scale.ticks(narrow, { room: 120, width })
    expect(ticks.length).toBeLessThan(6)
    expect(problems).toMatchObject([{ code: "thinned-ticks", severity: "info" }])
  })

  it("labels times by the coarsest unit they are not a whole multiple of, every kth past ten", () => {
    const year = Scale.make({ kind: "time", domain: [Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)], range: [0, 1200] })
    const labels = Scale.ticks(year, { room: 1200, width }).ticks.map((t) => t.label)
    expect(labels.slice(0, 3)).toEqual(["2026", "March", "May"])
    expect(labels.length).toBeLessThanOrEqual(10)
  })

  it("gives powers of ten on a log scale", () => {
    const log = Scale.make({ kind: "log", domain: [1, 1e4], range: [0, 800] })
    expect(Scale.ticks(log, { room: 800, width }).ticks.map((t) => t.value)).toEqual([1, 10, 100, 1000, 10000])
  })
})

describe("Scale.thin", () => {
  it("keeps every kth of the author's ticks and reports the rest", () => {
    const band = Scale.make({
      kind: "band",
      domain: ["January", "February", "March", "April", "May", "June"],
      range: [0, 200]
    })
    const { problems, ticks } = Scale.ticks(band, { room: 200, width })
    expect(ticks.map((t) => t.label)).toEqual(["January", "March", "May"])
    expect(problems).toMatchObject([{ code: "thinned-ticks", severity: "info", expected: 6 }])
  })

  it("keeps every tick that fits, with no problem", () => {
    const band = Scale.make({ kind: "band", domain: ["a", "b", "c"], range: [0, 300] })
    expect(Scale.thin(band, band.domain.map((v) => ({ value: v, label: String(v) })), width)).toEqual({
      ticks: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }],
      problems: []
    })
  })
})
