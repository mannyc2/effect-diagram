import { describe, expect, it } from "@effect/vitest"
import { DateTime, Result, Schema } from "effect"
import { Mark, Picture, Problem, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Gantt } from "effect-diagram/types"
import { corpus, encoded, mutations } from "../harness.ts"
import { typeOf } from "../reading.ts"

/** A gantt chart's model, read from its Mermaid text by the grammar the mermaid entry gives. */
const decode = (text: string) => Mermaid.Gantt.decode(text)

/** A gantt chart's Mermaid text, as the grammar writes it. */
const encode = (model: Gantt.Model): string => encoded(Mermaid.Gantt, model)

const read = (text: string): Gantt.Model => Result.getOrThrow(decode(text))

const day = (value: number | undefined): string | undefined => (value === undefined ? undefined : Gantt.format(DateTime.makeUnsafe(value), "YYYY-MM-DD"))

/** A date as JavaScript writes it, to the millisecond in UTC. */
const iso = (date: DateTime.Utc | undefined): string | undefined => (date === undefined ? undefined : DateTime.formatIso(date))

// ---------------------------------------------------------------------------------------------- corpus

describe("gantt corpus", () => {
  it("reads and draws the example with no tasks, and says only that", () => {
    const model = read(corpus("gantt")[6] ?? "")
    expect(Gantt.type.check(model).map((problem) => problem.code)).toEqual(["no-tasks"])
    expect(model.tickInterval).toBe("1week")
    expect(model.weekday).toBe("monday")
    expect(Picture.problems(Gantt.type.draw(model))).toEqual([])
  })

  it("reads and draws the example whose ends are comments, and says only that", () => {
    const model = read(corpus("gantt")[10] ?? "")
    expect(Gantt.type.check(model).map((problem) => problem.code)).toEqual(["end-unreadable", "end-unreadable"])
    expect(Picture.problems(Gantt.type.draw(model)).filter((problem) => problem.severity === "error")).toEqual([])
    expect(model.options).toMatchObject({ compact: true, useWidth: 400, rightPadding: 0, numberSectionStyles: 2 })
    expect(model.topAxis).toBe(true)
  })
})

// ---------------------------------------------------------------------------------------------- round trip

describe("a Gantt chart in a narrow room", () => {
  it("stacks each task's name over its bar and each section's name over its rows, inside the room", () => {
    const model = read(
      "gantt\n  dateFormat YYYY-MM-DD\n  section The site\n  Domain registered :milestone, 2023-08-31, 0d\n  First certificate :2023-09-02, 2023-12-01\n  section Overt acts\n  Hosting paid by wire :milestone, 2024-09-02, 0d\n  Told to pay a crypto exchange wallet :milestone, 2025-10-24, 0d\n  A bank account in Pakistan :milestone, 2026-06-04, 0d"
    )
    const wide = Gantt.type.draw(model, { room: 1000 })
    const phone = Gantt.type.draw(model, { room: 326 })
    expect(Gantt.type.draw(model, { room: 326 * 4 })).toEqual(wide)
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    const boxOf = (id: string) => {
      const mark = Picture.find(phone, id)
      return mark === undefined ? undefined : Mark.shapeBox(mark.shape)
    }
    for (const mark of phone.marks.filter((each) => each.role === "task")) {
      const name = boxOf(`${mark.id}:label`)
      const bar = Mark.shapeBox(mark.shape)
      expect(name).toBeDefined()
      if (name === undefined) continue
      expect(name.y + name.height).toBeLessThanOrEqual(bar.y + 0.5)
      expect(name.x).toBeGreaterThanOrEqual(0)
      expect(name.x + name.width).toBeLessThanOrEqual(phone.width)
    }
    const section = phone.marks.find((mark) => mark.role === "section-label")
    const first = phone.marks.find((mark) => mark.role === "task-label")
    expect(section === undefined || first === undefined ? false : Mark.shapeBox(section.shape).y < Mark.shapeBox(first.shape).y).toBe(true)
  })

  /** A title of twenty short words, far longer than a phone is wide, over a chart of one task. */
  const TITLE = Array.from({ length: 20 }, (_, index) => `word${index}`)
  const titled = read(`gantt\n  title ${TITLE.join(" ")}\n  dateFormat YYYY-MM-DD\n  Task :2024-01-01, 30d\n`)
  /** The title's lines, each as its words. */
  const titleLines = (room: number): ReadonlyArray<ReadonlyArray<string>> =>
    (Picture.find(Gantt.type.draw(titled, { room }), "title")?.words?.lines ?? []).map((line) => line.runs.map((run) => run.text).join("").trim().split(" "))

  it("sets a title longer than its room on lines that fit it, whatever the room", () => {
    const wider: Array<string> = []
    for (let room = 300; room <= 400; room++) {
      const picture = Gantt.type.draw(titled, { room })
      if (picture.width > room || Picture.problems(picture).some((found) => found.code === "off-picture")) wider.push(`in ${room}: ${picture.width} wide`)
    }
    expect(wider).toEqual([])
    expect(titleLines(360).flat()).toEqual(TITLE)
    expect(titleLines(360).length).toBeLessThan(titleLines(300).length)
  })

  it("keeps each word of a title whole in a room narrower than any chart", () => {
    expect(titleLines(5).flat()).toEqual(TITLE)
  })
})

describe("gantt round trip", () => {
  corpus("gantt").forEach((text, index) => {
    it(`decodes what it encodes, example ${index}`, () => {
      const first = decode(text)
      if (Result.isFailure(first)) return
      const again = Result.getOrThrow(decode(encode(first.success)))
      expect(again).toEqual(first.success)
    })
  })

  it("writes tags, ids, afters, untils, links, callbacks, settings and sections back", () => {
    const model = read(`gantt
  title T
  accTitle: a
  accDescr: d
  dateFormat DD/MM/YYYY
  axisFormat %d %b
  tickInterval 2day
  todayMarker stroke-width:5px,stroke:#0f0,opacity:0.5
  inclusiveEndDates
  topAxis
  weekday friday
  weekend friday
  includes 02/01/2020
  excludes weekends sunday 03/01/2020
  Loose :t0, 01/01/2020, 2d
  click t0 href "https://example.com/x"
  section One
  A :active, crit, a1, 06/01/2020, 07/01/2020
  B :done, b1, after a1, 3d
  C :milestone, after a1 b1, 0d
  D :vert, 10/01/2020, 1d
  E :until b1
  click E call go()
  section Two
  F :1.5w
`)
    expect(read(encode(model))).toEqual(model)
  })

  it("keeps an id the text can't hold by giving the task the start it would have had", () => {
    const model: Gantt.Model = {
      dateFormat: "YYYY-MM-DD",
      sections: [{ tasks: [{ name: "a", start: { type: "date", text: "2020-01-01" }, end: { type: "duration", value: 1, unit: "d" } }, { name: "b", id: "two", end: { type: "duration", value: 2, unit: "d" } }] }]
    }
    const again = read(encode(model))
    const plan = Gantt.schedule(again)
    expect(again.sections[0]?.tasks[1]?.id).toBe("two")
    expect(day(plan.tasks[1]?.start)).toBe("2020-01-02")
  })
})

// ---------------------------------------------------------------------------------------------- reading

describe("gantt reading", () => {
  it("numbers the tasks that have no id", () => {
    const model = read("gantt\n dateFormat YYYY-MM-DD\n A :2020-01-01, 1d\n B :x, 2020-01-01, 1d\n C :1d\n")
    expect(Gantt.idsOf(model)).toEqual(["task1", "x", "task2"])
  })

  it("puts the tasks written before any section in a section with no name", () => {
    const model = read("gantt\n dateFormat YYYY-MM-DD\n A :2020-01-01, 1d\n section S\n B :1d\n")
    expect(model.sections.map((section) => section.name)).toEqual([undefined, "S"])
    expect(model.sections[0]?.tasks).toHaveLength(1)
  })

  it("tells a date from a duration by the chart's date format, wherever the format is written", () => {
    const model = read("gantt\n A :2020-01-01, 2020-01-03\n B :2020-01-01, 3d\n C :2020-01-01, until a\n D :2020-01-01, soon\n dateFormat YYYY-MM-DD\n")
    expect(model.sections[0]?.tasks.map((task) => task.end.type)).toEqual(["date", "duration", "until", "other"])
  })

  it("takes each day number from 1 to 31 for an end that is a date, whenever the chart is read", () => {
    // A day of the month alone is a date in the months that have that day, and which month it is in is for the
    // schedule to say. So the reader must take 31 for a date and 32 for none. It reads no clock: it asks with the
    // start of 1970 as today, which is in a January.
    const model = read("gantt\n dateFormat D\n A :1, 31\n B :1, 32\n")
    expect(model.sections[0]?.tasks.map((task) => task.end.type)).toEqual(["date", "other"])
  })

  it("keeps the first task's tags in any order, and each task's own", () => {
    const model = read("gantt\n dateFormat YYYY-MM-DD\n A : vert, crit, done, 2020-01-01, 1d\n")
    expect(model.sections[0]?.tasks[0]).toMatchObject({ vert: true, crit: true, done: true })
  })

  it("merges includes and excludes and lower-cases them", () => {
    const model = read("gantt\n excludes Weekends, Sunday\n excludes sunday monday\n includes 2020-01-01\n A :2020-01-01, 1d\n")
    expect(model.excludes).toEqual(["weekends", "sunday", "monday"])
    expect(model.includes).toEqual(["2020-01-01"])
  })

  it("reads settings from front matter, an init directive and the text, the text last", () => {
    const model = read('---\nconfig:\n  gantt:\n    axisFormat: "%b"\n    topAxis: true\n    barHeight: 30\n---\n%%{init: {"gantt": {"tickInterval": "1week", "useWidth": 500}}}%%\ngantt\n  axisFormat %d\n  A :2020-01-01, 1d\n')
    expect(model).toMatchObject({ axisFormat: "%d", tickInterval: "1week", topAxis: true, options: { barHeight: 30, useWidth: 500 } })
  })

  it("points at the line of a task that can't be read", () => {
    const missing = decode("gantt\n  dateFormat YYYY-MM-DD\n  Task one :\n")
    expect(Result.isFailure(missing)).toBe(true)
    const many = decode("gantt\n  A :a, b, c, d\n")
    expect(Result.isFailure(many) ? many.failure.problems[0]?.what : "").toContain("too many fields")
    expect(Result.isFailure(many) ? many.failure.problems[0]?.at?.line : 0).toBeGreaterThan(0)
    expect(Result.isFailure(decode("flowchart TD\n A-->B"))).toBe(true)
  })

  it("marks a task with a link or a callback as one to press", () => {
    const model = read('gantt\n dateFormat YYYY-MM-DD\n A :a, 2020-01-01, 1d\n B :b, 2020-01-01, 1d\n click a href "https://example.com"\n click b call go()\n click zzz href "https://x.y"\n')
    expect(model.sections[0]?.tasks.map((task) => [task.link, task.clickable])).toEqual([["https://example.com", true], [undefined, true]])
  })

  it("makes a link a script address can't be about:blank", () => {
    const model = read('gantt\n dateFormat YYYY-MM-DD\n A :a, 2020-01-01, 1d\n click a href "javascript:alert(1)"\n')
    expect(model.sections[0]?.tasks[0]?.link).toBe("about:blank")
  })
})

// ---------------------------------------------------------------------------------------------- scheduling

