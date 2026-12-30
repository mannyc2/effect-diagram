/**
 * How a Gantt chart reads its dates: every token of dayjs's formats, strictly, what a format leaves out, and the ISO
 * dates a start may have besides. Each time is worked out by hand from the calendar: 1 January 2024 is a Monday.
 */
import { plan } from "@effect-diagram/types/types/gantt"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as String from "effect/String"

const iso = (t: number | undefined) => (t === undefined ? undefined : DateTime.formatIso(DateTime.makeUnsafe(t)))
const codes = (model: Parameters<typeof plan>[0]) => Array.map(plan(model).problems, (p) => p.code)

/** What an end date reads as in a format, on a chart whose first start, and so its today, is Tuesday 5 March 2024. */
const read = (dateFormat: string, end: string) => {
  const model = { dateFormat, tasks: [{ name: "a", start: "2024-03-05", end }] }
  return codes(model).includes("gantt/date") ? undefined : iso(plan(model).tasks[0]?.end)
}

type Row = readonly [name: string, format: string, text: string, time: string]
const rows = (all: ReadonlyArray<Row>) => {
  for (const [name, format, text, time] of all) {
    it(`reads ${name}: ${text} as ${format}`, () => {
      expect(read(format, text)).toBe(time)
    })
  }
}

describe("a Gantt date's day, month and year", () => {
  rows([
    ["numbers", "YYYY-MM-DD", "2024-02-29", "2024-02-29T00:00:00.000Z"],
    ["one digit each", "D.M.YYYY", "7.3.2024", "2024-03-07T00:00:00.000Z"],
    ["two digits where one is enough", "D.M.YYYY", "17.11.2024", "2024-11-17T00:00:00.000Z"],
    ["a year of two digits to 68 as this century's", "DD/MM/YY", "31/12/68", "2068-12-31T00:00:00.000Z"],
    ["a year of two digits from 69 as the last century's", "DD/MM/YY", "01/02/69", "1969-02-01T00:00:00.000Z"],
    ["a month's name", "D MMMM YYYY", "9 September 2024", "2024-09-09T00:00:00.000Z"],
    ["the first month's name", "D MMMM YYYY", "9 January 2024", "2024-01-09T00:00:00.000Z"],
    ["a month's short name", "DD MMM YYYY", "09 Dec 2024", "2024-12-09T00:00:00.000Z"],
    ["a weekday's name with its date", "dddd D/M/YYYY", "Tuesday 5/3/2024", "2024-03-05T00:00:00.000Z"],
    ["a weekday's short name", "ddd D/M/YYYY", "Sun 10/3/2024", "2024-03-10T00:00:00.000Z"],
    ["a weekday's shortest name", "dd D/M/YYYY", "Sa 9/3/2024", "2024-03-09T00:00:00.000Z"],
    ["a weekday's number, Sunday 0", "d D/M/YYYY", "0 10/3/2024", "2024-03-10T00:00:00.000Z"],
    ["words in brackets as they are", "[Day] D [of] MMMM YYYY", "Day 7 of July 2024", "2024-07-07T00:00:00.000Z"],
    ["a mark that means something in a pattern", "YYYY.MM.DD", "2024.07.09", "2024-07-09T00:00:00.000Z"],
    ["a quarter as its first day", "YYYY-[Q]Q", "2024-Q3", "2024-07-01T00:00:00.000Z"]
  ])

  const ordinals: ReadonlyArray<readonly [right: string, day: string, wrong: string]> = [
    ["1st", "01", "1th"],
    ["2nd", "02", "2th"],
    ["3rd", "03", "3th"],
    ["4th", "04", "4rd"],
    ["11th", "11", "11st"],
    ["12th", "12", "12nd"],
    ["13th", "13", "13rd"],
    ["20th", "20", "20st"],
    ["21st", "21", "21th"],
    ["22nd", "22", "22th"],
    ["23rd", "23", "23th"],
    ["24th", "24", "24rd"],
    ["31st", "31", "31th"]
  ]
  for (const [right, day, wrong] of ordinals) {
    it(`reads the ordinal ${right} and not ${wrong}`, () => {
      expect([read("Do MMM YYYY", `${right} May 2024`), read("Do MMM YYYY", `${wrong} May 2024`)]).toEqual([
        `2024-05-${day}T00:00:00.000Z`,
        undefined
      ])
    })
  }
})

