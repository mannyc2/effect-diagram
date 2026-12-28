/** `Time`'s calendar arithmetic: fields, floors, offsets, the steps between two times and the round steps. */
import * as Time from "@effect-diagram/scale/Time"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const at = (year: number, month: number, day = 1, hour = 0, minute = 0, second = 0, ms = 0) =>
  Date.UTC(year, month - 1, day, hour, minute, second, ms)

describe("fields and utc", () => {
  it("names the units and the lengths of the calendar", () => {
    expect([Time.SECOND, Time.MINUTE, Time.HOUR, Time.DAY, Time.WEEK]).toEqual([
      1000,
      60_000,
      3_600_000,
      86_400_000,
      604_800_000
    ])
    expect([Time.MONTHS.length, Time.MONTHS[0], Time.MONTHS[11]]).toEqual([12, "January", "December"])
    expect([Time.WEEKDAYS.length, Time.WEEKDAYS[0], Time.WEEKDAYS[6]]).toEqual([7, "Sunday", "Saturday"])
  })

  it("reads a time's calendar fields, months from 1 and Sunday 0", () => {
    // 2026-12-28 is a Monday.
    expect(Time.fields(at(2026, 12, 28, 13, 45, 30, 5))).toMatchObject({
      year: 2026,
      month: 12,
      day: 28,
      weekDay: 1,
      hour: 13,
      minute: 45,
      second: 30,
      millisecond: 5
    })
  })

  it("reads a fraction of a millisecond as the millisecond before", () => {
    expect(Time.fields(-0.5)).toMatchObject({ year: 1969, month: 12, day: 31, millisecond: 999 })
  })

  it("reads a time no date holds as the epoch", () => {
    expect(Time.fields(1e17)).toMatchObject({ year: 1970, month: 1, day: 1 })
  })

  const made: ReadonlyArray<readonly [string, number, number]> = [
    ["a date with months from 0", Time.utc(2026, 2, 18, 13, 45, 30, 5), at(2026, 3, 18, 13, 45, 30, 5)],
    ["the first of the month without a day", Time.utc(2026, 2), at(2026, 3)],
    ["a month past December into the next year", Time.utc(2026, 12), at(2027, 1)],
    ["a month before January into the year before", Time.utc(2026, -1), at(2025, 12)],
    ["a day past its month into the next", Time.utc(2026, 1, 29), at(2026, 3, 1)]
  ]
  for (const [name, time, expected] of made) {
    it(`makes ${name}`, () => {
      expect(time).toBe(expected)
    })
  }

  it("is NaN past what a date holds", () => {
    expect(Time.utc(300_000, 0)).toBeNaN()
  })
})

describe("offset and floor", () => {
  // A Wednesday.
  const t = at(2026, 3, 18, 13, 45, 30, 500)

  const moves: ReadonlyArray<readonly [string, number, Time.Unit, number, number]> = [
    ["milliseconds", t, "millisecond", 5, t + 5],
    ["seconds back", t, "second", -30, at(2026, 3, 18, 13, 45, 0, 500)],
    ["minutes", t, "minute", 15, at(2026, 3, 18, 14, 0, 30, 500)],
    ["hours", t, "hour", 11, at(2026, 3, 19, 0, 45, 30, 500)],
    ["days", t, "day", 14, at(2026, 4, 1, 13, 45, 30, 500)],
    ["weeks", t, "week", 2, at(2026, 4, 1, 13, 45, 30, 500)],
    ["a month to a shorter one's last day", at(2026, 1, 31, 6), "month", 1, at(2026, 2, 28, 6)],
    ["a month to a leap February's last day", at(2024, 1, 31, 6), "month", 1, at(2024, 2, 29, 6)],
    ["months back", at(2026, 3, 18), "month", -3, at(2025, 12, 18)],
    ["a year from a leap day", at(2024, 2, 29), "year", -1, at(2023, 2, 28)]
  ]
  for (const [name, from, unit, n, expected] of moves) {
    it(`moves by ${name}`, () => {
      expect(Time.offset(from, unit, n)).toBe(expected)
    })
  }

  const floors: ReadonlyArray<readonly [Time.Unit, number]> = [
    ["millisecond", t],
    ["second", at(2026, 3, 18, 13, 45, 30)],
    ["minute", at(2026, 3, 18, 13, 45)],
    ["hour", at(2026, 3, 18, 13)],
    ["day", at(2026, 3, 18)],
    ["week", at(2026, 3, 15)],
    ["month", at(2026, 3)],
    ["year", at(2026, 1)]
  ]
  for (const [unit, expected] of floors) {
    it(`floors to the start of the ${unit}`, () => {
      expect(Time.floor(t, unit)).toBe(expected)
    })
  }

  it("floors to a week that starts on Monday when asked", () => {
    expect(Time.floor(t, "week", 1)).toBe(at(2026, 3, 16))
  })

  it("floors before 1970 back, not towards it", () => {
    expect(Time.floor(at(1969, 12, 31, 23), "month")).toBe(at(1969, 12))
  })

  it("leaves a time no date holds where it is", () => {
    expect([Time.floor(1e17, "day"), Time.offset(1e17, "month", 1)]).toEqual([1e17, 1e17])
  })
})

