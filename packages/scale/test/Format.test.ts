/** `Time.format` (d3's `utcFormat` directives) and `Time.multiFormat` (the label a tick gets unasked). */
import * as Time from "@effect-diagram/scale/Time"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const at = (year: number, month: number, day = 1, hour = 0, minute = 0, second = 0, ms = 0) =>
  Date.UTC(year, month - 1, day, hour, minute, second, ms)

/** Sunday 2026-03-08, 09:05:07.009: the year's 67th day. */
const t = at(2026, 3, 8, 9, 5, 7, 9)

describe("format's directives", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["%a %A", "Sun Sunday"],
    ["%b %B", "Mar March"],
    ["%Y-%m-%d", "2026-03-08"],
    ["%y|%e|%j", "26| 8|067"],
    ["%H:%M:%S.%L", "09:05:07.009"],
    ["%I %p %f", "09 AM 009000"],
    ["%q %u %w", "1 7 0"],
    // Ten Sundays and nine Mondays by March 8th; the ISO week is that of Thursday the 5th.
    ["%U %W %V", "10 09 10"],
    ["%G %g", "2026 26"],
    ["%x", "3/8/2026"],
    ["%X", "9:05:07 AM"],
    ["%c", "3/8/2026, 9:05:07 AM"],
    ["%Z %%", "+0000 %"],
    ["day %-d of %-m", "day 8 of 3"],
    ["%_d|%_m|%0e|%-H", " 8| 3|08|9"],
    ["%k%-k", "kk"],
    ["100%", "100%"],
    ["a\n%Y", "a\n2026"],
    ["", ""]
  ]
  for (const [spec, expected] of cases) {
    it(`writes ${JSON.stringify(spec)} as ${JSON.stringify(expected)}`, () => {
      expect(Time.format(spec)(t)).toBe(expected)
    })
  }

  it("writes the epoch time in milliseconds and in whole seconds", () => {
    expect(Time.format("%Q %s")(t)).toBe(`${t} ${Math.floor(t / 1000)}`)
    expect(Time.format("%s")(-1)).toBe("-1")
  })

  it("counts noon as 12 PM and midnight as 12 AM", () => {
    expect(Time.format("%I %p")(at(2026, 3, 8, 12))).toBe("12 PM")
    expect(Time.format("%I %p")(at(2026, 3, 8))).toBe("12 AM")
    expect(Time.format("%H %I")(at(2026, 3, 8, 21))).toBe("21 09")
  })

  it("counts quarters by three months", () => {
    const quarters = Array.map([3, 4, 12], (month) => Time.format("%q")(at(2026, month)))
    expect(quarters).toEqual(["1", "2", "4"])
  })

  const iso: ReadonlyArray<readonly [string, number, string]> = [
    ["a January Friday to the year before", at(2027, 1, 1), "2026-W53"],
    ["a December Monday to the year after", at(2024, 12, 30), "2025-W01"],
    ["a January Sunday to the year before", at(2021, 1, 3, 23), "2020-W53"],
    ["a January Monday to its own year", at(2021, 1, 4), "2021-W01"]
  ]
  for (const [name, time, expected] of iso) {
    it(`gives, in ISO weeks, ${name}`, () => {
      expect(Time.format("%G-W%V")(time)).toBe(expected)
    })
  }

  it("counts no week before the year's first Sunday, or Monday", () => {
    expect(Time.format("%U %W")(at(2026, 1, 1))).toBe("00 00")
    expect(Time.format("%U %W")(at(2026, 1, 4))).toBe("01 00")
  })

  it("keeps a year's sign and its last four digits", () => {
    expect(Time.format("%Y %y")(Time.utc(-5, 0))).toBe("-0005 -05")
    expect(Time.format("%Y")(Time.utc(12_345, 0))).toBe("2345")
  })

  for (const bad of [NaN, Infinity]) {
    it(`writes nothing for ${bad}`, () => {
      expect(Time.format("at %Y")(bad)).toBe("")
    })
  }
})

describe("multiFormat names a time by the finest thing it is not whole in", () => {
  const cases: ReadonlyArray<readonly [string, number, string]> = [
    ["milliseconds", at(2026, 3, 18, 13, 45, 30, 50), ".050"],
    ["a fraction of a millisecond", 1000.5, ".000"],
    ["seconds", at(2026, 3, 18, 13, 45, 5), ":05"],
    ["minutes", at(2026, 3, 18, 13, 45), "01:45"],
    ["minutes after midnight", at(2026, 3, 18, 0, 45), "12:45"],
    ["an afternoon hour", at(2026, 3, 18, 13), "01 PM"],
    ["noon", at(2026, 3, 18, 12), "12 PM"],
    ["a morning hour", at(2026, 3, 18, 9), "09 AM"],
    ["a day within its week", at(2026, 3, 18), "Wed 18"],
    ["a Sunday", at(2026, 3, 15), "Mar 15"],
    ["a month", at(2026, 2), "February"],
    ["a year", at(2026, 1), "2026"],
    ["a year before 0", Time.utc(-5, 0), "-0005"]
  ]
  for (const [name, time, expected] of cases) {
    it(`names ${name} "${expected}"`, () => {
      expect(Time.multiFormat(time)).toBe(expected)
    })
  }
})