describe("a Gantt date's ISO week", () => {
  rows([
    // 1 January 2024 is a Monday, so week 9 starts 56 days after it.
    ["a week as its Monday", "GGGG-[W]WW", "2024-W09", "2024-02-26T00:00:00.000Z"],
    ["a week of one digit and a weekday", "GGGG-[W]W-d", "2024-W9-3", "2024-02-28T00:00:00.000Z"],
    ["a week's Sunday as its last day", "GGGG-[W]W-d", "2024-W9-0", "2024-03-03T00:00:00.000Z"],
    // 4 January 2026 is a Sunday: week 1 starts six days before it.
    ["a first week that starts in the year before", "GGGG-[W]WW", "2026-W01", "2025-12-29T00:00:00.000Z"],
    // 4 January 2021 is a Monday, so 2020's week 53 starts on 28 December and holds 1 January.
    ["a last week's day in the year after", "GGGG-[W]WW-d", "2020-W53-5", "2021-01-01T00:00:00.000Z"],
    ["a week's day with a time", "GGGG-[W]WW HH:mm:ss.SSS", "2024-W10 05:06:07.089", "2024-03-04T05:06:07.089Z"]
  ])
})

describe("a Gantt date's time of day", () => {
  const day = "2024-03-06"
  const times: ReadonlyArray<Row> = [
    ["hours, minutes, seconds and thousandths", "HH:mm:ss.SSS", "14:07:09.045", "14:07:09.045"],
    ["one digit each", "H:m:s", "4:7:9", "04:07:09.000"],
    ["hundredths of a second", "ss.SS", "09.04", "00:00:09.040"],
    ["tenths of a second", "s.S", "9.4", "00:00:09.400"],
    ["an hour before noon", "hh:mm A", "11:59 AM", "11:59:00.000"],
    ["an hour after noon", "hh:mm A", "02:07 PM", "14:07:00.000"],
    ["noon as 12 PM", "hh:mm A", "12:07 PM", "12:07:00.000"],
    ["midnight as 12 AM", "hh:mm A", "12:07 AM", "00:07:00.000"],
    ["a small pm and one digit", "h:mm a", "2:07 pm", "14:07:00.000"],
    ["a small am", "h:mm a", "2:07 am", "02:07:00.000"],
    ["hours from 1 to 24, 24 the day's first", "kk:mm", "24:05", "00:05:00.000"],
    ["hours from 1 to 24, 1 as it is", "k:mm", "1:05", "01:05:00.000"]
  ]
  rows(Array.map(times, ([name, format, text, time]): Row => [
    name,
    `YYYY-MM-DD ${format}`,
    `${day} ${text}`,
    `${day}T${time}Z`
  ]))

  rows([
    ["an offset ahead of UTC", "YYYY-MM-DDTHH:mmZ", "2024-03-06T14:00+05:30", "2024-03-06T08:30:00.000Z"],
    ["an offset behind UTC", "YYYY-MM-DDTHH:mmZ", "2024-03-06T22:00-03:15", "2024-03-07T01:15:00.000Z"],
    ["an offset with no colon", "YYYY-MM-DDTHH:mmZZ", "2024-03-06T14:00+0100", "2024-03-06T13:00:00.000Z"],
    ["a Z as UTC", "YYYY-MM-DDTHH:mmZ", "2024-03-06T14:00Z", "2024-03-06T14:00:00.000Z"],
    ["the furthest offset", "YYYY-MM-DDTHH:mmZ", "2024-03-06T00:00+23:59", "2024-03-05T00:01:00.000Z"],
    ["seconds since 1970", "X", "86461", "1970-01-02T00:01:01.000Z"],
    ["seconds with thousandths", "X", "1.5", "1970-01-01T00:00:01.500Z"],
    ["seconds before 1970", "X", "-60", "1969-12-31T23:59:00.000Z"],
    ["milliseconds since 1970", "x", "86400001", "1970-01-02T00:00:00.001Z"],
    ["dayjs's own format where the chart's is empty", "", "2024-03-06T14:00:01+01:00", "2024-03-06T13:00:01.000Z"]
  ])
})

