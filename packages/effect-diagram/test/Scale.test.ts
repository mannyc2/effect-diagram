/** Scale: data to positions, and ticks that fit their room: at most ten automatic ones, thinning reported. */
import { describe, expect, it } from "@effect/vitest"
import * as Scale from "effect-diagram/Scale"
import * as Time from "effect-diagram/Time"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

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
    expect(Array.map(ticks, (t) => t.label).slice(0, 3)).toEqual(["0", "200", "400"])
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
    const labels = Array.map(Scale.ticks(year, { room: 1200, width }).ticks, (t) => t.label)
    expect(labels.slice(0, 3)).toEqual(["2026", "March", "May"])
    expect(labels.length).toBeLessThanOrEqual(10)
  })

  it("gives powers of ten on a log scale", () => {
    const log = Scale.make({ kind: "log", domain: [1, 1e4], range: [0, 800] })
    expect(Array.map(Scale.ticks(log, { room: 800, width }).ticks, (t) => t.value)).toEqual([1, 10, 100, 1000, 10000])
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
    expect(Array.map(ticks, (t) => t.label)).toEqual(["January", "March", "May"])
    expect(problems).toMatchObject([{ code: "thinned-ticks", severity: "info", expected: 6 }])
  })

  it("keeps every tick that fits, with no problem", () => {
    const band = Scale.make({ kind: "band", domain: ["a", "b", "c"], range: [0, 300] })
    expect(Scale.thin(band, Array.map(band.domain, (v) => ({ value: v, label: String(v) })), width)).toEqual({
      ticks: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }],
      problems: []
    })
  })

  it("handles extreme domains, log <= 0 & sub-decade, band/point edge cases, ordinals, and time helpers", () => {
    // [1e16, 1e16 + 10] terminates without infinite loop (float ULP > step).
    const huge = Scale.make({ kind: "linear", domain: [1e16, 1e16 + 10], range: [0, 500] })
    expect(Scale.ticks(huge, { room: 500, width }).ticks.length).toBeLessThanOrEqual(10)
    // Constant linear domain returns [5].
    const constant = Scale.make({ kind: "linear", domain: [5, 5], range: [0, 200] })
    expect(Array.map(Scale.ticks(constant, { room: 200, width }).ticks, (t) => t.value)).toEqual([5])
    // Log scale guards v <= 0, d0 <= 0 ticks, and sub-decade [2, 9].
    const logZero = Scale.make({ kind: "log", domain: [0, 100], range: [0, 400] })
    expect(Number.isFinite(logZero.map(0))).toBe(true)
    expect(Number.isFinite(logZero.map(-5))).toBe(true)
    expect(Array.map(Scale.ticks(logZero, { room: 400, width }).ticks, (t) => t.value)).toEqual([1, 10, 100])
    const subDecade = Scale.make({ kind: "log", domain: [2, 9], range: [0, 400] })
    expect(Scale.ticks(subDecade, { room: 400, width }).ticks.length).toBeGreaterThan(0)
    // Descending domain preserved; empty string ignored.
    const desc = Scale.make({ kind: "linear", domain: [100, "", 0], range: [0, 100] })
    expect(desc.domain).toEqual([100, 0])
    expect(desc.map(100)).toBe(0)
    expect(Number.isNaN(desc.map(""))).toBe(true)
    // Band/point padding clamped < 1, reversed range non-negative bandwidth, duplicate deduped, 1-item point midpoint.
    const revBand = Scale.make({ kind: "band", domain: ["a", "a", "b"], range: [100, 0], padding: 1.5 })
    expect(revBand.domain).toEqual(["a", "b"])
    expect(revBand.bandwidth).toBeGreaterThanOrEqual(0)
    expect(revBand.map("a")).toBeLessThanOrEqual(100)
    expect(revBand.map("b")).toBeGreaterThanOrEqual(0)
    expect(Scale.make({ kind: "point", domain: ["only"], range: [20, 80] }).map("only")).toBe(50)
    // Ordinals: "2nd" and "3rd", not "2th" / "3th".
    const six = Scale.make({
      kind: "band",
      domain: ["January", "February", "March", "April", "May", "June"],
      range: [0, 200]
    })
    expect(Scale.ticks(six, { room: 200, width }).problems[0]?.message).toContain("2nd")
    const nine = Scale.make({
      kind: "band",
      domain: globalThis.Array.from({ length: 6 }, (_, i) => `September${i}`),
      range: [0, 200]
    })
    expect(Scale.ticks(nine, { room: 200, width }).problems[0]?.message).toContain("3rd")
    // Time helpers: reversed range, direct ms stepping, fractional ms floor, negative year padding.
    expect(Time.autoStep(Time.DAY * 10, 0, 5)).toEqual(Time.autoStep(0, Time.DAY * 10, 5))
    expect(Option.getOrUndefined(Time.every(0, 100, "millisecond", 25))).toEqual([0, 25, 50, 75, 100])
    expect(Option.isNone(Time.every(0, 100, "millisecond", 1, 10))).toBe(true)
    expect(Time.multiFormat(1000.5)).toBe(".000")
    expect(Time.multiFormat(Time.utc(-5, 0, 1))).toBe("-0005")
  })

  it("Time.calendar pushEnd matches brute-force stepping across weekday masks, overrides, and trailing streaks", () => {
    const oracle = (cal: Time.Calendar, s: number, e0: number, limit: number) => {
      let e = e0
      let last: number | undefined
      let invalid = false
      let pushed = 0
      for (let day = s + Time.DAY; day <= e; day += Time.DAY) {
        if (!invalid) last = e
        invalid = cal.isExcluded(day)
        if (invalid) e += Time.DAY
        if (invalid && ++pushed > limit) return undefined
      }
      return { end: e, shownEnd: last, pushed }
    }
    const base = Time.utc(2024, 0, 1)
    const d0 = Time.dayIndex(base)
    const masks = [0, 0b1000001, 0b0110000, 0b1111111, 0b1010101, 0b0111110]
    for (const weekdays of masks) {
      const cal = Time.calendar({
        weekdays,
        excluded: [d0 + 2, d0 + 3, d0 + 9, d0 + 10, d0 + 11],
        included: [d0 + 6, d0 + 14, d0 + 20]
      })
      for (const offsetMs of [0, 6 * Time.HOUR]) {
        for (const durDays of [0, 1, 2, 3, 5, 7, 14, 25]) {
          const s = base + offsetMs
          const e0 = s + durDays * Time.DAY + (offsetMs > 0 ? 3 * Time.HOUR : 0)
          for (const limit of [0, 3, 10, 50]) {
            expect(cal.pushEnd(s, e0, limit), `m=${weekdays} d=${durDays} l=${limit}`).toEqual(
              oracle(cal, s, e0, limit)
            )
          }
        }
      }
    }
  })

  it("steps months and years to a month's last day, and leaves a time past a date's range where it is", () => {
    expect(Time.offset(Time.utc(2024, 0, 31, 6), "month", 1)).toBe(Time.utc(2024, 1, 29, 6))
    expect(Time.offset(Time.utc(2024, 1, 29), "year", -1)).toBe(Time.utc(2023, 1, 28))
    expect(Time.floor(Time.utc(1969, 11, 31, 23), "month")).toBe(Time.utc(1969, 11, 1))
    expect([Time.floor(1e17, "day"), Time.offset(1e17, "month", 1)]).toEqual([1e17, 1e17])
    expect(Time.utc(300_000, 0)).toBeNaN()
  })
})