describe("gantt schedule", () => {
  const plan = (text: string, today?: string): ReadonlyArray<readonly [string | undefined, string | undefined]> => {
    const model = read(text)
    const scheduled = Gantt.schedule(today === undefined ? model : { ...model, today })
    return scheduled.tasks.map((task) => [day(task.start), day(task.end)] as const)
  }

  it("starts a task on its date and ends it after its duration", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2020-01-01, 3d\n")).toEqual([["2020-01-01", "2020-01-04"]])
  })

  it("starts a task with no start when the one before it ends, and `after` when the latest named one ends", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :a, 2020-01-01, 2d\n B :b, 2020-01-01, 5d\n C :2d\n D :after a b, 1d\n")).toEqual([
      ["2020-01-01", "2020-01-03"],
      ["2020-01-01", "2020-01-06"],
      ["2020-01-06", "2020-01-08"],
      ["2020-01-06", "2020-01-07"]
    ])
  })

  it("lets a task follow a task written after it", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :after b, 1d\n B :b, 2020-01-01, 2d\n")).toEqual([
      ["2020-01-03", "2020-01-04"],
      ["2020-01-01", "2020-01-03"]
    ])
  })

  it("plans a chart after one in another date format as it plans it alone", () => {
    // A date the format doesn't read falls back to one written year first, so the chart whose day comes first is
    // the one a format kept from the chart before would misread.
    for (let round = 0; round < 2; round++) {
      expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2020-01-05, 2d\n")).toEqual([["2020-01-05", "2020-01-07"]])
      expect(plan("gantt\n dateFormat DD/MM/YYYY\n A :05/01/2020, 2d\n")).toEqual([["2020-01-05", "2020-01-07"]])
    }
  })

  it("ends a task `until` the first named task starts", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2020-01-01, until b\n B :b, 2020-01-10, 1d\n")[0]).toEqual(["2020-01-01", "2020-01-10"])
  })

  it("counts an end date as the day after it with inclusiveEndDates", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n inclusiveEndDates\n A :2020-01-01, 2020-01-03\n")).toEqual([["2020-01-01", "2020-01-04"]])
  })

  it("pushes the end out past excluded days, and keeps where the bar was to end", () => {
    const model = read("gantt\n dateFormat YYYY-MM-DD\n excludes weekends\n A :a, 2020-01-03, 3d\n")
    const scheduled = Gantt.schedule(model).tasks[0]
    expect(day(scheduled?.start)).toBe("2020-01-03")
    expect(day(scheduled?.end)).toBe("2020-01-08")
    expect(day(scheduled?.shownEnd)).toBe("2020-01-08")
  })

  it("does not push an end that was given as a date", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n excludes weekends\n A :2020-01-03, 2020-01-06\n")).toEqual([["2020-01-03", "2020-01-06"]])
  })

  it("excludes a weekend that starts on Friday, a weekday name and a date", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n excludes weekends\n weekend friday\n A :2020-01-02, 2d\n")[0]?.[1]).toBe("2020-01-06")
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n excludes monday\n A :2020-01-05, 2d\n")[0]?.[1]).toBe("2020-01-08")
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n excludes 2020-01-02\n A :2020-01-01, 2d\n")[0]?.[1]).toBe("2020-01-04")
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n excludes weekends\n includes 2020-01-04\n A :2020-01-03, 3d\n")[0]?.[1]).toBe("2020-01-07")
  })

  it("reads dates in the chart's own format, with times and month names", () => {
    expect(plan("gantt\n dateFormat DD/MM/YYYY HH:mm\n A :01/02/2020 10:30, 90m\n")).toEqual([["2020-02-01", "2020-02-01"]])
    const model = read("gantt\n dateFormat MMM D, YYYY\n A :Feb 1, 2020, 1w\n".replace("Feb 1, 2020, 1w", "Feb 1 2020 , 1w").replace("MMM D, YYYY", "MMM D YYYY"))
    expect(day(Gantt.schedule(model).tasks[0]?.start)).toBe("2020-02-01")
    expect(Gantt.schedule(read("gantt\n dateFormat x\n A :1577836800000, 1d\n")).tasks[0]?.start).toBe(1577836800000)
  })

  it("gives tasks with nothing to follow the chart's today, or its first date when it has none", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2d\n", "2021-03-04")).toEqual([["2021-03-04", "2021-03-06"]])
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2d\n B :2020-05-05, 1d\n")).toEqual([["2020-05-05", "2020-05-07"], ["2020-05-05", "2020-05-06"]])
  })

  it("takes a today that is no day of the calendar for none, and says so", () => {
    // February has no 30th. So the chart has no today, and its task with nothing to follow starts on the first
    // start written, as it does in the test before this one. The chart asks for a line at today, so check warns.
    const text = "gantt\n dateFormat YYYY-MM-DD\n todayMarker stroke:red\n A :2d\n B :2020-05-05, 1d\n"
    expect(plan(text, "2021-02-30")).toEqual([["2020-05-05", "2020-05-07"], ["2020-05-05", "2020-05-06"]])
    expect(Gantt.type.check({ ...read(text), today: "2021-02-30" }).map((problem) => problem.code)).toEqual(["today-invalid"])
    expect(Gantt.type.check({ ...read(text), today: "2021-02-28" })).toEqual([])
  })

  it("takes the earliest start written for today when the chart has none, wherever it is written and whichever reader reads it", () => {
    // C starts first, on 4 May, so A, with nothing to follow, starts then.
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :2d\n B :2020-05-10, 1d\n C :2020-05-04, 1d\n")[0]).toEqual(["2020-05-04", "2020-05-06"])
    // B's start is not in the chart's format. JavaScript's own reader takes it, so the schedule does, and it is the
    // chart's first start all the same.
    expect(plan("gantt\n dateFormat DD/MM/YYYY\n A :2d\n B :2020-05-04, 1d\n")).toEqual([["2020-05-04", "2020-05-06"], ["2020-05-04", "2020-05-05"]])
  })

  it("asks the chart's format for a date first, and JavaScript's reader only for what the format doesn't read", () => {
    // Both read 2020-03-04: the format as 3 April, and JavaScript's reader as 4 March. Pele asks the format first,
    // and starts the task on 3 April.
    expect(plan("gantt\n dateFormat YYYY-DD-MM\n A :2020-03-04, 1d\n")).toEqual([["2020-04-03", "2020-04-04"]])
  })

  it("ends a task `until` tasks that are none today, as Pele does", () => {
    // Pele ends such a task as its today begins. Given 9 January for today, it ends this one then.
    const text = "gantt\n dateFormat YYYY-MM-DD\n A :2020-01-01, until zz\n"
    expect(plan(text, "2020-01-09")).toEqual([["2020-01-01", "2020-01-09"]])
    expect(Gantt.schedule(read(text)).issues.map((issue) => issue.code)).toEqual(["id-unknown"])
  })

  it("ends a task where it starts when its duration runs past the end of JavaScript's time, as Pele does", () => {
    // JavaScript's time ends as Saturday 13 September of the year 275760 begins: 8,640,000,000,000,000 milliseconds
    // after 1970 began, which `dateFormat x` reads. A task that starts a day before then can last one day and
    // cannot last two. Pele ends the task of two days at its own start.
    const dayBefore = 8640000000000000 - 86400000
    expect(plan(`gantt\n dateFormat x\n A :${dayBefore}, 1d\n B :${dayBefore}, 2d\n`)).toEqual([["275760-09-12", "275760-09-13"], ["275760-09-12", "275760-09-12"]])
  })

  it("gives a task no end when its inclusive end date is the last day of JavaScript's time, as Pele gives none", () => {
    // An inclusive end date ends its task as the day after it begins, and the last moment of JavaScript's time has
    // no day after it. Pele's end for the task is no date. Where end dates are not inclusive, the task ends at that
    // last moment.
    const last = 8640000000000000
    expect(plan(`gantt\n dateFormat x\n inclusiveEndDates\n A :${last - 86400000}, ${last}\n`)).toEqual([["275760-09-12", undefined]])
    expect(plan(`gantt\n dateFormat x\n A :${last - 86400000}, ${last}\n`)).toEqual([["275760-09-12", "275760-09-13"]])
  })

  it("leaves a task whose start is no date with no dates, and says so", () => {
    const model = read("gantt\n dateFormat YYYY-MM-DD\n A :soon, 1d\n B :2020-01-01, 1d\n")
    const scheduled = Gantt.schedule(model)
    expect(scheduled.tasks.map((task) => task.start)).toEqual([undefined, 1577836800000])
    expect(Gantt.type.check(model).map((problem) => problem.code)).toContain("date-invalid")
  })

  it("starts two tasks that wait on each other from the chart's first day, as Mermaid does", () => {
    expect(plan("gantt\n dateFormat YYYY-MM-DD\n A :after b, 1d\n B :b, after a, 1d\n", "2020-01-01").map(([start]) => start)).toEqual(["2020-01-02", "2020-01-01"])
  })

  const neverStarts = (scheduled: Gantt.Schedule): ReadonlyArray<readonly [number, string]> =>
    scheduled.issues.filter((issue) => issue.code === "never-starts").map((issue) => [issue.task, issue.message] as const)

  it("says of each task it gives no dates that it never starts, and why", () => {
    // A's start is no date. B waits on A, which never ends. C starts when B ends, and B never does. D has its own date.
    const scheduled = Gantt.schedule(read("gantt\n dateFormat YYYY-MM-DD\n A :a, soon, 1d\n B :b, after a, 1d\n C :1d\n D :2020-01-01, 1d\n"))
    expect(scheduled.tasks.map((task) => day(task.start))).toEqual([undefined, undefined, undefined, "2020-01-01"])
    expect(neverStarts(scheduled)).toEqual([
      [0, "The task has no start"],
      [1, "The task waits on a task that never ends"],
      [2, "The task has no start"]
    ])
  })

  it("says so too of a task that starts and is given no end", () => {
    // B runs until A starts, and A never does.
    const scheduled = Gantt.schedule(read("gantt\n dateFormat YYYY-MM-DD\n A :a, soon, 1d\n B :2020-01-01, until a\n"))
    expect(scheduled.tasks.map((task) => [day(task.start), day(task.end)])).toEqual([[undefined, undefined], ["2020-01-01", undefined]])
    expect(neverStarts(scheduled).map(([task]) => task)).toEqual([0, 1])
  })

  it("says a task never starts exactly where it gives the task no start or no end, over the corpus and its slips", () => {
    let undated = 0
    corpus("gantt").forEach((text, index) => {
      for (const variant of [text, ...mutations(text, 31 + index * 104729, 60)]) {
        const decoded = decode(variant)
        if (Result.isFailure(decoded)) continue
        const scheduled = Gantt.schedule(decoded.success)
        const without = scheduled.tasks.flatMap((task, at) => (task.start === undefined || task.end === undefined ? [at] : []))
        expect(neverStarts(scheduled).map(([task]) => task)).toEqual(without)
        undated += without.length
      }
    })
    expect(undated).toBeGreaterThan(20)
  })

  it("says of a chart that takes too much work only that, once for each task", () => {
    // With a day left out, the schedule walks a task's days to see which are worked, and two million days are more
    // than it will walk. B is never reached, and is not told to find itself a start: the chart is too long, and that
    // is the one thing to mend.
    const scheduled = Gantt.schedule(read("gantt\n dateFormat YYYY-MM-DD\n excludes 2020-01-05\n A :2020-01-01, 2000000d\n B :1d\n"))
    expect(scheduled.issues.map((issue) => [issue.task, issue.code])).toEqual([[0, "too-much-work"], [1, "too-much-work"]])
    expect(scheduled.tasks[1]?.start).toBeUndefined()
  })

  /** When a task ends that starts at this time and lasts this long, with `more` as lines of the chart before it. */
  const ends = (start: string, length: string, more = ""): string | undefined => {
    const end = Gantt.schedule(read(`gantt\n dateFormat YYYY-MM-DD HH:mm:ss\n${more} A :${start}, ${length}\n`)).tasks[0]?.end
    return end === undefined ? undefined : new Date(end).toISOString()
  }

  it("ends five days of work that start on a Friday as the next Friday begins, when the weekends are left out", () => {
    // 3 January 2020 was a Friday. Five days of work are that Friday and Monday to Thursday the 9th, so the task ends
    // as Friday the 10th begins. With no day left out it ends as Wednesday the 8th begins.
    expect(ends("2020-01-03 00:00:00", "5d", " excludes weekends\n")).toBe("2020-01-10T00:00:00.000Z")
    expect(ends("2020-01-03 00:00:00", "5d")).toBe("2020-01-08T00:00:00.000Z")
  })

  it("adds a month or a year by the calendar, and stops at the month's last day where the day is not in it", () => {
    // February has 28 days in 2021 and 29 in 2020, and April has 30.
    expect(ends("2021-01-31 00:00:00", "1M")).toBe("2021-02-28T00:00:00.000Z")
    expect(ends("2020-01-31 00:00:00", "1M")).toBe("2020-02-29T00:00:00.000Z")
    expect(ends("2020-01-31 00:00:00", "2M")).toBe("2020-03-31T00:00:00.000Z")
    expect(ends("2020-01-31 00:00:00", "3M")).toBe("2020-04-30T00:00:00.000Z")
    expect(ends("2020-11-30 00:00:00", "3M")).toBe("2021-02-28T00:00:00.000Z")
    expect(ends("2020-12-15 13:45:10", "1M")).toBe("2021-01-15T13:45:10.000Z")
    expect(ends("2020-02-29 00:00:00", "1y")).toBe("2021-02-28T00:00:00.000Z")
    expect(ends("2020-02-29 00:00:00", "4y")).toBe("2024-02-29T00:00:00.000Z")
    // Of a month and a half or a year and a half, dayjs adds the whole one.
    expect(ends("2020-01-15 00:00:00", "1.5M")).toBe("2020-02-15T00:00:00.000Z")
    expect(ends("2020-06-15 00:00:00", "1.5y")).toBe("2021-06-15T00:00:00.000Z")
  })

  it("adds days and weeks as whole days, rounded as dayjs rounds them, and shorter units to the millisecond", () => {
    // A day and a half rounds to two days, half a week is three and a half days and rounds to four, and a quarter
    // of a day rounds to none.
    expect(ends("2020-01-01 00:00:00", "1.5d")).toBe("2020-01-03T00:00:00.000Z")
    expect(ends("2020-01-01 00:00:00", "1.4d")).toBe("2020-01-02T00:00:00.000Z")
    expect(ends("2020-01-01 00:00:00", "0.25d")).toBe("2020-01-01T00:00:00.000Z")
    expect(ends("2020-01-01 00:00:00", "0.5w")).toBe("2020-01-05T00:00:00.000Z")
    expect(ends("2020-01-01 00:00:00", "1.5w")).toBe("2020-01-12T00:00:00.000Z")
    expect(ends("2020-01-28 06:30:00", "1w")).toBe("2020-02-04T06:30:00.000Z")
    expect(ends("2020-01-01 00:00:00", "36h")).toBe("2020-01-02T12:00:00.000Z")
    expect(ends("2020-01-01 00:00:00", "1.5h")).toBe("2020-01-01T01:30:00.000Z")
    expect(ends("2020-01-01 00:00:00", "90m")).toBe("2020-01-01T01:30:00.000Z")
    expect(ends("2020-01-01 00:00:00", "30s")).toBe("2020-01-01T00:00:30.000Z")
    expect(ends("2020-01-01 00:00:00", "1500ms")).toBe("2020-01-01T00:00:01.500Z")
  })

  it("counts a week as seven days of 24 hours, and a day as 24, whatever the clocks of the machine's zone do in it", () => {
    // In 2021 the clocks went forward on 14 March in New York and on 28 March in London, and by half an hour on
    // 3 October on Lord Howe Island. A chart's dates are in UTC, where no day is short or long.
    try {
      for (const zone of ["America/New_York", "Europe/London", "Australia/Lord_Howe", "UTC"]) {
        process.env["TZ"] = zone
        expect([zone, ends("2021-03-10 12:00:00", "1w")]).toEqual([zone, "2021-03-17T12:00:00.000Z"])
        expect([zone, ends("2021-03-13 12:00:00", "1d")]).toEqual([zone, "2021-03-14T12:00:00.000Z"])
        expect([zone, ends("2021-03-24 12:00:00", "1w")]).toEqual([zone, "2021-03-31T12:00:00.000Z"])
        expect([zone, ends("2021-09-29 12:00:00", "1w")]).toEqual([zone, "2021-10-06T12:00:00.000Z"])
        expect([zone, ends("2021-03-01 00:00:00", "1M")]).toEqual([zone, "2021-04-01T00:00:00.000Z"])
        // Two days of work from Saturday the 13th with Sunday the 14th left out end as Tuesday the 16th begins.
        expect([zone, ends("2021-03-13 00:00:00", "2d", " excludes 2021-03-14\n")]).toEqual([zone, "2021-03-16T00:00:00.000Z"])
        // A month's last day and a year's last half hour are the next day already east of UTC, and midnight in UTC
        // is still the day before west of it. February has 28 days in 2021.
        expect([zone, ends("2021-01-31 00:00:00", "1M")]).toEqual([zone, "2021-02-28T00:00:00.000Z"])
        expect([zone, ends("2020-02-29 00:00:00", "1y")]).toEqual([zone, "2021-02-28T00:00:00.000Z"])
        expect([zone, ends("2020-12-31 23:30:00", "1M")]).toEqual([zone, "2021-01-31T23:30:00.000Z"])
        expect([zone, ends("2020-12-31 23:30:00", "2M")]).toEqual([zone, "2021-02-28T23:30:00.000Z"])
        expect([zone, ends("2020-12-31 23:30:00", "1y")]).toEqual([zone, "2021-12-31T23:30:00.000Z"])
        // Two in the morning on 1 January in UTC is still the old year in New York.
        expect([zone, ends("2021-01-15 02:00:00", "1y")]).toEqual([zone, "2022-01-15T02:00:00.000Z"])
      }
    } finally {
      process.env["TZ"] = "UTC"
    }
  })

  it("is the same in every time zone, and never reads the clock", () => {
    const text = "gantt\n dateFormat YYYY-MM-DD HH:mm\n excludes weekends\n A :a, 2020-03-07 10:00, 3d\n B :after a, 36h\n C :2d\n axisFormat %b %d %H:%M\n"
    const zones = ["UTC", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata"]
    const was = process.env["TZ"]
    try {
      const pictures = zones.map((zone) => {
        process.env["TZ"] = zone
        return JSON.stringify([Gantt.type.draw(read(text)), Gantt.schedule(read(text)), Gantt.type.describe(read(text))])
      })
      expect(new Set(pictures).size).toBe(1)
    } finally {
      process.env["TZ"] = was ?? "UTC"
    }
  })
})