describe("what a Gantt date's format leaves out, on a chart that starts on Tuesday 5 March 2024", () => {
  rows([
    ["a time on the chart's day", "HH:mm", "17:49", "2024-03-05T17:49:00.000Z"],
    ["a day of the chart's month", "DD", "17", "2024-03-17T00:00:00.000Z"],
    ["a day and month of the chart's year", "MM-DD", "07-09", "2024-07-09T00:00:00.000Z"],
    ["a month as its first day", "MMMM", "July", "2024-07-01T00:00:00.000Z"],
    ["a quarter of the chart's year", "[Q]Q", "Q2", "2024-04-01T00:00:00.000Z"],
    ["a year as its first day", "YYYY", "2025", "2025-01-01T00:00:00.000Z"],
    ["a year and month as the first day", "YYYY-MM", "2025-07", "2025-07-01T00:00:00.000Z"],
    ["a weekday of the chart's week", "dddd", "Friday", "2024-03-08T00:00:00.000Z"],
    ["a weekday before the chart's", "dddd", "Sunday", "2024-03-03T00:00:00.000Z"],
    ["an ISO week of the chart's year", "[W]W", "W9", "2024-02-26T00:00:00.000Z"],
    ["an ISO year as its first week", "GGGG", "2021", "2021-01-04T00:00:00.000Z"]
  ])
})

describe("a text that is no date in a Gantt chart's format", () => {
  const refused: ReadonlyArray<readonly [name: string, format: string, text: string]> = [
    ["a day its month has not", "YYYY-MM-DD", "2024-02-30"],
    ["29 February of a year without one", "YYYY-MM-DD", "2023-02-29"],
    ["a month past the twelfth", "YYYY-MM-DD", "2024-13-01"],
    ["month 0", "YYYY-MM-DD", "2024-00-10"],
    ["day 0", "YYYY-MM-DD", "2024-01-00"],
    ["one digit for two", "YYYY-MM-DD", "2024-3-05"],
    ["two digits for one, with a 0 before", "D.M.YYYY", "07.3.2024"],
    ["more after the date", "YYYY-MM-DD", "2024-03-05 x"],
    ["more before the date", "YYYY-MM-DD", "x 2024-03-05"],
    ["another mark for a dot", "YYYY.MM.DD", "2024-07-09"],
    ["another weekday than the date's", "dddd D/M/YYYY", "Monday 5/3/2024"],
    ["another short weekday than the date's", "ddd D/M/YYYY", "Sat 10/3/2024"],
    ["another shortest weekday than the date's", "dd D/M/YYYY", "Su 9/3/2024"],
    ["another weekday's number than the date's", "d D/M/YYYY", "1 10/3/2024"],
    ["hour 24", "HH:mm", "24:00"],
    ["hour 25 of 24", "kk:mm", "25:05"],
    ["hour 0 of 1 to 24", "kk:mm", "00:05"],
    ["minute 60", "HH:mm", "23:60"],
    ["hour 13 of 12", "hh:mm A", "13:07 PM"],
    ["an offset of 24 hours", "YYYY-MM-DDTHH:mmZ", "2024-03-06T14:00+24:00"],
    ["an offset of 60 minutes", "YYYY-MM-DDTHH:mmZ", "2024-03-06T14:00+05:60"],
    ["an ISO week the year has not", "GGGG-[W]WW", "2024-W53"],
    ["a time past what a date holds", "x", "8640000000000001"]
  ]
  for (const [name, format, text] of refused) {
    it(`refuses ${name}: ${text} as ${format}`, () => {
      expect(read(format, text)).toBe(undefined)
    })
  }

  it("reads the last time a date holds", () => {
    expect(read("x", "8640000000000000")).toBe("+275760-09-13T00:00:00.000Z")
  })

  it("reads six numbers with nothing between them, and no format of seven", () => {
    expect([read("MDHmsZ", "34567Z"), read("MDHkmsZ", "345567Z")]).toEqual(["2024-03-04T05:06:07.000Z", undefined])
  })

  it("reads seven numbers with marks between them", () => {
    expect(read("M/D/H/k/m/s/Z", "3/4/5/5/6/7/Z")).toBe("2024-03-04T05:06:07.000Z")
  })
})