describe("every", () => {
  const every = (from: number, to: number, unit: Time.Unit, step: number, limit?: number) =>
    Option.getOrUndefined(Time.every(from, to, unit, step, limit))

  const cases: ReadonlyArray<readonly [string, number, number, Time.Unit, number, ReadonlyArray<number>]> = [
    ["each day from the first whole one, the end counted", at(2026, 1, 1, 12), at(2026, 1, 4), "day", 1, [
      at(2026, 1, 2),
      at(2026, 1, 3),
      at(2026, 1, 4)
    ]],
    ["days 1, 3, 5 and so on of each month by two", at(2026, 1, 29), at(2026, 2, 4), "day", 2, [
      at(2026, 1, 29),
      at(2026, 1, 31),
      at(2026, 2, 1),
      at(2026, 2, 3)
    ]],
    ["the hours of the day that six divides", at(2026, 1, 1, 5), at(2026, 1, 1, 18), "hour", 6, [
      at(2026, 1, 1, 6),
      at(2026, 1, 1, 12),
      at(2026, 1, 1, 18)
    ]],
    ["quarter hours", at(2026, 1, 1, 0, 10), at(2026, 1, 1, 0, 40), "minute", 15, [
      at(2026, 1, 1, 0, 15),
      at(2026, 1, 1, 0, 30)
    ]],
    ["half minutes", at(2026, 1, 1, 0, 0, 10), at(2026, 1, 1, 0, 1, 10), "second", 30, [
      at(2026, 1, 1, 0, 0, 30),
      at(2026, 1, 1, 0, 1)
    ]],
    // 2026-01-11 and 01-25 are an even number of weeks after the week of 1970-01-01.
    ["every second week, counted from 1970", at(2026, 1, 1), at(2026, 1, 31), "week", 2, [
      at(2026, 1, 11),
      at(2026, 1, 25)
    ]],
    ["the quarters", at(2025, 11), at(2026, 8), "month", 3, [at(2026, 1), at(2026, 4), at(2026, 7)]],
    ["the years that five divides", at(2013, 6), at(2026, 1), "year", 5, [at(2015, 1), at(2020, 1), at(2025, 1)]],
    ["each year", at(2024, 6), at(2026, 1), "year", 1, [at(2025, 1), at(2026, 1)]],
    ["multiples of 25 ms", 10, 100, "millisecond", 25, [25, 50, 75, 100]],
    ["one for a step under one", 0, 2 * Time.SECOND, "second", 0.5, [0, 1000, 2000]],
    ["a time on the grid alone", at(2026, 1), at(2026, 1), "day", 1, [at(2026, 1)]],
    ["nothing where no grid time lies between", 1, 2, "second", 1, []]
  ]
  for (const [name, from, to, unit, step, expected] of cases) {
    it(`gives ${name}`, () => {
      expect(every(from, to, unit, step)).toEqual(expected)
    })
  }

  const refused: ReadonlyArray<readonly [string, number, number, number]> = [
    ["an end before the start", 10, 0, 1],
    ["a step of 0", 0, 10, 0],
    ["a step under 0", 0, 10, -1],
    ["a start that is no number", NaN, 10, 1],
    ["an endless end", 0, Infinity, 1],
    ["a step that is no number", 0, 10, NaN]
  ]
  for (const [name, from, to, step] of refused) {
    it(`gives nothing at all for ${name}`, () => {
      expect(every(from, to, "millisecond", step)).toBeUndefined()
    })
  }

  it("gives none when the steps would be more than the limit", () => {
    expect(every(0, 10 * Time.DAY, "day", 1, 10)?.length).toBe(11)
    expect(every(0, 10 * Time.DAY + 1, "day", 1, 10)).toBeUndefined()
    expect(every(0, 20 * Time.DAY, "day", 2, 10)?.length).toBeGreaterThan(0)
  })

  it("has a limit of a thousand steps unless given one", () => {
    expect(every(0, 1000, "millisecond", 1)?.length).toBe(1001)
    expect(every(0, 1001, "millisecond", 1)).toBeUndefined()
  })

  it("keeps a whole limit of steps that are counted one unit at a time", () => {
    // Ten steps of six hours, walked hour by hour.
    expect(every(0, 60 * Time.HOUR, "hour", 6, 10)?.length).toBe(11)
  })
})

