/** A Gantt chart's dates as dayjs reads, adds and excludes them, asked of the reader itself, below the chart. */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { add, excluder, loose, parse } from "../../types/src/types/gantt/dates.ts"

describe("Gantt dates", () => {
  it("reads zoned dates, year 0000 and every token, refuses what is no date, adds, and knows an excluded day", () => {
    const ref = Date.UTC(2026, 0, 15)
    expect(parse("2026-02-31T00:00:00Z", "YYYY-MM-DDTHH:mm:ssZ", ref)).toBeUndefined()
    expect(parse("2026-Foo-01Z", "YYYY-MMM-DDZ", ref)).toBeUndefined()
    expect(parse("2026-03-15T10:00:00+99:99", "YYYY-MM-DDTHH:mm:ssZ", ref)).toBeUndefined()
    expect(parse("2026-03-15T10:30:00+05:30", "YYYY-MM-DDTHH:mm:ssZ", ref)).toBe(Date.UTC(2026, 2, 15, 5, 0))
    const year0 = Date.parse("0000-01-01T00:00:00.000Z")
    expect(parse("0000-01-01", "YYYY-MM-DD", ref)).toBe(year0)
    expect(parse("0000", "YYYY", ref)).toBe(year0)
    const t0 = performance.now()
    expect(parse(String.repeat("a", 100), String.repeat("MMMM", 25), ref)).toBeUndefined()
    expect(parse(String.repeat("1", 40), String.repeat("M", 25), ref)).toBeUndefined()
    expect(performance.now() - t0).toBeLessThan(200)
    expect(parse("2026-W01-1", "GGGG-[W]WW-d", ref)).toBe(Date.UTC(2025, 11, 29))
    expect(parse("2026-Q2", "YYYY-[Q]Q", ref)).toBe(Date.UTC(2026, 3, 1))
    expect(parse("2026-01-15 24:00", "YYYY-MM-DD kk:mm", ref)).toBe(Date.UTC(2026, 0, 15, 0, 0))
    expect(parse("2026-01-15 Thursday", "YYYY-MM-DD dddd", ref)).toBe(Date.UTC(2026, 0, 15))
    expect(parse("2026-01-15 Friday", "YYYY-MM-DD dddd", ref)).toBeUndefined()
    expect(parse("1700000000.5", "X", ref)).toBe(1700000000500)
    expect(parse("+1700000000", "X", ref)).toBe(1700000000000)
    expect(loose("2026-01-05T24:01:00Z")).toBeUndefined()
    expect(loose("2026-01-05T12:00:00+25:00")).toBeUndefined()
    expect(loose("2026-01/05")).toBeUndefined()
    expect(loose("2026-01-05T24:00:00.000Z")).toBe(Date.UTC(2026, 0, 6))
    expect(add(ref, 1.5, "ms")).toBe(ref + 2)
    expect(add(ref, 1, "bogus")).toBeUndefined()
    const ex = excluder({ tasks: [], excludes: [" weekends "], includes: [" sunday "] }, "YYYY-MM-DD")
    expect(ex?.(Date.UTC(2026, 0, 17))).toBe(true) // Saturday
    expect(ex?.(Date.UTC(2026, 0, 18))).toBe(false) // Sunday included
    // Includes first, then excludes (Mermaid's `isInvalidDate`): an included weekday keeps a date excluded by name.
    const monday = excluder({ tasks: [], excludes: ["2024-01-01"], includes: ["monday"] }, "YYYY-MM-DD")
    expect(monday?.(Date.UTC(2024, 0, 1))).toBe(false)
    const saturday = excluder({ tasks: [], excludes: ["weekends", "2024-01-06"], includes: ["saturday"] }, "YYYY-MM-DD")
    expect([saturday?.(Date.UTC(2024, 0, 6)), saturday?.(Date.UTC(2024, 0, 7))]).toEqual([false, true])
    // Mermaid asks for a day as an ISO date and in the chart's format: here 6 September and 9 June, no other day of either.
    const both = excluder({ tasks: [], excludes: ["2012-09-06"] }, "YYYY-DD-MM")
    const days = [Date.UTC(2012, 8, 6), Date.UTC(2012, 5, 9), Date.UTC(2012, 8, 9), Date.UTC(2012, 5, 6)]
    expect(Array.map(days, (day) => both?.(day))).toEqual([true, true, false, false])
  })
})