describe("a Gantt start that the chart's format does not read", () => {
  const start = (text: string) =>
    iso(plan({ dateFormat: "DD.MM.YY", tasks: [{ name: "a", start: text }] }).tasks[0]?.start)
  const taken: ReadonlyArray<readonly [name: string, text: string, time: string]> = [
    ["an ISO date", "2024-03-05", "2024-03-05T00:00:00.000Z"],
    ["an ISO date of single digits", "2024-3-7", "2024-03-07T00:00:00.000Z"],
    ["the last day of a month of 31", "2024-01-31", "2024-01-31T00:00:00.000Z"],
    ["the last month", "2024-12-02", "2024-12-02T00:00:00.000Z"],
    ["a date with slashes", "2024/03/05", "2024-03-05T00:00:00.000Z"],
    ["a time after a T", "2024-03-05T14:07", "2024-03-05T14:07:00.000Z"],
    ["a time after a space, with seconds", "2024-03-05 23:59:59", "2024-03-05T23:59:59.000Z"],
    ["tenths of a second", "2024-03-05 14:07:09.5", "2024-03-05T14:07:09.500Z"],
    ["thousandths of a second", "2024-03-05 14:07:09.045", "2024-03-05T14:07:09.045Z"],
    ["an offset", "2024-03-05 14:07 -01:30", "2024-03-05T15:37:00.000Z"],
    ["hour 24 as the next day's first", "2024-03-05T24:00:00", "2024-03-06T00:00:00.000Z"]
  ]
  for (const [name, text, time] of taken) {
    it(`takes ${name}: ${text}`, () => {
      expect(start(text)).toBe(time)
    })
  }

  const refused = [
    "2024-03/05",
    "2024-02-30",
    "2024-13-01",
    "2024-00-01",
    "2024-01-00",
    "2024-03-05T24:01",
    "2024-03-05T24:00:01",
    "2024-03-05T24:00:00.001",
    "2024-03-05T25:00",
    "2024-03-05T14:60",
    "2024-03-05T14:00:60",
    "2024-03-05T14:00+24:00",
    "5 March 2024"
  ]
  for (const text of refused) {
    it(`takes no ${text}, and says so at the start`, () => {
      const { problems, tasks } = plan({
        dateFormat: "DD.MM.YY",
        tasks: [{ id: "a", name: "a", start: text, duration: "1d" }]
      })
      expect(tasks[0]).toMatchObject({ start: undefined, end: undefined })
      expect(Array.map(problems, (p) => [p.code, p.at, p.expected])).toEqual([
        ["gantt/date", "/tasks/a/start", "DD.MM.YY"],
        ["gantt/never-starts", "/tasks/a", undefined]
      ])
    })
  }

  it("takes no ISO end date the format does not read: the task ends where it starts, said at its end", () => {
    const { problems, tasks } = plan({
      dateFormat: "DD.MM.YY",
      tasks: [{ id: "a", name: "a", start: "05.03.24", end: "2024-03-09" }]
    })
    expect([iso(tasks[0]?.start), iso(tasks[0]?.end)]).toEqual(["2024-03-05T00:00:00.000Z", "2024-03-05T00:00:00.000Z"])
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["gantt/date", "/tasks/a/end"]])
  })

  it("trims a date and its format", () => {
    const { tasks } = plan({
      dateFormat: " DD.MM.YY ",
      tasks: [{ name: "a", start: String.repeat(" ", 3) + "05.03.24 ", end: " 07.03.24" }]
    })
    expect([iso(tasks[0]?.start), iso(tasks[0]?.end)]).toEqual(["2024-03-05T00:00:00.000Z", "2024-03-07T00:00:00.000Z"])
  })
})