// ---------------------------------------------------------------------------------------------- dates and axis

describe("gantt dates and axis", () => {
  const at = (text: string, template: string): string | undefined => iso(Gantt.parseStrict(text, template, DateTime.makeUnsafe(Date.UTC(2020, 5, 15))))

  it("reads a date only when writing it back gives the text", () => {
    expect(at("2020-02-30", "YYYY-MM-DD")).toBeUndefined()
    expect(at("2020-02-29", "YYYY-MM-DD")).toBe("2020-02-29T00:00:00.000Z")
    expect(at("2020-02-9", "YYYY-MM-DD")).toBeUndefined()
    expect(at("5 PM", "h A")).toBe("2020-06-15T17:00:00.000Z")
    expect(at("2020-01-01T10:00:00+00:00", "YYYY-MM-DDTHH:mm:ssZ")).toBe("2020-01-01T10:00:00.000Z")
  })

  // Each date is what dayjs 1.11 reads, with today as 15 June 2020.
  const reads = (cases: ReadonlyArray<readonly [text: string, template: string, date: string | undefined]>): void => {
    for (const [text, template, date] of cases) {
      expect([text, template, at(text, template)]).toEqual([text, template, date])
    }
  }

  it("fills what a format leaves out: today's where nothing wider is given, and the first where it is", () => {
    reads([
      ["05", "HH", "2020-06-15T05:00:00.000Z"],
      ["7", "D", "2020-06-07T00:00:00.000Z"],
      // A month alone is its first day in today's year, and a year alone its first of January.
      ["3", "M", "2020-03-01T00:00:00.000Z"],
      ["2021", "YYYY", "2021-01-01T00:00:00.000Z"]
    ])
  })

  it("reads an ordinal by its digits, and no word that has none", () => {
    reads([
      ["3rd", "Do", "2020-06-03T00:00:00.000Z"],
      ["th", "Do", undefined]
    ])
  })

  it("reads a year, a month, a day or a week written as 0 as one left out, as dayjs does", () => {
    // A date is taken only when writing it back gives the text, and no date writes a 0 back for its day or its month,
    // so a 0 gets through only in a field that is read and never written. dayjs writes a bracketed text as it stands,
    // and its reader's bracket ends at the first [ inside it, so the reader finds the token D in [D[7] where the
    // writer finds only text: "D[7" reads a day of 7 and is written back as "D[7".
    reads([
      ["D[7", "[D[7]", "2020-06-07T00:00:00.000Z"],
      // A day of 0 is no day, and with no year and no month the day is today's.
      ["D[0", "[D[0]", "2020-06-15T00:00:00.000Z"],
      // A month of 0 is no month: alone it leaves today, and beside a year it leaves January.
      ["M[3", "[M[3]", "2020-03-01T00:00:00.000Z"],
      ["M[0", "[M[0]", "2020-06-15T00:00:00.000Z"],
      ["YYYY[2021M[3", "[YYYY[2021][M[3]", "2021-03-01T00:00:00.000Z"],
      ["YYYY[2021M[0", "[YYYY[2021][M[0]", "2021-01-01T00:00:00.000Z"],
      // A year of 0 is no year: alone it leaves today, and beside a month it leaves the month's first day this year.
      ["YYYY[2021", "[YYYY[2021]", "2021-01-01T00:00:00.000Z"],
      ["YYYY[0000", "[YYYY[0000]", "2020-06-15T00:00:00.000Z"],
      ["YYYY[0000M[3", "[YYYY[0000][M[3]", "2020-03-01T00:00:00.000Z"],
      // Putting a date in a week needs a dayjs plugin Mermaid doesn't load, so a date with a week is none. A week of
      // 0 is no week.
      ["w[5", "[w[5]", undefined],
      ["w[0", "[w[0]", "2020-06-15T00:00:00.000Z"],
      // An ordinal's digits are kept as text, and "0" as text is a day given: day 0 of June, the last day of May. The
      // A reads the first word, "AMDo[", and leaves the ordinal the digits and letters after it.
      ["AMDo[3rd", "A[Do[3rd]", "2020-06-03T00:00:00.000Z"],
      ["AMDo[0nd", "A[Do[0nd]", "2020-05-31T00:00:00.000Z"]
    ])
  })

  it("reads no date from a number that is none, though the words for one are written back the same", () => {
    // A time that is no number is no date, and what dayjs writes for no date is "Invalid Date".
    reads([["Invalid Date", "x", undefined]])
    expect(at("1577836800000", "x")).toBe("2020-01-01T00:00:00.000Z")
  })

  it("writes the ISO week and its year: week 1 holds the year's first Thursday, and a week runs from Monday through Sunday", () => {
    const week = (iso: string): string | undefined => Gantt.format(DateTime.makeUnsafe(iso), "GGGG-[W]WW W")
    // 1 January 2020 was a Wednesday, so its week, which began on Monday 30 December 2019, is week 1 of 2020.
    expect(week("2019-12-29T12:00:00Z")).toBe("2019-W52 52")
    expect(week("2019-12-30T00:00:00Z")).toBe("2020-W01 1")
    // Monday 15 June 2020 is 168 days after that Monday, so it begins week 25, which runs to the end of Sunday the 21st.
    expect(week("2020-06-15T00:00:00Z")).toBe("2020-W25 25")
    expect(week("2020-06-21T23:59:59Z")).toBe("2020-W25 25")
    expect(week("2020-06-22T00:00:00Z")).toBe("2020-W26 26")
    // A leap year that begins on a Wednesday has 53 weeks, and the last of 2020's ends on Sunday 3 January 2021.
    expect(week("2021-01-03T00:00:00Z")).toBe("2020-W53 53")
    expect(week("2021-01-04T00:00:00Z")).toBe("2021-W01 1")
    // 2015 began on a Thursday, so 1 January was in its week 1, and it ended on one, in week 53.
    expect(week("2015-01-01T00:00:00Z")).toBe("2015-W01 1")
    expect(week("2015-12-31T00:00:00Z")).toBe("2015-W53 53")
  })

  /** A time written in a format, as dayjs writes it. */
  const written = (time: string, template: string): string | undefined => Gantt.format(DateTime.makeUnsafe(time), template)

  it("writes each of dayjs's tokens", () => {
    // Thursday 5 March 2009 at 07:08:09.012: each field has one digit, so a token that fills its number out shows it.
    const morning = "2009-03-05T07:08:09.012Z"
    expect(written(morning, "YY|YYYY|M|MM|MMM|MMMM|D|DD")).toBe("09|2009|3|03|Mar|March|5|05")
    expect(written(morning, "d|dd|ddd|dddd")).toBe("4|Th|Thu|Thursday")
    expect(written(morning, "H|HH|h|hh|a|A|m|mm|s|ss|SSS")).toBe("7|07|7|07|am|AM|8|08|9|09|012")
    expect(written(morning, "Z|ZZ")).toBe("+00:00|+0000")
    // 1,236,236,889 seconds after 1970 began, and the 5th day of a month in the year's first quarter.
    expect(written(morning, "Q|Do|k|kk|X|x")).toBe("1|5th|7|07|1236236889|1236236889012")
    // Midnight is hour 0, 12 on a twelve-hour clock and 24 on k's. Noon is 12 on all three, and the afternoon begins at it.
    expect(written("2020-12-25T00:00:00Z", "H|HH|h|hh|k|kk|a|A")).toBe("0|00|12|12|24|24|am|AM")
    expect(written("2020-12-25T12:30:00Z", "H|HH|h|hh|k|kk|a|A")).toBe("12|12|12|12|12|12|pm|PM")
    // 22 November 2020 was a Sunday, which is day 0, in the year's last quarter.
    expect(written("2020-11-22T13:05:00Z", "d|dd|ddd|dddd|h|a|Q")).toBe("0|Su|Sun|Sunday|1|pm|4")
    expect(["2020-01-01", "2020-03-02", "2020-04-03", "2020-12-04"].map((day) => written(`${day}T00:00:00Z`, "Q|Do"))).toEqual(["1|1st", "1|2nd", "2|3rd", "4|4th"])
    expect([11, 12, 13, 21, 22, 23, 31].map((day) => written(`2020-05-${day}T00:00:00Z`, "Do"))).toEqual(["11th", "12th", "13th", "21st", "22nd", "23rd", "31st"])
  })

  it("writes a year before 1000 in four places, a time before 1970 in whole seconds counted down, and a format that is empty as dayjs's own", () => {
    expect(written("0999-03-05T00:00:00Z", "YYYY|YY")).toBe("0999|99")
    expect(written("0999-03-05T00:00:00Z", "YYYY-MM-DD")).toBe("0999-03-05")
    expect(written("2020-06-15T23:59:59.999Z", "YYYY-MM-DD")).toBe("2020-06-15")
    // Half a second before 1970 is in the second numbered -1, and 999 milliseconds into a second are still in it.
    expect(written("1969-12-31T23:59:59.500Z", "X|x")).toBe("-1|-500")
    expect(written("2020-01-05T15:04:09.999Z", "X")).toBe("1578236649")
    expect(written("2020-01-05T15:04:09Z", "")).toBe("2020-01-05T15:04:09+00:00")
    expect(written("2020-01-05T15:04:09Z", "[Week] W [of] GGGG")).toBe("Week 1 of 2020")
    // dayjs has no token for a tenth or a hundredth of a second when it writes, and leaves the letters.
    expect(written("2020-01-05T15:04:09.120Z", "S|SS")).toBe("S|SS")
  })

  it("writes nothing for the tokens that need a dayjs plugin Mermaid doesn't load", () => {
    for (const token of ["w", "ww", "wo", "gggg", "z", "zzz"]) expect([token, written("2020-01-05T15:04:09Z", `YYYY ${token}`)]).toEqual([token, undefined])
  })

  it("writes and reads a time's fields in UTC, whatever the machine's zone", () => {
    // Half past eleven at night on Thursday 31 December 2020 in UTC is five in the morning of Friday 1 January 2021
    // in Kolkata, where the year, the month, the day, the weekday, the hour and the minute all differ, and half past
    // six that evening in New York. The day is in the last week of 2020, which has 53.
    const late = "2020-12-31T23:30:15.250Z"
    const was = process.env["TZ"]
    try {
      for (const zone of ["Asia/Kolkata", "America/New_York", "UTC"]) {
        process.env["TZ"] = zone
        expect([zone, written(late, "YYYY|YY|M|MM|MMM|MMMM|D|DD|Do|d|dd|ddd|dddd")]).toEqual([zone, "2020|20|12|12|Dec|December|31|31|31st|4|Th|Thu|Thursday"])
        expect([zone, written(late, "H|HH|h|hh|a|A|m|mm|s|ss|SSS|Q|k|kk|W|WW|GGGG")]).toEqual([zone, "23|23|11|11|pm|PM|30|30|15|15|250|4|23|23|53|53|2020"])
        expect([zone, written(late, "YYYY-MM-DD")]).toEqual([zone, "2020-12-31"])
        // What a format leaves out is today's in UTC: seven o'clock is on the 31st, and the 5th is in December 2020.
        expect([zone, iso(Gantt.parseStrict("7", "H", DateTime.makeUnsafe(late)))]).toEqual([zone, "2020-12-31T07:00:00.000Z"])
        expect([zone, iso(Gantt.parseStrict("5", "D", DateTime.makeUnsafe(late)))]).toEqual([zone, "2020-12-05T00:00:00.000Z"])
      }
    } finally {
      process.env["TZ"] = was ?? "UTC"
    }
  })

  it("has no date past either end of JavaScript's time, where dayjs has none", () => {
    // JavaScript's time runs 100,000,000 days each way from the start of 1970: from Tuesday 20 April of the year
    // -271821 to Saturday 13 September of the year 275760. Each answer is dayjs 1.11.23's own, and undefined is where
    // dayjs has no date.
    const first = DateTime.makeUnsafe(-8640000000000000)
    const last = DateTime.makeUnsafe(8640000000000000)
    expect([Gantt.format(first, "dddd D MMMM YYYY"), Gantt.format(last, "dddd D MMMM YYYY")]).toEqual(["Tuesday 20 April -271821", "Saturday 13 September 275760"])
    const units: ReadonlyArray<Gantt.Unit> = ["ms", "s", "m", "h", "d", "w", "M", "y"]
    expect(units.map((unit) => [unit, iso(Gantt.add(last, 1, unit))])).toEqual(units.map((unit) => [unit, undefined]))
    expect(units.map((unit) => [unit, iso(Gantt.add(first, -1, unit))])).toEqual(units.map((unit) => [unit, undefined]))
    expect(units.map((unit) => iso(Gantt.add(last, -1, unit)))).toEqual([
      "+275760-09-12T23:59:59.999Z",
      "+275760-09-12T23:59:59.000Z",
      "+275760-09-12T23:59:00.000Z",
      "+275760-09-12T23:00:00.000Z",
      "+275760-09-12T00:00:00.000Z",
      "+275760-09-06T00:00:00.000Z",
      "+275760-08-13T00:00:00.000Z",
      "+275759-09-13T00:00:00.000Z"
    ])
    // A month or a year is added as Effect's DateTime adds it, keeping the day, so a month on from time's first day
    // is 20 May and a year on is 20 April. dayjs sets the day to the first before the month, and the first of that
    // April is before time begins, so it has no date a month on and makes 20 January of a year on.
    expect(units.map((unit) => iso(Gantt.add(first, 1, unit)))).toEqual([
      "-271821-04-20T00:00:00.001Z",
      "-271821-04-20T00:00:01.000Z",
      "-271821-04-20T00:01:00.000Z",
      "-271821-04-20T01:00:00.000Z",
      "-271821-04-21T00:00:00.000Z",
      "-271821-04-27T00:00:00.000Z",
      "-271821-05-20T00:00:00.000Z",
      "-271820-04-20T00:00:00.000Z"
    ])
    expect(iso(Gantt.add(first, 9, "y"))).toBe("-271812-04-20T00:00:00.000Z")
    // A week of the year is counted from the year's first day, and the first day of -271821 is before time begins.
    // dayjs writes NaN for the week and then reads the a in it as its token for am. The week's year is its
    // Thursday's, and both ends of time have their week's Thursday.
    expect(Gantt.format(first, "GGGG|W|WW")).toBe("-271821|NamN|NamN")
    expect(Gantt.format(last, "GGGG")).toBe("275760")
    expect(Gantt.format(DateTime.makeUnsafe("-271820-05-24T00:00:00Z"), "GGGG|W|WW")).toBe("-271820|21|21")
  })

  it("reads each of dayjs's tokens", () => {
    reads([
      ["2020-02-29 13:45:10.123", "YYYY-MM-DD HH:mm:ss.SSS", "2020-02-29T13:45:10.123Z"],
      ["2020-6-5", "YYYY-M-D", "2020-06-05T00:00:00.000Z"],
      ["01/02/2020", "DD/MM/YYYY", "2020-02-01T00:00:00.000Z"],
      ["7", "H", "2020-06-15T07:00:00.000Z"],
      // On a twelve-hour clock 12 AM is midnight and 12 PM is noon.
      ["12 AM", "h A", "2020-06-15T00:00:00.000Z"],
      ["12 PM", "h A", "2020-06-15T12:00:00.000Z"],
      ["11 pm", "h a", "2020-06-15T23:00:00.000Z"],
      ["1 am", "h a", "2020-06-15T01:00:00.000Z"],
      // A year of two digits is in this century up to 68, and in the last from 69.
      ["68", "YY", "2068-01-01T00:00:00.000Z"],
      ["69", "YY", "1969-01-01T00:00:00.000Z"],
      ["Dec 2020", "MMM YYYY", "2020-12-01T00:00:00.000Z"],
      ["December 5 2020", "MMMM D YYYY", "2020-12-05T00:00:00.000Z"],
      ["5 of March", "D [of] MMMM", "2020-03-05T00:00:00.000Z"],
      // A quarter is read as its first month.
      ["2 2021", "Q YYYY", "2021-04-01T00:00:00.000Z"],
      ["4 2021", "Q YYYY", "2021-10-01T00:00:00.000Z"],
      ["3rd June 2020", "Do MMMM YYYY", "2020-06-03T00:00:00.000Z"],
      ["22nd Dec", "Do MMM", "2020-12-22T00:00:00.000Z"],
      ["11th Dec", "Do MMM", "2020-12-11T00:00:00.000Z"],
      ["2020-01-01 +0000", "YYYY-MM-DD ZZ", "2020-01-01T00:00:00.000Z"],
      ["L 2020-06-15", "[L] YYYY-MM-DD", "2020-06-15T00:00:00.000Z"]
    ])
    // X is seconds since 1970 began and x milliseconds: 1,577,836,800 seconds is 18,262 days, which is fifty years
    // with twelve leap days. Asked of ours alone, since Mermaid reads a start of digits under either as milliseconds
    // before dayjs sees it.
    expect(at("1577836800", "X")).toBe("2020-01-01T00:00:00.000Z")
  })

  it("takes the year, the month and the day a format leaves out from today, and none of today's time", () => {
    // dayjs fills an hour, a minute, a second or a millisecond left out with 0, whatever the clock says.
    const afternoon = DateTime.makeUnsafe("2020-06-15T13:45:10.500Z")
    expect(iso(Gantt.parseStrict("5", "D", afternoon))).toBe("2020-06-05T00:00:00.000Z")
    expect(iso(Gantt.parseStrict("30", "m", afternoon))).toBe("2020-06-15T00:30:00.000Z")
  })

  it("reads the fields dayjs reads and never writes, through a format whose brackets hide the token from the writer", () => {
    reads([
      // S is tenths of a second and SS hundredths.
      ["S[5", "[S[5]", "2020-06-15T00:00:00.500Z"],
      ["SS[05", "[SS[05]", "2020-06-15T00:00:00.050Z"],
      // A time five and a half hours behind UTC is that much later in UTC. The A reads the first word, "AMZ[", and
      // leaves the offset for the Z.
      ["AMZ[-05:30", "A[Z[-05:30]", "2020-06-15T05:30:00.000Z"],
      ["AMZ[-05", "A[Z[-05]", "2020-06-15T05:00:00.000Z"],
      // dayjs looks for an offset before it looks for a week, so a date with both is taken.
      ["w[5+00:00", "[w[5]Z", "2020-06-15T00:00:00.000Z"],
      // A word that is no month is no date, though the writer would write the same text back.
      ["MMM[Foo", "[MMM[Foo]", undefined]
    ])
  })

  it("refuses a text that is no date in the format, though JavaScript's own reader would take it", () => {
    // These are asked of ours alone: where dayjs refuses a text, Mermaid and Pele hand it to JavaScript's reader.
    const refused: ReadonlyArray<readonly [text: string, template: string]> = [
      ["7", "HH"],
      ["2020-13-01", "YYYY-MM-DD"],
      ["31/04/2020", "DD/MM/YYYY"],
      ["Foo 2020", "MMM YYYY"],
      ["11st Dec", "Do MMM"],
      // A time written with an offset is written back in UTC, so only +00:00 comes back as it was.
      ["2020-01-01T10:00:00+05:30", "YYYY-MM-DDTHH:mm:ssZ"],
      // The English locale has no table for L, so dayjs reads nothing in a format with one, though the writer would
      // write this text back. And no format is no date.
      ["2020 L", "YYYY L"],
      ["2020-06-15", ""]
    ]
    for (const [text, template] of refused) expect([text, template, at(text, template)]).toEqual([text, template, undefined])
  })

  it("writes dates in the chart's format", () => {
    const date = DateTime.makeUnsafe(Date.UTC(2020, 0, 5, 15, 4, 9))
    expect(Gantt.format(date, "YYYY-MM-DD HH:mm:ss")).toBe("2020-01-05 15:04:09")
    expect(Gantt.format(date, "dddd, MMMM Do YYYY, h:mm a")).toBe("Sunday, January 5th 2020, 3:04 pm")
    expect(Gantt.format(date, "Z")).toBe("+00:00")
  })

  it("writes the axis in d3's specifiers", () => {
    const date = DateTime.makeUnsafe(Date.UTC(2020, 0, 5, 15, 4, 9))
    expect(Gantt.timeFormat("%Y-%m-%d %H:%M:%S", date)).toBe("2020-01-05 15:04:09")
    expect(Gantt.timeFormat("%a %A %b %B %e %j %U %W %V %u %w %p %I %y %%", date)).toBe("Sun Sunday Jan January  5 005 01 00 01 7 0 PM 03 20 %")
    expect(Gantt.timeFormat("%Z", date)).toBe("+0000")
  })

  it("writes a year before the year 0 with its minus first and its digits filled out after it, as d3 does", () => {
    // d3 fills a number out to its width from its digits alone and then puts the minus in front, so the year -5 takes
    // five characters where a year takes four, and three where it takes two.
    const date = DateTime.makeUnsafe("-000005-07-04T00:00:00Z")
    expect(Gantt.timeFormat("%Y|%y|%-Y|%_Y", date)).toBe("-0005|-05|-5|-   5")
    // The fourth of July is far from either end of its year, so its ISO year is its year.
    expect(Gantt.timeFormat("%G|%g", date)).toBe("-0005|-05")
    expect(Gantt.timeFormat("%m/%d", date)).toBe("07/04")
  })

  /** A time written with one of d3's formats, as the axis writes a tick's label. */
  const labelled = (time: string | number, specifier: string): string => Gantt.timeFormat(specifier, DateTime.makeUnsafe(time))

  it("writes each of d3's directives as d3 writes it", () => {
    // Each answer in this test and the four after it is d3-time-format 4.1.1's own, from its utcFormat run apart
    // from this code. Thursday 5 March 2009 at 07:08:09.012 has one digit in each field, so a directive that fills
    // its number out shows it. It was the year's 64th day, in its tenth ISO week.
    const morning = "2009-03-05T07:08:09.012Z"
    expect(labelled(morning, "%a|%A|%b|%B|%d|%e|%f|%g|%G|%H|%I|%j|%L|%m|%M|%p|%q|%Q|%s|%S|%u|%U|%V|%w|%W|%y|%Y|%Z|%%")).toBe(
      "Thu|Thursday|Mar|March|05| 5|012000|09|2009|07|07|064|012|03|08|AM|1|1236236889012|1236236889|09|4|09|10|4|09|09|2009|+0000|%"
    )
    // %x is the date and %X the time as an American writes them, and %c is both.
    expect(labelled(morning, "%c|%x|%X")).toBe("3/5/2009, 7:08:09 AM|3/5/2009|7:08:09 AM")
    // After the percent sign, a hyphen fills a number out with nothing, an underscore with spaces and a 0 with zeros.
    expect(labelled(morning, "%-d|%_d|%0e|%-m|%_m|%-j|%_j|%-H|%_H|%-I|%-y|%-L|%_L")).toBe("5| 5|05|3| 3|64| 64|7| 7|7|9|12| 12")
    expect(labelled("2020-06-15T00:00:00Z", "%d|%e|%-d|%-e|%_d|%0d")).toBe("15|15|15|15|15|15")
    expect(labelled("2020-06-05T00:00:00Z", "%d|%e|%-d|%-e|%_d|%0e")).toBe("05| 5|5|5| 5|05")
  })

  it("writes midnight and noon as 12 on the twelve-hour clock, Sunday as day 0 or day 7, and a quarter of three months", () => {
    expect(labelled("2020-06-06T00:05:00Z", "%I|%p|%H|%X|%c")).toBe("12|AM|00|12:05:00 AM|6/6/2020, 12:05:00 AM")
    expect(labelled("2020-06-06T11:59:59Z", "%I|%p|%H")).toBe("11|AM|11")
    expect(labelled("2020-06-06T12:00:00Z", "%I|%p|%H")).toBe("12|PM|12")
    expect(labelled("2020-06-06T23:00:00Z", "%I|%p|%H|%X")).toBe("11|PM|23|11:00:00 PM")
    // 6 June 2020 was a Saturday. %w counts Sunday as day 0 and %u counts it as day 7.
    expect(["2020-06-06", "2020-06-07", "2020-06-08"].map((day) => labelled(day + "T00:00:00Z", "%a|%A|%w|%u"))).toEqual(["Sat|Saturday|6|6", "Sun|Sunday|0|7", "Mon|Monday|1|1"])
    expect(labelled("2020-03-31T23:00:00Z", "%q|%m|%b|%B")).toBe("1|03|Mar|March")
    expect(labelled("2020-04-01T00:00:00Z", "%q|%m|%b|%B")).toBe("2|04|Apr|April")
    expect(["2020-09-30", "2020-10-01"].map((day) => labelled(day + "T00:00:00Z", "%q"))).toEqual(["3", "4"])
    expect(labelled("2020-12-01T00:00:00Z", "%b|%B|%m|%-m")).toBe("Dec|December|12|12")
  })

  it("counts a year's weeks from its first Sunday for %U, from its first Monday for %W, and by the ISO rule for %V", () => {
    // The days before a year's first Sunday are in its week 00 for %U, and the days before its first Monday for %W.
    // An ISO week runs from Monday through Sunday and belongs to the year its Thursday is in, which %G and %g write.
    // 2017 began on a Sunday, so that day is in the last ISO week of 2016. 2018 began on a Monday.
    const weeks = (day: string): string => labelled(day + "T00:00:00Z", "%a|%U|%W|%G-W%V")
    expect(["2017-01-01", "2017-01-02"].map(weeks)).toEqual(["Sun|01|00|2016-W52", "Mon|01|01|2017-W01"])
    expect(["2018-01-01", "2018-01-07"].map(weeks)).toEqual(["Mon|00|01|2018-W01", "Sun|01|01|2018-W01"])
    // 2015 began on a Thursday and ended on one, so it has 53 ISO weeks and the Sunday after it is in its last.
    expect(weeks("2015-01-01")).toBe("Thu|00|00|2015-W01")
    expect(labelled("2015-12-31T00:00:00Z", "%a|%U|%W|%G-W%V|%j")).toBe("Thu|52|52|2015-W53|365")
    expect(["2016-01-03", "2016-01-04"].map((day) => labelled(day + "T00:00:00Z", "%a|%G-W%V"))).toEqual(["Sun|2015-W53", "Mon|2016-W01"])
    // A Monday, a Tuesday or a Wednesday is in the ISO week of the Thursday after it, which may be in the next year.
    expect(labelled("2024-12-29T12:00:00Z", "%a|%G-W%V|%g")).toBe("Sun|2024-W52|24")
    expect(labelled("2024-12-30T00:00:00Z", "%a|%G-W%V|%g")).toBe("Mon|2025-W01|25")
    expect(["2025-01-01", "2025-01-02"].map((day) => labelled(day + "T00:00:00Z", "%a|%G-W%V"))).toEqual(["Wed|2025-W01", "Thu|2025-W01"])
    expect(labelled("2021-01-01T00:00:00Z", "%a|%G-W%V|%g")).toBe("Fri|2020-W53|20")
    // The last millisecond of 2020, a leap year, is in its 366th day.
    expect(labelled("2020-12-31T23:59:59.999Z", "%a|%G-W%V|%j|%L|%f")).toBe("Thu|2020-W53|366|999|999000")
  })

  it("writes a year's last four digits, a time before 1970 below zero, and milliseconds in three places", () => {
    expect(labelled("+012345-06-15T00:00:00Z", "%Y|%y|%G|%g|%x")).toBe("2345|45|2345|45|6/15/2345")
    expect(labelled("0099-06-15T00:00:00Z", "%Y|%y|%_Y|%-Y|%x")).toBe("0099|99|  99|99|6/15/0099")
    // Half a second before 1970 began is 500 milliseconds before it, in the second numbered -1.
    expect(labelled("1969-12-31T23:59:59.500Z", "%Q|%s|%L|%Y")).toBe("-500|-1|500|1969")
    expect(labelled("2020-01-01T00:00:00.007Z", "%L|%-L|%_L|%f|%Q|%s")).toBe("007|7|  7|007000|1577836800007|1577836800")
  })

  it("keeps the text around its directives, and writes a letter that is no directive as the letter", () => {
    const june = "2020-06-15T00:00:00Z"
    expect(labelled(june, "%Y-%m-%dT%H:%M:%S.%LZ and %% done")).toBe("2020-06-15T00:00:00.000Z and % done")
    expect(labelled(june, "100%% %Y")).toBe("100% 2020")
    expect(["plain", "", "%-", "%_k", "%k|%E|%"].map((specifier) => labelled(june, specifier))).toEqual(["plain", "", "", "k", "k|E|"])
  })

  /** The ticks a `tickInterval` gives from one time through another, when there are no more of them than the limit. */
  const every = (interval: string, weekday: Gantt.Weekday, from: string, to: string, limit = 10): ReadonlyArray<string | undefined> | undefined =>
    Gantt.intervalTicks(interval, weekday, Date.parse(from), Date.parse(to), limit)?.map((time) => iso(DateTime.makeUnsafe(time)))

  /** Times a fixed step apart, as ISO text. */
  const steps = (first: string, step: number, count: number): ReadonlyArray<string | undefined> => Array.from({ length: count }, (_unused, index) => iso(DateTime.makeUnsafe(Date.parse(first) + index * step)))

  /** The first moments of days, as ISO text. */
  const midnights = (...days: ReadonlyArray<string>): ReadonlyArray<string> => days.map((day) => day + "T00:00:00.000Z")

  const SECOND = 1000
  const MINUTE = 60 * SECOND
  const HOUR = 60 * MINUTE

  it("puts a tick at each whole unit of a tickInterval from the first moment through the last, as d3 does", () => {
    // Mermaid asks d3 for the interval's ticks from the chart's first moment through its last, and each list in this
    // test and the three after it is what d3-time 3.1.1 gives. The first and the last moment have a tick when they
    // are whole.
    expect(every("1millisecond", "sunday", "2020-01-01T00:00:00.000Z", "2020-01-01T00:00:00.003Z")).toEqual(steps("2020-01-01T00:00:00.000Z", 1, 4))
    expect(every("1second", "sunday", "2020-01-01T00:00:58.500Z", "2020-01-01T00:01:01Z")).toEqual(steps("2020-01-01T00:00:59Z", SECOND, 3))
    expect(every("1minute", "sunday", "2020-01-01T00:58:30Z", "2020-01-01T01:01:00Z")).toEqual(steps("2020-01-01T00:59:00Z", MINUTE, 3))
    expect(every("1hour", "sunday", "2020-01-01T22:30:00Z", "2020-01-02T01:00:00Z")).toEqual(steps("2020-01-01T23:00:00Z", HOUR, 3))
    // 2020 was a leap year.
    expect(every("1day", "sunday", "2020-02-27T12:00:00Z", "2020-03-02T00:00:00Z")).toEqual(midnights("2020-02-28", "2020-02-29", "2020-03-01", "2020-03-02"))
    expect(every("1month", "sunday", "2019-11-15T00:00:00Z", "2020-03-01T00:00:00Z")).toEqual(midnights("2019-12-01", "2020-01-01", "2020-02-01", "2020-03-01"))
    expect(every("1month", "sunday", "2020-01-01T00:00:00Z", "2020-12-31T00:00:00Z", 13)).toEqual(
      midnights("2020-01-01", "2020-02-01", "2020-03-01", "2020-04-01", "2020-05-01", "2020-06-01", "2020-07-01", "2020-08-01", "2020-09-01", "2020-10-01", "2020-11-01", "2020-12-01")
    )
    // A chart of one moment that is a midnight has that tick, and a chart that holds no midnight has none.
    expect(every("1day", "sunday", "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z")).toEqual(midnights("2020-01-01"))
    expect(every("1day", "sunday", "2020-01-01T00:00:00.001Z", "2020-01-01T23:00:00Z")).toEqual([])
  })

  it("starts a week's ticks on the chart's weekday, and counts every second or third week from the week 1970 began in", () => {
    // 1 January 2020 was a Wednesday.
    expect(every("1week", "sunday", "2020-01-01T00:00:00Z", "2020-01-31T00:00:00Z")).toEqual(midnights("2020-01-05", "2020-01-12", "2020-01-19", "2020-01-26"))
    expect(every("1week", "monday", "2020-01-01T00:00:00Z", "2020-01-31T00:00:00Z")).toEqual(midnights("2020-01-06", "2020-01-13", "2020-01-20", "2020-01-27"))
    expect(every("1week", "wednesday", "2020-01-01T00:00:00Z", "2020-01-31T00:00:00Z")).toEqual(midnights("2020-01-01", "2020-01-08", "2020-01-15", "2020-01-22", "2020-01-29"))
    expect(every("2week", "monday", "2020-01-01T00:00:00Z", "2020-02-15T00:00:00Z")).toEqual(midnights("2020-01-06", "2020-01-20", "2020-02-03"))
    expect(every("2week", "saturday", "2020-01-01T00:00:00Z", "2020-02-15T00:00:00Z")).toEqual(midnights("2020-01-04", "2020-01-18", "2020-02-01", "2020-02-15"))
    expect(every("2week", "sunday", "2020-01-01T12:00:00Z", "2020-02-15T00:00:00Z")).toEqual(midnights("2020-01-05", "2020-01-19", "2020-02-02"))
    expect(every("3week", "friday", "2020-01-01T00:00:00Z", "2020-03-15T00:00:00Z")).toEqual(midnights("2020-01-03", "2020-01-24", "2020-02-14", "2020-03-06"))
    // 1 January 1970 was a Thursday. The weeks before it are counted down from the week it is in.
    expect(every("1week", "thursday", "1969-12-20T00:00:00Z", "1970-01-10T00:00:00Z")).toEqual(midnights("1969-12-25", "1970-01-01", "1970-01-08"))
    expect(every("2week", "monday", "1969-11-20T00:00:00Z", "1970-01-20T00:00:00Z")).toEqual(midnights("1969-12-01", "1969-12-15", "1969-12-29", "1970-01-12"))
    expect(every("3week", "sunday", "1969-10-01T00:00:00Z", "1970-02-01T00:00:00Z")).toEqual(midnights("1969-10-05", "1969-10-26", "1969-11-16", "1969-12-07", "1969-12-28", "1970-01-18"))
  })

  it("counts every nth second, minute, hour, day or month from the start of the unit they are in, as d3 does", () => {
    // d3 puts a tick where the second of the minute, the minute of the hour, the hour of the day, the day of the
    // month less one, or the month of the year less one is a multiple of n. So every 7th second starts again at each
    // minute, every 5th hour at each midnight, and every 2nd, 3rd or 10th day on the 1st of each month.
    expect(every("500millisecond", "sunday", "2020-01-01T00:00:00.100Z", "2020-01-01T00:00:02Z")).toEqual(steps("2020-01-01T00:00:00.500Z", 500, 4))
    expect(every("3millisecond", "sunday", "2020-01-01T00:00:00.001Z", "2020-01-01T00:00:00.010Z")).toEqual(steps("2020-01-01T00:00:00.003Z", 3, 3))
    expect(every("15second", "sunday", "2020-01-01T00:00:10Z", "2020-01-01T00:01:10Z")).toEqual(steps("2020-01-01T00:00:15Z", 15 * SECOND, 4))
    expect(every("7second", "sunday", "2020-01-01T00:00:50Z", "2020-01-01T00:01:15Z")).toEqual(["2020-01-01T00:00:56.000Z", "2020-01-01T00:01:00.000Z", "2020-01-01T00:01:07.000Z", "2020-01-01T00:01:14.000Z"])
    expect(every("20minute", "sunday", "2020-01-01T00:50:00Z", "2020-01-01T02:00:00Z")).toEqual(steps("2020-01-01T01:00:00Z", 20 * MINUTE, 4))
    expect(every("6hour", "sunday", "2020-01-01T03:00:00Z", "2020-01-02T12:00:00Z")).toEqual(steps("2020-01-01T06:00:00Z", 6 * HOUR, 6))
    expect(every("5hour", "sunday", "2020-01-01T03:00:00Z", "2020-01-02T06:00:00Z")).toEqual([
      "2020-01-01T05:00:00.000Z",
      "2020-01-01T10:00:00.000Z",
      "2020-01-01T15:00:00.000Z",
      "2020-01-01T20:00:00.000Z",
      "2020-01-02T00:00:00.000Z",
      "2020-01-02T05:00:00.000Z"
    ])
    expect(every("2day", "sunday", "2020-01-28T00:00:00Z", "2020-02-04T00:00:00Z")).toEqual(midnights("2020-01-29", "2020-01-31", "2020-02-01", "2020-02-03"))
    expect(every("3day", "sunday", "2020-01-26T00:00:00Z", "2020-02-05T00:00:00Z")).toEqual(midnights("2020-01-28", "2020-01-31", "2020-02-01", "2020-02-04"))
    expect(every("10day", "sunday", "2020-01-05T00:00:00Z", "2020-03-05T00:00:00Z")).toEqual(midnights("2020-01-11", "2020-01-21", "2020-01-31", "2020-02-01", "2020-02-11", "2020-02-21", "2020-03-01"))
    expect(every("2month", "sunday", "2019-12-31T00:00:00Z", "2020-07-01T00:00:00Z")).toEqual(midnights("2020-01-01", "2020-03-01", "2020-05-01", "2020-07-01"))
    expect(every("3month", "sunday", "2019-11-15T00:00:00Z", "2020-12-01T00:00:00Z")).toEqual(midnights("2020-01-01", "2020-04-01", "2020-07-01", "2020-10-01"))
    expect(every("5month", "sunday", "2019-11-15T00:00:00Z", "2021-03-01T00:00:00Z")).toEqual(midnights("2020-01-01", "2020-06-01", "2020-11-01", "2021-01-01"))
  })

  it("gives an interval longer than its unit's round one tick a round, as d3 does", () => {
    // No second of a minute but second 0 is a multiple of 45 or more, so every 45th second is seconds 0 and 45, every
    // 90th minute is each hour, every 36th hour each midnight, every 40th day the 1st of each month and every 18th
    // month each January.
    expect(every("45second", "sunday", "2020-01-01T00:00:10Z", "2020-01-01T00:02:10Z")).toEqual(["2020-01-01T00:00:45.000Z", "2020-01-01T00:01:00.000Z", "2020-01-01T00:01:45.000Z", "2020-01-01T00:02:00.000Z"])
    expect(every("90minute", "sunday", "2020-01-01T00:30:00Z", "2020-01-01T03:00:00Z")).toEqual(steps("2020-01-01T01:00:00Z", HOUR, 3))
    expect(every("36hour", "sunday", "2020-01-01T03:00:00Z", "2020-01-04T00:00:00Z")).toEqual(midnights("2020-01-02", "2020-01-03", "2020-01-04"))
    expect(every("40day", "sunday", "2020-01-15T00:00:00Z", "2020-04-15T00:00:00Z")).toEqual(midnights("2020-02-01", "2020-03-01", "2020-04-01"))
    expect(every("18month", "sunday", "2019-06-01T00:00:00Z", "2022-06-01T00:00:00Z")).toEqual(midnights("2020-01-01", "2021-01-01", "2022-01-01"))
  })

  it("gives a tickInterval's ticks only when there are no more of them than the limit, and none for what Mermaid reads as no interval", () => {
    // 1 January through the 5th holds five midnights, which is more than four.
    expect(every("1day", "sunday", "2020-01-01T00:00:00Z", "2020-01-05T00:00:00Z", 5)).toEqual(midnights("2020-01-01", "2020-01-02", "2020-01-03", "2020-01-04", "2020-01-05"))
    expect(every("1day", "sunday", "2020-01-01T00:00:00Z", "2020-01-05T00:00:00Z", 4)).toBeUndefined()
    // Mermaid reads a whole number above zero and then one of seven units, of which a year is none.
    expect(["1year", "0day", "day", "1.5day", "1 day", "1days"].map((interval) => every(interval, "sunday", "2020-01-01T00:00:00Z", "2020-01-05T00:00:00Z"))).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
  })

  it("gives none of a tickInterval's ticks for a chart longer than the limit times the interval, as Pele draws none of them", () => {
    // Before it counts the ticks, Pele 1.13.0 asks whether the chart's length is more than the limit times the
    // interval, and where it is draws the ticks it chooses by itself. Each answer here is what Pele draws on a plot
    // 753 wide, where its limit is 251 ticks. From noon on 1 January 2020, a chart through 11:00 on 8 September is
    // 250.96 days long and holds 251 midnights, and Pele draws a tick line at each. A chart through 18:00 that day
    // holds the same 251 midnights in 251.25 days, and Pele draws its own 8 ticks.
    expect(every("1day", "sunday", "2020-01-01T12:00:00Z", "2020-09-08T11:00:00Z", 251)?.length).toBe(251)
    expect(every("1day", "sunday", "2020-01-01T12:00:00Z", "2020-09-08T18:00:00Z", 251)).toBeUndefined()
    // Every 90th second is each whole minute, so the interval Pele asks about is a minute and not 90 seconds. From
    // 00:00:30, a chart through 04:11:20 is 250.83 minutes long and holds 251 whole minutes, and Pele draws a tick
    // line at each. A chart through 04:11:45 holds the same 251 in 251.25 minutes, and Pele draws its own 8 ticks.
    expect(every("90second", "sunday", "2020-01-01T00:00:30Z", "2020-01-01T04:11:20Z", 251)?.length).toBe(251)
    expect(every("90second", "sunday", "2020-01-01T00:00:30Z", "2020-01-01T04:11:45Z", 251)).toBeUndefined()
  })

  /** The ticks the axis chooses by itself for about `count` of them, as ISO text. */
  const chosen = (from: string, to: string, count: number): ReadonlyArray<string | undefined> => Gantt.autoTicks(Date.parse(from), Date.parse(to), count).map((time) => iso(DateTime.makeUnsafe(time)))

  it("chooses its own ticks a round step apart, the step d3's time scale chooses for about as many as asked", () => {
    // Each list is what d3-scale 4.0.3's time scale gives for the same first moment, last moment and count, run in
    // UTC apart from this code. d3 takes the step nearest the chart's length over the count from a list of eighteen:
    // 1, 5, 15 and 30 seconds, the same of minutes, 1, 3, 6 and 12 hours, 1 and 2 days, a week, 1 and 3 months and a
    // year.
    const start = "2020-01-01T00:00:00Z"
    expect(chosen(start, "2020-01-01T00:00:04Z", 4)).toEqual(steps(start, SECOND, 5))
    expect(chosen(start, "2020-01-01T00:00:20Z", 4)).toEqual(steps(start, 5 * SECOND, 5))
    expect(chosen("2020-01-01T00:00:03Z", "2020-01-01T00:00:23Z", 4)).toEqual(steps("2020-01-01T00:00:05Z", 5 * SECOND, 4))
    // Twelve seconds over four is three, which is nearer five than one by how many times one goes into the other.
    expect(chosen(start, "2020-01-01T00:00:12Z", 4)).toEqual(steps(start, 5 * SECOND, 3))
    // Twenty-three seconds over ten is 2.3. One second goes into that 2.3 times and it goes into five 2.17 times, so
    // five is the nearer.
    expect(chosen(start, "2020-01-01T00:00:23Z", 10)).toEqual(steps(start, 5 * SECOND, 5))
    expect(chosen(start, "2020-01-01T00:00:40Z", 4)).toEqual(steps(start, 15 * SECOND, 3))
    expect(chosen(start, "2020-01-01T00:01:30Z", 6)).toEqual(steps(start, 15 * SECOND, 7))
    expect(chosen(start, "2020-01-01T00:02:30Z", 5)).toEqual(steps(start, 30 * SECOND, 6))
    expect(chosen(start, "2020-01-01T00:05:00Z", 5)).toEqual(steps(start, MINUTE, 6))
    expect(chosen(start, "2020-01-01T00:20:00Z", 4)).toEqual(steps(start, 5 * MINUTE, 5))
    expect(chosen(start, "2020-01-01T00:40:00Z", 8)).toEqual(steps(start, 5 * MINUTE, 9))
    expect(chosen(start, "2020-01-01T01:15:00Z", 5)).toEqual(steps(start, 15 * MINUTE, 6))
    expect(chosen(start, "2020-01-01T03:00:00Z", 6)).toEqual(steps(start, 30 * MINUTE, 7))
    expect(chosen(start, "2020-01-01T06:00:00Z", 6)).toEqual(steps(start, HOUR, 7))
    expect(chosen(start, "2020-01-01T12:00:00Z", 4)).toEqual(steps(start, 3 * HOUR, 5))
    expect(chosen(start, "2020-01-01T18:00:00Z", 6)).toEqual(steps(start, 3 * HOUR, 7))
    expect(chosen(start, "2020-01-02T12:00:00Z", 6)).toEqual(steps(start, 6 * HOUR, 7))
    expect(chosen(start, "2020-01-02T00:00:00Z", 2)).toEqual(steps(start, 12 * HOUR, 3))
    expect(chosen(start, "2020-01-03T12:00:00Z", 5)).toEqual(steps(start, 12 * HOUR, 6))
    expect(chosen(start, "2020-01-06T00:00:00Z", 5)).toEqual(steps(start, 24 * HOUR, 6))
    expect(chosen(start, "2020-01-31T00:00:00Z", 30)).toEqual(steps(start, 24 * HOUR, 31))
    expect(chosen("2020-02-27T12:00:00Z", "2020-03-02T12:00:00Z", 4)).toEqual(midnights("2020-02-28", "2020-02-29", "2020-03-01", "2020-03-02"))
    expect(chosen("1969-12-30T00:00:00Z", "1970-01-03T00:00:00Z", 4)).toEqual(midnights("1969-12-30", "1969-12-31", "1970-01-01", "1970-01-02", "1970-01-03"))
    // Every second day starts again on the 1st of each month, so the 31st and the 1st both have a tick.
    expect(chosen(start, "2020-01-09T00:00:00Z", 4)).toEqual(midnights("2020-01-01", "2020-01-03", "2020-01-05", "2020-01-07", "2020-01-09"))
    expect(chosen("2020-01-29T00:00:00Z", "2020-02-08T00:00:00Z", 5)).toEqual(midnights("2020-01-29", "2020-01-31", "2020-02-01", "2020-02-03", "2020-02-05", "2020-02-07"))
    // A week's ticks are on Sundays.
    expect(chosen(start, "2020-01-31T00:00:00Z", 5)).toEqual(midnights("2020-01-05", "2020-01-12", "2020-01-19", "2020-01-26"))
    expect(chosen(start, "2020-01-15T00:00:00Z", 2)).toEqual(midnights("2020-01-05", "2020-01-12"))
    expect(chosen(start, "2020-01-08T00:00:00Z", 1)).toEqual(midnights("2020-01-05"))
    expect(chosen(start, "2020-03-01T00:00:00Z", 2)).toEqual(midnights("2020-01-01", "2020-02-01", "2020-03-01"))
    expect(chosen(start, "2020-06-01T00:00:00Z", 5)).toEqual(midnights("2020-01-01", "2020-02-01", "2020-03-01", "2020-04-01", "2020-05-01", "2020-06-01"))
    expect(chosen(start, "2020-12-31T00:00:00Z", 4)).toEqual(midnights("2020-01-01", "2020-04-01", "2020-07-01", "2020-10-01"))
    expect(chosen(start, "2021-06-01T00:00:00Z", 5)).toEqual(midnights("2020-01-01", "2020-04-01", "2020-07-01", "2020-10-01", "2021-01-01", "2021-04-01"))
    expect(chosen(start, "2022-01-01T00:00:00Z", 2)).toEqual(midnights("2020-01-01", "2021-01-01", "2022-01-01"))
    expect(chosen(start, "2025-06-01T00:00:00Z", 5)).toEqual(midnights("2020-01-01", "2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2025-01-01"))
  })

  it("chooses a round number of milliseconds for a chart shorter than its ticks are seconds, and of years for one longer than they are years", () => {
    // d3 takes 1, 2 or 5 times a power of ten, whichever is nearest the chart's length over the count.
    const start = "2020-01-01T00:00:00Z"
    expect(chosen(start, "2020-01-01T00:00:00.004Z", 4)).toEqual(steps(start, 1, 5))
    expect(chosen(start, "2020-01-01T00:00:00.050Z", 5)).toEqual(steps(start, 10, 6))
    expect(chosen("2020-01-01T00:00:00.002Z", "2020-01-01T00:00:00.022Z", 4)).toEqual(steps("2020-01-01T00:00:00.005Z", 5, 4))
    expect(chosen(start, "2020-01-01T00:00:00.900Z", 4)).toEqual(steps(start, 200, 5))
    // A chart of one moment has that moment's tick.
    expect(chosen(start, start, 5)).toEqual(steps(start, 1, 1))
    // Every second year is an even year, every fifth a year that ends in 0 or 5, every tenth a decade's first and
    // every hundredth a century's first.
    expect(chosen("2000-01-01T00:00:00Z", "2020-01-01T00:00:00Z", 4)).toEqual(midnights("2000-01-01", "2005-01-01", "2010-01-01", "2015-01-01", "2020-01-01"))
    expect(chosen("2019-06-15T00:00:00Z", "2031-06-15T00:00:00Z", 6)).toEqual(midnights("2020-01-01", "2022-01-01", "2024-01-01", "2026-01-01", "2028-01-01", "2030-01-01"))
    expect(chosen("1990-01-01T00:00:00Z", "2030-01-01T00:00:00Z", 5)).toEqual(midnights("1990-01-01", "2000-01-01", "2010-01-01", "2020-01-01", "2030-01-01"))
    expect(chosen("1900-01-01T00:00:00Z", "2400-01-01T00:00:00Z", 5)).toEqual(midnights("1900-01-01", "2000-01-01", "2100-01-01", "2200-01-01", "2300-01-01", "2400-01-01"))
  })

  it("writes labels and puts ticks at the two ends of JavaScript's time as d3 does, where d3 has an answer", () => {
    // JavaScript's time runs from Tuesday 20 April of the year -271821 through Saturday 13 September of the year
    // 275760. Each answer here is d3's own, run apart from this code. The year -271821 has no first day in
    // JavaScript's time, so d3 writes NaN for what it counts from one: the day of the year, the two weeks of the year
    // and the ISO week. d3 finds a Tuesday's or a Wednesday's ISO year from the Thursday before it, and the first two
    // days of time have none, so their ISO year is NaN too. 1 January of the year after is in the last ISO week of
    // -271821.
    const first = -8640000000000000
    const last = 8640000000000000
    const DAY = 24 * HOUR
    expect(labelled(first, "%a|%d|%m|%Y|%y|%H|%Q|%s")).toBe("Tue|20|04|-1821|-21|00|-8640000000000000|-8640000000000")
    expect([labelled(first, "%j|%U|%W"), labelled(first, "%G|%g|%V")]).toEqual(["NaN|NaN|NaN", "0NaN|NaN|NaN"])
    expect([1, 2, 5, 6].map((days) => labelled(first + days * DAY, "%a|%j|%U|%W|%G|%g|%V"))).toEqual([
      "Wed|NaN|NaN|NaN|0NaN|NaN|NaN",
      "Thu|NaN|NaN|NaN|-1821|-21|NaN",
      "Sun|NaN|NaN|NaN|-1821|-21|NaN",
      "Mon|NaN|NaN|NaN|-1821|-21|NaN"
    ])
    expect(labelled("-271820-01-01T00:00:00Z", "%a|%d|%m|%Y|%j|%U|%W|%G|%g|%V")).toBe("Sat|01|01|-1820|001|00|00|-1821|-21|NaN")
    expect(labelled("-271820-02-14T00:00:00Z", "%a|%d|%m|%Y|%j|%U|%W|%G|%g|%V")).toBe("Mon|14|02|-1820|045|07|07|-1820|-20|07")
    expect(labelled(last, "%a|%d|%m|%Y|%y|%H|%Q|%s")).toBe("Sat|13|09|5760|60|00|8640000000000000|8640000000000")
    expect(labelled(last, "%j|%U|%W|%G|%g|%V")).toBe("257|36|36|5760|60|37")
    expect(labelled(last - 1, "%a|%H:%M:%S.%L|%j|%U|%W|%G-W%V")).toBe("Fri|23:59:59.999|256|36|36|5760-W37")

    // The last month of time has its first day and not its last. d3 puts a tick on it.
    const lastMoment = "+275760-09-12T23:59:59.999Z"
    expect(every("1month", "sunday", "+275760-02-26T00:00:00Z", lastMoment)).toEqual(midnights("+275760-03-01", "+275760-04-01", "+275760-05-01", "+275760-06-01", "+275760-07-01", "+275760-08-01", "+275760-09-01"))
    expect(every("1week", "sunday", "+275760-08-24T00:00:00Z", lastMoment)).toEqual(midnights("+275760-08-24", "+275760-08-31", "+275760-09-07"))
    expect(every("1day", "sunday", "+275760-09-10T00:00:00Z", lastMoment)).toEqual(midnights("+275760-09-10", "+275760-09-11", "+275760-09-12"))
    expect(every("1hour", "sunday", "+275760-09-12T21:00:00Z", lastMoment)).toEqual(steps("+275760-09-12T21:00:00Z", HOUR, 3))
    expect(every("7second", "sunday", "+275760-09-12T23:59:30Z", lastMoment)).toEqual(steps("+275760-09-12T23:59:35Z", 7 * SECOND, 4))
    expect(every("3millisecond", "sunday", "+275760-09-12T23:59:59.990Z", lastMoment)).toEqual(steps("+275760-09-12T23:59:59.991Z", 3, 3))
    expect(chosen("+275760-09-08T00:00:00Z", "+275760-09-13T00:00:00Z", 5)).toEqual(midnights("+275760-09-08", "+275760-09-09", "+275760-09-10", "+275760-09-11", "+275760-09-12", "+275760-09-13"))
    expect(chosen("+275760-02-26T00:00:00Z", "+275760-09-13T00:00:00Z", 5)).toEqual(midnights("+275760-03-01", "+275760-04-01", "+275760-05-01", "+275760-06-01", "+275760-07-01", "+275760-08-01", "+275760-09-01"))
    expect(chosen("+275752-06-27T00:00:00Z", "+275760-09-13T00:00:00Z", 4)).toEqual(midnights("+275754-01-01", "+275756-01-01", "+275758-01-01", "+275760-01-01"))

    // d3 looks for the first tick from the moment before the chart's first. Time's first moment has none before it,
    // so a chart that starts on it has no tick. Nor has one whose first week or month began before time did.
    const firstDay = "-271821-04-20T00:00:00Z"
    const justAfter = "-271821-04-20T00:00:00.001Z"
    expect(every("1day", "sunday", firstDay, "-271821-04-23T00:00:00Z")).toEqual([])
    expect(every("1day", "sunday", justAfter, "-271821-04-23T00:00:00Z")).toEqual(midnights("-271821-04-21", "-271821-04-22", "-271821-04-23"))
    expect(every("1week", "sunday", justAfter, "-271821-05-10T00:00:00Z")).toEqual([])
    expect(every("1week", "sunday", "-271821-04-26T00:00:00Z", "-271821-05-10T00:00:00Z")).toEqual(midnights("-271821-05-02", "-271821-05-09"))
    expect(every("1week", "thursday", "-271821-04-22T00:00:00.001Z", "-271821-05-10T00:00:00Z")).toEqual(midnights("-271821-04-29", "-271821-05-06"))
    expect(every("1month", "sunday", justAfter, "-271821-07-29T00:00:00Z")).toEqual([])
    expect(every("1month", "sunday", "-271821-05-02T00:00:00Z", "-271821-07-29T00:00:00Z")).toEqual(midnights("-271821-06-01", "-271821-07-01"))
    expect(every("5hour", "sunday", justAfter, "-271821-04-22T00:00:00Z")).toEqual([
      "-271821-04-20T05:00:00.000Z",
      "-271821-04-20T10:00:00.000Z",
      "-271821-04-20T15:00:00.000Z",
      "-271821-04-20T20:00:00.000Z",
      "-271821-04-21T00:00:00.000Z",
      "-271821-04-21T05:00:00.000Z",
      "-271821-04-21T10:00:00.000Z",
      "-271821-04-21T15:00:00.000Z",
      "-271821-04-21T20:00:00.000Z",
      "-271821-04-22T00:00:00.000Z"
    ])
    expect(every("3millisecond", "sunday", justAfter, "-271821-04-20T00:00:00.010Z")).toEqual(steps("-271821-04-20T00:00:00.003Z", 3, 3))
    expect(chosen(firstDay, "-271821-04-25T00:00:00Z", 5)).toEqual([])
    expect(chosen(justAfter, "-271821-04-25T00:00:00Z", 5)).toEqual(midnights("-271821-04-21", "-271821-04-22", "-271821-04-23", "-271821-04-24", "-271821-04-25"))
    // d3 counts a year's ticks on from 1 January of the year the chart starts in. Time has no 1 January of the year
    // -271821, so d3 has no tick here, though the chart holds five 1 Januaries.
    expect(chosen("-271821-05-02T00:00:00Z", "-271816-10-10T00:00:00Z", 4)).toEqual([])
  })

  it("ends its search for every nth unit at either end of JavaScript's time, where d3's own does not end, and gives the ticks Pele draws", () => {
    // d3 looks for every nth unit one unit at a time, and once it is past either end of time it does not stop. Asked
    // as Mermaid asks it, it does not finish in 8 seconds for any chart here but the last. Pele 1.13.0 stops where
    // time ends, and each answer is the tick lines Pele draws, with their labels, for a chart of one task from the
    // first time through the second. Each of the first five charts ends as time does, as 13 September of the year
    // 275760 begins.
    const end = "+275760-09-13T00:00:00Z"
    expect(every("5day", "sunday", "+275760-09-01T00:00:00Z", end)).toEqual(midnights("+275760-09-01", "+275760-09-06", "+275760-09-11"))
    expect(every("2day", "sunday", "+275760-09-04T00:00:00Z", end)).toEqual(midnights("+275760-09-05", "+275760-09-07", "+275760-09-09", "+275760-09-11", "+275760-09-13"))
    expect(every("7second", "sunday", "+275760-09-12T23:59:30Z", end)).toEqual([...steps("+275760-09-12T23:59:35Z", 7 * SECOND, 4), "+275760-09-13T00:00:00.000Z"])
    expect(every("3month", "sunday", "+275759-11-18T00:00:00Z", end)).toEqual(midnights("+275760-01-01", "+275760-04-01", "+275760-07-01"))
    expect(every("2week", "sunday", "+275760-08-04T00:00:00Z", end)).toEqual(midnights("+275760-08-10", "+275760-08-24", "+275760-09-07"))
    // The first tick is looked for back from the moment before the chart's first. Where that search runs out of time
    // before it finds one, Pele draws no tick at all, though the chart holds times the interval would mark: every
    // second day falls on 21 April of the year -271821, and time begins the day before it.
    expect(every("2day", "sunday", "-271821-04-21T00:00:00Z", "-271821-04-29T00:00:00Z")).toEqual([])
    expect(every("3month", "sunday", "-271821-05-02T00:00:00Z", "-271820-02-14T00:00:00Z")).toEqual([])
    expect(every("2week", "sunday", "-271821-04-26T00:00:00Z", "-271821-05-30T00:00:00Z")).toEqual([])
    // A chart that starts in July has a first tick to find, on 1 July, and here d3 gives the three ticks Pele draws.
    expect(every("3month", "sunday", "-271821-07-09T00:00:00Z", "-271820-05-24T00:00:00Z")).toEqual(midnights("-271821-10-01", "-271820-01-01", "-271820-04-01"))
  })

  it("chooses ticks at round times, whatever the zone", () => {
    const ticks = Gantt.autoTicks(Date.UTC(2020, 0, 1), Date.UTC(2020, 0, 31), 5).map((t) => day(t))
    expect(ticks[0]).toBe("2020-01-05")
    expect(ticks.length).toBeGreaterThanOrEqual(4)
    const weeks = Gantt.intervalTicks("1week", "monday", Date.UTC(2020, 0, 1), Date.UTC(2020, 0, 31), 100)?.map((t) => day(t))
    expect(weeks).toEqual(["2020-01-06", "2020-01-13", "2020-01-20", "2020-01-27"])
    expect(Gantt.intervalTicks("1decade", "monday", 0, 1000, 100)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------- check

describe("gantt check", () => {
  const model = Gantt.make({
    dateFormat: "YYYY-MM-DD",
    sections: [{ name: "S", tasks: [{ name: "a", id: "a", start: "2020-01-01", end: "3d" }, { name: "b", start: { after: ["a"] }, end: 2 }] }]
  })
  const codes = (m: Gantt.Model): ReadonlyArray<string> => Gantt.type.check(m).map((problem) => problem.code)

  it("finds nothing in a good chart", () => {
    expect(Gantt.type.check(model)).toEqual([])
  })

  it("finds a start that is no date, an end that is no date or duration, and a task that is named after", () => {
    const first = (task: Gantt.Task): Gantt.Model => ({ ...model, sections: [{ tasks: [task] }] })
    expect(codes(first({ name: "x", start: { type: "date", text: "soon" }, end: { type: "duration", value: 1, unit: "d" } }))).toContain("date-invalid")
    expect(codes(first({ name: "x", start: { type: "date", text: "2020-01-01" }, end: { type: "date", text: "later" } }))).toContain("date-invalid")
    expect(codes(first({ name: "x", start: { type: "date", text: "2020-01-01" }, end: { type: "other", text: "later" } }))).toContain("end-unreadable")
    expect(codes(first({ name: "x", start: { type: "after", ids: ["zz"] }, end: { type: "duration", value: 1, unit: "d" } }))).toContain("id-unknown")
  })

  it("changes a name that names no task to the nearest other task's, and never to the task's own", () => {
    const after = (id: string): Gantt.Model => ({
      ...model,
      sections: [{
        tasks: [
          { name: "Draft", id: "draft", start: { type: "date", text: "2020-01-01" }, end: { type: "duration", value: 1, unit: "d" } },
          { name: "Write", id: "write", start: { type: "after", ids: [id] }, end: { type: "duration", value: 1, unit: "d" } }
        ]
      }]
    })
    const changes = (m: Gantt.Model) => Gantt.type.check(m).flatMap((problem) => (problem.code === "id-unknown" ? [problem.change] : []))
    expect(changes(after("drat"))).toEqual([Problem.set("sections[0].tasks[1].start.ids[0]", "draft")])
    // One letter off its own id, and nowhere near the other's: a task can't start after itself.
    expect(changes(after("writ"))).toEqual([undefined])
  })

  it("says where the problem is, and gives the date's format as the fix", () => {
    const problems = Gantt.type.check({ ...model, sections: [{ tasks: [{ name: "x", start: { type: "date", text: "soon" }, end: { type: "duration", value: 1, unit: "d" } }] }] })
    expect(problems[0]).toMatchObject({ code: "date-invalid", severity: "error", path: "sections[0].tasks[0]" })
    expect(problems[0]?.fix).toContain("YYYY-MM-DD")
  })

  it("warns of an id used twice, an empty chart, a task with no name and a negative duration", () => {
    expect(codes({ ...model, sections: [{ tasks: [{ name: "a", id: "q", start: { type: "date", text: "2020-01-01" }, end: { type: "duration", value: 1, unit: "d" } }, { name: "b", id: "q", end: { type: "duration", value: 1, unit: "d" } }] }] })).toContain("id-twice")
    expect(codes({ sections: [] })).toContain("no-tasks")
    expect(codes({ ...model, sections: [{ tasks: [{ name: " ", start: { type: "date", text: "2020-01-01" }, end: { type: "duration", value: -1, unit: "d" } }] }] })).toEqual(expect.arrayContaining(["task-unnamed", "duration-negative"]))
  })

  it("finds a chart whose every later day is excluded", () => {
    const every = Gantt.make({ dateFormat: "YYYY-MM-DD", excludes: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], sections: [{ tasks: [{ name: "a", start: "2020-01-01", end: "2d" }] }] })
    expect(codes(every)).toContain("excluded-always")
  })
})

// ---------------------------------------------------------------------------------------------- make

describe("gantt make", () => {
  it("makes tasks from text, numbers and references", () => {
    const m = Gantt.make({
      dateFormat: "YYYY-MM-DD",
      sections: [{ name: "S", tasks: [{ name: "a", id: "a", start: "2020-01-01", end: "3d" }, { name: "b", start: { after: ["a"] }, end: 2 }, { name: "c", end: { until: ["a"] } }, { name: "d", start: "2020-01-02", end: "2020-01-04", milestone: true }] }]
    })
    const tasks = m.sections[0]?.tasks ?? []
    expect(tasks[0]).toMatchObject({ id: "a", start: { type: "date", text: "2020-01-01" }, end: { type: "duration", value: 3, unit: "d" } })
    expect(tasks[1]).toMatchObject({ start: { type: "after", ids: ["a"] }, end: { type: "duration", value: 2, unit: "d" } })
    expect(tasks[2]?.end).toEqual({ type: "until", ids: ["a"] })
    expect(tasks[3]).toMatchObject({ end: { type: "date", text: "2020-01-04" }, milestone: true })
  })

  it("does not compile an after that names no id", () => {
    Gantt.make({
      sections: [
        {
          tasks: [
            { name: "a", id: "a", end: "1d" },
            // @ts-expect-error "zz" is no task's id
            { name: "b", start: { after: ["zz"] }, end: "1d" }
          ]
        }
      ]
    })
  })
})

// ---------------------------------------------------------------------------------------------- drawing

const SAMPLE = `gantt
  title Plan
  dateFormat YYYY-MM-DD
  excludes weekends
  section Build
  Design       :done, des, 2020-01-06, 2020-01-10
  Code         :active, code, after des, 6d
  Ship         :crit, ship, after code, 3d
  Launch       :milestone, launch, 2020-01-24, 0d
  Freeze       :vert, freeze, 2020-01-20, 1d
  section Docs
  Write        :wr, 2020-01-08, 8d
  Review       :after wr, 2d
  click wr href "https://example.com/docs"
`

const wordBoxes = (picture: Mark.Picture): ReadonlyArray<Readonly<{ id: string; box: { x: number; y: number; width: number; height: number } }>> =>
  picture.marks.flatMap((mark) => {
    const words = mark.words
    if (words === undefined || words.width === 0) return []
    const outer = Mark.bounds(mark)
    const width = Math.min(outer.width, words.width)
    const height = Math.min(outer.height, words.height)
    const x = words.align === "start" ? outer.x : outer.x + (outer.width - width) / 2
    return [{ id: mark.id, box: { x, y: outer.y + (outer.height - height) / 2, width, height } }]
  })

describe("gantt draw", () => {
  const model = read(SAMPLE)
  const picture = Gantt.type.draw(model)
  const mark = (id: string): Mark.Mark => picture.marks.find((item) => item.id === id) as Mark.Mark

  it("draws every corpus example with no word on another and nothing off the picture", () => {
    corpus("gantt").forEach((text) => {
      const decoded = decode(text)
      if (Result.isFailure(decoded)) return
      const drawn = Gantt.type.draw(decoded.success)
      const boxes = wordBoxes(drawn)
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = (boxes[i] as (typeof boxes)[number]).box
          const b = (boxes[j] as (typeof boxes)[number]).box
          const overlap = a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5
          expect(overlap ? `${boxes[i]?.id} / ${boxes[j]?.id}` : "").toBe("")
        }
      }
      expect(Picture.problems(drawn).filter((problem) => problem.severity === "error" || problem.code === "off-picture")).toEqual([])
    })
  })

  it("gives each task, bar and label an id made from the task's id, or from its name where it has none", () => {
    const ids = picture.marks.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ["task:des", "task:des:label", "task:des:target", "task:launch", "task:Review", "vert:freeze", "vert:freeze:label", "axis", "grid", "title"]) expect(ids).toContain(id)
    expect(Gantt.type.draw(model).marks.map((item) => item.id)).toEqual(ids)
  })

  it("names a task with no id by its name, which a reorder keeps, and two tasks of one name apart", () => {
    const tasks = (text: string) => Gantt.type.draw(read(`gantt\n dateFormat YYYY-MM-DD\n section S\n${text}`)).marks.filter((item) => item.role === "task").map((item) => item.id)
    expect(tasks(" A :2020-01-01, 2d\n B :2020-01-02, 2d\n")).toEqual(["task:A", "task:B"])
    expect(tasks(" B :2020-01-02, 2d\n A :2020-01-01, 2d\n")).toEqual(["task:B", "task:A"])
    expect(tasks(" A :2020-01-01, 2d\n B :2020-01-02, 2d\n A :2020-01-03, 1d\n")).toEqual(["task:A", "task:B", "task:A#2"])
  })

  it("points each mark at its task", () => {
    expect(mark("task:code").of).toEqual(["sections", 0, "tasks", 1])
    expect(mark("task:wr").of).toEqual(["sections", 1, "tasks", 0])
    expect(mark("task:Review").of).toEqual(["sections", 1, "tasks", 1])
  })

  it("draws the kinds of task as what they are", () => {
    expect(["des", "code", "ship", "launch", "wr"].map((id) => mark(`task:${id}`).kind)).toEqual(["done", "active", "crit", "milestone", "normal"])
    expect(mark("task:launch").shape.type).toBe("path")
    expect(mark("task:ship").fill).toBe("series-4")
    expect(mark("task:code").style).toEqual({ "fill-opacity": "0.25" })
  })

  it("makes every task pressable at 24 pixels or more, and a task with a link carries it", () => {
    const targets = picture.marks.filter((item) => item.role === "task-target")
    expect(targets).toHaveLength(6)
    for (const target of targets) {
      const box = Mark.bounds(target)
      expect(box.width).toBeGreaterThanOrEqual(24)
      expect(box.height).toBeGreaterThanOrEqual(24)
      expect(target.press).toBe(true)
    }
    expect(mark("task:wr:target").link).toEqual({ href: "https://example.com/docs" })
    const box = Mark.bounds(mark("task:des:target"))
    expect(Picture.hit(picture, { x: box.x + 12, y: box.y + 12 })?.id).toBe("task:des:target")
  })

  it("puts bars where their dates are: longer tasks wider, later tasks to the right", () => {
    const bar = (id: string): Mark.Box => Mark.bounds(mark(`task:${id}`))
    expect(bar("code").x).toBeGreaterThan(bar("des").x)
    expect(bar("wr").width).toBeGreaterThan(bar("des").width * 0)
    expect(bar("code").x).toBeCloseTo(bar("des").x + bar("des").width, 0)
  })

  it("shades alternate sections, names them, and puts each task on its own row", () => {
    expect(picture.marks.filter((item) => item.role === "section-band").map((item) => item.fill)).toEqual(["frame-bg", "none"])
    expect(picture.marks.filter((item) => item.role === "section-label").map((item) => item.words?.lines[0]?.runs[0]?.text)).toEqual(["Build", "Docs"])
    const ys = ["des", "code", "ship", "launch", "wr", "Review"].map((id) => Mark.bounds(mark(`task:${id}`)).y)
    expect(new Set(ys).size).toBe(6)
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
  })

  it("marks the days it excludes, and draws no mark for them when none are", () => {
    expect(picture.marks.filter((item) => item.role === "excluded").length).toBeGreaterThan(0)
    const none = Gantt.type.draw(read(SAMPLE.replace("  excludes weekends\n", "")))
    expect(none.marks.some((item) => item.role === "excluded")).toBe(false)
  })

  it("draws the today marker only when the model has a today inside the chart, and not when it is off", () => {
    expect(picture.marks.some((item) => item.role === "today")).toBe(false)
    const withToday = Gantt.type.draw({ ...model, today: "2020-01-15" })
    expect(withToday.marks.some((item) => item.role === "today")).toBe(true)
    expect(withToday.marks.some((item) => item.role === "today-flag")).toBe(true)
    expect(Gantt.type.draw({ ...model, today: "2020-01-15", todayMarker: "off" }).marks.some((item) => item.role === "today")).toBe(false)
    expect(Gantt.type.draw({ ...model, today: "2021-01-15" }).marks.some((item) => item.role === "today")).toBe(false)
    const styled = Gantt.type.draw({ ...model, today: "2020-01-15", todayMarker: "stroke:red,stroke-width:5px,background:url(x)" })
    expect(styled.marks.find((item) => item.role === "today")?.style).toEqual({ stroke: "red", "stroke-width": "5px" })
    expect(styled.marks.some((item) => item.role === "today-flag")).toBe(false)
  })

  /**
   * Where a chart's marks of one role are, in days from the start of its task `a`. That task is one day long in
   * each chart here, so its bar is the ruler: a mark that starts at the bar's right edge starts on day 1.
   */
  const inDays = (text: string, role: string, today?: string): ReadonlyArray<readonly [from: number, to: number]> => {
    const drawn = Gantt.type.draw(today === undefined ? read(text) : { ...read(text), today })
    const ruler = drawn.marks.find((item) => item.id === "task:a")
    if (ruler === undefined) throw new Error("the chart has no task a")
    const day = Mark.bounds(ruler)
    const days = (x: number): number => Math.round(((x - day.x) / day.width) * 10) / 10
    return drawn.marks
      .filter((item) => item.role === role)
      .map((item): readonly [number, number] => {
        const box = Mark.bounds(item)
        return [days(box.x), days(box.x + box.width)]
      })
  }

  it("marks each run of days left out from the first one's first moment to the last one's last", () => {
    // Monday is 6 January 2020, so Saturday the 11th and Sunday the 12th are days 5 and 6, and one mark covers both.
    // Five days of work from the Monday run on to the next Monday, so the chart shows the whole weekend.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD\n excludes weekends\n Day :a, 2020-01-06, 1d\n Week :2020-01-06, 5d\n", "excluded")).toEqual([[5, 7]])
    // A Sunday left out by its name is marked as one left out with the weekends is.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD\n excludes sunday\n Day :a, 2020-01-06, 1d\n Week :2020-01-06, 7d\n", "excluded")).toEqual([[6, 7]])
    // Two dates with a day of work between them are two marks. Three days of work from the 6th skip the 7th and the
    // 9th and end as the 11th begins.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD\n excludes 2020-01-07, 2020-01-09\n Day :a, 2020-01-06, 1d\n Work :2020-01-06, 3d\n", "excluded")).toEqual([[1, 2], [3, 4]])
  })

  it("marks a day left out from midnight to midnight where the chart's tasks start at noon, and as far as the chart goes", () => {
    // The 8th begins a day and a half after noon on the 6th. Two days of work from that noon skip it and end at
    // noon on the 9th, so the whole of the 8th is on the chart.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD HH:mm\n excludes 2020-01-08\n Day :a, 2020-01-06 12:00, 1d\n Work :2020-01-06 12:00, 2d\n", "excluded")).toEqual([[1.5, 2.5]])
    // A task of no length at noon on the 8th ends the chart there, and the mark stops with it.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD HH:mm\n excludes 2020-01-08\n Day :a, 2020-01-06 12:00, 1d\n Moment :2020-01-08 12:00, 0d\n", "excluded")).toEqual([[1.5, 2]])
  })

  it("marks no day left out in a chart of six years or more, as Pele marks none", () => {
    // Pele marks the days left out only where six years after the chart's first moment is later than its last.
    const until = (end: string): string => `gantt\n dateFormat YYYY-MM-DD\n excludes 2020-01-08\n Day :a, 2020-01-06, 1d\n Long :2020-01-06, ${end}\n`
    expect(inDays(until("2025-07-01"), "excluded")).toHaveLength(1)
    expect(inDays(until("2026-01-05"), "excluded")).toHaveLength(1)
    expect(inDays(until("2026-01-06"), "excluded")).toHaveLength(0)
  })

  it("draws today's line at today's first moment on the chart's scale", () => {
    // The 8th begins two days after the 6th does.
    expect(inDays("gantt\n dateFormat YYYY-MM-DD\n Day :a, 2020-01-06, 1d\n Work :2020-01-06, 4d\n", "today", "2020-01-08")).toEqual([[2, 2]])
  })

  it("packs tasks into the first free row of their section when compact", () => {
    const text = "gantt\n dateFormat YYYY-MM-DD\n section S\n A :a, 2020-01-01, 3d\n B :b, 2020-01-02, 3d\n C :c, 2020-01-05, 2d\n"
    const loose = Gantt.type.draw(read(text))
    const packed = Gantt.type.draw({ ...read(text), options: { compact: true } })
    const row = (drawn: Mark.Picture, id: string): number => Mark.bounds(drawn.marks.find((item) => item.id === `task:${id}`) as Mark.Mark).y
    expect(new Set(["a", "b", "c"].map((id) => row(loose, id))).size).toBe(3)
    expect(row(packed, "c")).toBe(row(packed, "a"))
    expect(row(packed, "b")).toBeGreaterThan(row(packed, "a"))
    expect(packed.height).toBeLessThan(loose.height)
  })

  it("puts the axis on top as well when asked, and uses the room it has", () => {
    const top = Gantt.type.draw({ ...model, topAxis: true })
    expect(top.marks.filter((item) => item.role === "tick-label").length).toBeGreaterThan(picture.marks.filter((item) => item.role === "tick-label").length)
    const narrow = Gantt.type.draw(model, { room: 400 })
    expect(narrow.width).toBeLessThan(picture.width)
    expect(Picture.problems(narrow).filter((problem) => problem.severity === "error")).toEqual([])
  })

  it("writes a task that waits on nothing at the left of its row, unscheduled", () => {
    const drawn = Gantt.type.draw(read("gantt\n dateFormat YYYY-MM-DD\n A :soon, 2d\n B :2020-01-01, 2d\n"))
    const label = drawn.marks.find((item) => item.id === "task:A:label")
    expect(label?.kind).toBe("unscheduled")
    expect(drawn.marks.some((item) => item.id === "task:A")).toBe(false)
  })

  it("draws a chart with no dated task as its title alone, and an empty one too", () => {
    const only = Gantt.type.draw({ title: "Empty", sections: [] })
    expect(only.marks.map((item) => item.role)).toEqual(["title"])
    expect(Gantt.type.draw({ sections: [] }).marks).toEqual([])
  })

  it("keeps the first line of a long name and the whole of a section name", () => {
    const drawn = Gantt.type.draw(read("gantt\n dateFormat YYYY-MM-DD\n section A very long section name that wraps onto lines\n One<br/>two :a, 2020-01-01, 20d\n"))
    expect(drawn.marks.find((item) => item.id === "task:a:label")?.words?.lines).toHaveLength(1)
    expect(drawn.marks.find((item) => item.role === "section-label")?.words?.lines.length).toBeGreaterThan(1)
  })

  it("names tones, not colours, and writes to SVG", () => {
    for (const item of picture.marks) {
      for (const tone of [item.fill, item.stroke, item.ink]) {
        if (tone !== undefined && tone !== "none") expect(tone).toMatch(/^(series-\d+|fg|muted|bg|raised|line|line-faint|frame-bg|frame-line)$/)
      }
    }
    expect(Svg.render(picture)).toContain("Design")
  })
})

// ---------------------------------------------------------------------------------------------- describe

describe("gantt describe", () => {
  it("says the plan with its dates, tags and what each task waits on", () => {
    const text = Gantt.type.describe(read(SAMPLE))
    expect(text).toContain("# Plan")
    expect(text).toContain("A plan of 7 tasks in 2 sections, from 2020-01-06 to ")
    expect(text).toContain("Days left out of the work: weekends.")
    expect(text).toContain("## Build")
    expect(text).toContain("- Design: 2020-01-06 to 2020-01-10 (done)")
    expect(text).toContain("- Code: 2020-01-10 to ")
    expect(text).toContain(", after des (active)")
    expect(text).toContain("(milestone)")
    expect(text).toContain("(marker)")
    expect(text).toContain("(critical)")
  })

  it("says no date for a task that has none", () => {
    const text = Gantt.type.describe(read("gantt\n dateFormat YYYY-MM-DD\n A :soon, 1d\n B :2020-01-01, 1d\n"))
    expect(text).toContain("- A: no dates, 1 day")
  })
})

// ---------------------------------------------------------------------------------------------- registry and Schema

describe("gantt registry", () => {
  it("is registered by name, with its Schema", () => {
    expect(typeOf("gantt").type).toBe(Gantt.type)
    expect(typeOf("gantt").Model).toBe(Gantt.Model)
  })

  it("decodes its model through the Schema and back", () => {
    const model = read(SAMPLE)
    const encoded = Schema.encodeUnknownSync(Gantt.Model)(model)
    expect(Schema.decodeUnknownSync(Gantt.Model)(encoded)).toEqual(model)
    expect(Result.isFailure(Schema.decodeUnknownResult(Gantt.Model)({ sections: [{ tasks: [{ name: "a" }] }] }))).toBe(true)
  })

  it("is drawn through Type.render, which refuses a chart with an error", () => {
    expect(Result.isSuccess(Type.render(Gantt.type, read(SAMPLE)))).toBe(true)
    expect(Result.isFailure(Type.render(Gantt.type, read("gantt\n dateFormat YYYY-MM-DD\n A :soon, 1d\n")))).toBe(true)
  })
})