describe("niceStep", () => {
  // 1, 2, 5 or 10 times the power of ten below span / count, the change at √2, √10 and √50.
  const cases: ReadonlyArray<readonly [number, number, number]> = [
    [100, 10, 10],
    [14, 10, 1],
    [15, 10, 2],
    [31, 10, 2],
    [32, 10, 5],
    [70, 10, 5],
    [71, 10, 10],
    [0.3, 10, 0.02],
    [100, 0, 100],
    [0, 10, 0],
    [-5, 10, 0],
    [NaN, 10, 0],
    [Infinity, 10, 0]
  ]
  for (const [span, count, expected] of cases) {
    it(`is ${expected} for ${count} steps over ${span}`, () => {
      expect(Time.niceStep(span, count)).toBeCloseTo(expected, 12)
    })
  }
})

describe("autoStep", () => {
  const { DAY, HOUR, MINUTE, SECOND } = Time

  // For ten steps: the rung of d3's ladder whose length is nearest, by ratio, to a tenth of the span.
  const cases: ReadonlyArray<readonly [string, number, Time.Unit, number]> = [
    ["half a second", 500, "millisecond", 50],
    ["no time at all", 0, "millisecond", 1],
    ["20 s", 20 * SECOND, "second", 1],
    ["25 s", 25 * SECOND, "second", 5],
    ["10 min", 10 * MINUTE, "minute", 1],
    ["30 h", 30 * HOUR, "hour", 3],
    ["10 days", 10 * DAY, "day", 1],
    ["20 days", 20 * DAY, "day", 2],
    ["70 days", 70 * DAY, "week", 1],
    ["300 days", 300 * DAY, "month", 1],
    ["900 days", 900 * DAY, "month", 3],
    ["3650 days", 3650 * DAY, "year", 1],
    ["a century", 36_500 * DAY, "year", 10]
  ]
  for (const [name, span, unit, step] of cases) {
    it(`takes ${step} ${unit} for ${name}`, () => {
      expect(Time.autoStep(0, span, 10)).toEqual({ unit, step })
    })
  }

  const rungs: ReadonlyArray<readonly [Time.Unit, number, number]> = [
    ["second", 1, SECOND],
    ["second", 5, SECOND],
    ["second", 15, SECOND],
    ["second", 30, SECOND],
    ["minute", 1, MINUTE],
    ["minute", 5, MINUTE],
    ["minute", 15, MINUTE],
    ["minute", 30, MINUTE],
    ["hour", 1, HOUR],
    ["hour", 3, HOUR],
    ["hour", 6, HOUR],
    ["hour", 12, HOUR],
    ["day", 1, DAY],
    ["day", 2, DAY],
    ["week", 1, Time.WEEK],
    ["month", 1, 30 * DAY],
    ["month", 3, 30 * DAY],
    ["year", 1, 365 * DAY]
  ]
  for (const [unit, step, length] of rungs) {
    it(`takes ${step} ${unit} for ten such steps`, () => {
      expect(Time.autoStep(0, 10 * step * length, 10)).toEqual({ unit, step })
    })
  }

  it("turns from weeks to months where a tenth of the span is past their mean by ratio", () => {
    // The mean of 7 and 30 days by ratio is 14.49 days.
    expect(Time.autoStep(0, 144 * DAY, 10)).toEqual({ unit: "week", step: 1 })
    expect(Time.autoStep(0, 146 * DAY, 10)).toEqual({ unit: "month", step: 1 })
  })

  it("takes the same step whichever end comes first", () => {
    expect(Time.autoStep(10 * DAY, 0, 10)).toEqual({ unit: "day", step: 1 })
  })

  it("counts a count under 1 as 1", () => {
    expect(Array.map([0, 1], (count) => Time.autoStep(0, DAY, count))).toEqual([
      { unit: "day", step: 1 },
      { unit: "day", step: 1 }
    ])
  })
})
