/**
 * `Time.calendar`'s closed forms against the plain way: a day at a time, asking JavaScript's `Date` for its weekday.
 */
import * as Time from "@effect-diagram/scale/Time"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const { DAY, HOUR } = Time

/** Saturday and Sunday. */
const weekend = 0b1000001
const masks = [0, weekend, 0b0110000, 0b1111111, 0b1010101, 0b0111110]

/** 2024-01-01, a Monday. */
const base = Date.UTC(2024, 0, 1)
const d0 = base / DAY
const excluded = [d0 + 2, d0 + 3, d0 + 9, d0 + 10, d0 + 11]
const included = [d0 + 6, d0 + 14, d0 + 20]

/** Whether a day is out, said the long way: not put back, and out by its weekday or by name. */
const out = (weekdays: number) => (day: number) =>
  !included.includes(day) && ((weekdays & (1 << new Date(day * DAY).getUTCDay())) !== 0 || excluded.includes(day))

describe("which days a calendar excludes", () => {
  it("excludes nothing unasked", () => {
    const none = Time.calendar()
    expect([none.weekdays, none.excluded, none.included, none.isExcluded(0)]).toEqual([0, [], [], false])
  })

  it("keeps seven bits of the weekday mask", () => {
    expect(Time.calendar({ weekdays: 0x80 | weekend }).weekdays).toBe(weekend)
  })

  it("keeps the named days whole, once and in order, and only those that say something", () => {
    // From 1970-01-01, a Thursday: days 2 and 3 are a weekend, 5 is a Monday.
    const made = Time.calendar({
      weekdays: weekend,
      excluded: [12.7, 8, 8, 2, 5, NaN, Infinity],
      included: [10.5, 9, 3, 3, 5, NaN]
    })
    expect([made.excluded, made.included]).toEqual([[8, 12], [3, 9, 10]])
  })

  it("answers for the whole UTC day of a time", () => {
    const made = Time.calendar({ excluded: [1] })
    expect(Array.map([DAY - 1, DAY, 2 * DAY - 1, 2 * DAY], made.isExcluded)).toEqual([false, true, true, false])
  })

  it("counts days from 1970-01-01, before it too", () => {
    expect(Array.map([-1, 0, DAY - 1, DAY], Time.dayIndex)).toEqual([-1, 0, 0, 1])
  })

  it("agrees with the day's weekday and name, before 1970 and after", () => {
    for (const weekdays of masks) {
      const made = Time.calendar({ weekdays, excluded, included })
      const days = [...Array.range(-10, 10), ...Array.range(d0 - 3, d0 + 30)]
      expect(Array.map(days, made.isExcludedDay), `mask ${weekdays}`).toEqual(Array.map(days, out(weekdays)))
    }
  })
})

describe("counting a calendar's days", () => {
  it("counts the excluded and the working days of a range as a day at a time does", () => {
    for (const weekdays of masks) {
      const made = Time.calendar({ weekdays, excluded, included })
      for (const from of [-9, d0, d0 + 2, d0 + 6]) {
        for (const length of [1, 2, 6, 7, 8, 13, 30]) {
          const to = from + length - 1
          const slow = Array.filter(Array.range(from, to), out(weekdays)).length
          const counted = [made.countExcludedDays(from, to), made.countWorkingDays(from, to)]
          expect(counted, `mask ${weekdays}, ${from} to ${to}`).toEqual([slow, length - slow])
        }
      }
    }
  })

  it("counts none in a range that ends before it starts", () => {
    const made = Time.calendar({ weekdays: weekend, excluded })
    for (const to of [d0 - 1, d0 - 9]) {
      expect([made.countExcludedDays(d0, to), made.countWorkingDays(d0, to)]).toEqual([0, 0])
    }
  })
})

describe("pushEnd", () => {
  /** A day at a time: each excluded day in `(start, end]` puts the end one day later. */
  const slowly = (weekdays: number, start: number, end: number, limit: number) => {
    const isOut = (t: number) => out(weekdays)(Math.floor(t / DAY))
    let e = end
    let shownEnd: number | undefined
    let invalid = false
    let pushed = 0
    for (let day = start + DAY; day <= e; day += DAY) {
      if (!invalid) shownEnd = e
      invalid = isOut(day)
      if (invalid) {
        e += DAY
        if (++pushed > limit) return undefined
      }
    }
    return { end: e, shownEnd, pushed }
  }

  // Friday 2026-03-06, to Saturday: the weekend goes by and the task ends on Monday.
  const friday = Date.UTC(2026, 2, 6)

  it("moves an end past a weekend, and shows the bar ending where it began", () => {
    expect(Time.calendar({ weekdays: weekend }).pushEnd(friday, friday + DAY)).toEqual({
      end: friday + 3 * DAY,
      shownEnd: friday + DAY,
      pushed: 2
    })
  })

  it("leaves a task of less than a day as it is", () => {
    const made = Time.calendar({ weekdays: 0b1111111 })
    for (const end of [friday, friday + DAY - 1, friday - DAY]) {
      expect(made.pushEnd(friday, end)).toEqual({ end, shownEnd: undefined, pushed: 0 })
    }
  })

  it("agrees with a day at a time, for every mask, start, length and limit", () => {
    for (const weekdays of masks) {
      const made = Time.calendar({ weekdays, excluded, included })
      for (const hours of [0, 6]) {
        for (const days of [1, 2, 3, 5, 7, 14, 25]) {
          const start = base + hours * HOUR
          const end = start + days * DAY + (hours > 0 ? 3 * HOUR : 0)
          for (const limit of [0, 2, 3, 10, 50]) {
            const name = `mask ${weekdays}, ${days} days, limit ${limit}, from ${hours} h`
            expect(made.pushEnd(start, end, limit), name).toEqual(slowly(weekdays, start, end, limit))
          }
        }
      }
    }
  })

  it("gives up where every day is excluded", () => {
    expect(Time.calendar({ weekdays: 0b1111111 }).pushEnd(friday, friday + DAY)).toBeUndefined()
  })

  it("pushes up to ten thousand days unless given a limit", () => {
    const run = (days: number) => Time.calendar({ excluded: Array.range(1, days) }).pushEnd(0, DAY)?.pushed
    expect([run(10_000), run(10_001)]).toEqual([10_000, undefined])
  })
})
