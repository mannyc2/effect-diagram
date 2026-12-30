/**
 * When a Gantt chart's tasks start and end (`plan`), and what its check says of them. The dates are worked out by hand:
 * 1 January 2024 is a Monday, so 5 January is a Friday and 6 and 7 January are a weekend.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Gantt, plan, resolve, timeSpan } from "@effect-diagram/types/types/gantt"
import { describe as said } from "@effect-diagram/types/types/gantt/draw"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as String from "effect/String"

type Task = Gantt["tasks"][number]

const time = (t: number | undefined) =>
  t === undefined ? undefined : String.slice(DateTime.formatIso(DateTime.makeUnsafe(t)), 0, 16)
/** A time without its hours when they are midnight's. */
const day = (t: number | undefined) => String.replace(time(t) ?? "none", "T00:00", "")
const spans = (model: Gantt) => Array.map(plan(model).tasks, (t) => [day(t.start), day(t.end)])
const task = (name: string, rest: Partial<Task>): Task => ({ id: name, name, ...rest })

describe("where a Gantt task without a start of its own starts", () => {
  const cases: ReadonlyArray<readonly [string, Gantt, ReadonlyArray<ReadonlyArray<string>>]> = [
    ["the first, on the chart's today", {
      today: "2024-05-06",
      tasks: [task("a", { duration: "2d" }), task("b", { start: "2024-01-01", duration: "1d" })]
    }, [["2024-05-06", "2024-05-08"], ["2024-01-01", "2024-01-02"]]],
    ["the first, on the earliest start written, with no today", {
      tasks: [
        task("a", { duration: "2d" }),
        task("b", { start: "2024-03-10", duration: "1d" }),
        task("c", { start: "2024-03-05", duration: "1d" }),
        task("d", { start: "2024-03-07", duration: "1d" })
      ]
    }, [
      ["2024-03-05", "2024-03-07"],
      ["2024-03-10", "2024-03-11"],
      ["2024-03-05", "2024-03-06"],
      ["2024-03-07", "2024-03-08"]
    ]],
    ["the first, past a start that an after overrules", {
      tasks: [
        task("a", { duration: "2d" }),
        task("b", { start: "2020-01-01", after: ["c"], duration: "1d" }),
        task("c", { start: "2024-03-05", duration: "1d" })
      ]
    }, [["2024-03-05", "2024-03-07"], ["2024-03-06", "2024-03-07"], ["2024-03-05", "2024-03-06"]]],
    ["the first, at the epoch where no date is written", {
      tasks: [task("a", { duration: "2d" })]
    }, [["1970-01-01", "1970-01-03"]]],
    ["the next, where the one before ends, in another section too", {
      sections: [{ id: "s", name: "S" }],
      tasks: [task("a", { start: "2024-01-01", duration: "3d" }), task("b", { section: "s", duration: "1d" })]
    }, [["2024-01-01", "2024-01-04"], ["2024-01-04", "2024-01-05"]]],
    ["one after no task, as one with no after", {
      tasks: [task("a", { start: "2024-01-01", duration: "3d" }), task("b", { after: [], until: [], duration: "1d" })]
    }, [["2024-01-01", "2024-01-04"], ["2024-01-04", "2024-01-05"]]],
    ["one after a name of no task, on the chart's today", {
      today: "2024-02-01",
      tasks: [task("a", { start: "2024-01-01", duration: "3d" }), task("b", { after: ["nobody"], duration: "1d" })]
    }, [["2024-01-01", "2024-01-04"], ["2024-02-01", "2024-02-02"]]],
    ["one after a name of no task and another, after that other", {
      today: "2024-02-01",
      tasks: [task("a", { start: "2024-01-01", duration: "3d" }), task("b", { after: ["nobody", "a"], duration: "1d" })]
    }, [["2024-01-01", "2024-01-04"], ["2024-01-04", "2024-01-05"]]]
  ]
  for (const [name, model, expected] of cases) {
    it(`starts ${name}`, () => {
      expect(spans(model)).toEqual(expected)
    })
  }

  const three = [
    task("a", { start: "2024-01-08", duration: "1d" }),
    task("b", { start: "2024-01-03", duration: "9d" }),
    task("c", { start: "2024-01-05", duration: "2d" })
  ]
  it("starts a task after the last end of those named, wherever it stands", () => {
    // a ends on the 9th, b on the 12th and c on the 7th.
    for (const after of [["a", "b", "c"], ["b", "a", "c"], ["a", "c", "b"]]) {
      expect(spans({ tasks: [...three, task("d", { after, duration: "1d" })] })[3], Array.join(after, " "))
        .toEqual(["2024-01-12", "2024-01-13"])
    }
  })

  it("ends a task at the first start of those named, wherever it stands", () => {
    for (const until of [["a", "b", "c"], ["b", "a", "c"], ["a", "c", "b"]]) {
      expect(spans({ tasks: [...three, task("d", { start: "2024-01-01", until })] })[3], Array.join(until, " "))
        .toEqual(["2024-01-01", "2024-01-03"])
    }
  })

  /** `n` tasks, each after the one written after it, the last on 1 January. */
  const chain = (n: number): Gantt => ({
    tasks: Array.makeBy(
      n,
      (i) =>
        task(`t${i}`, i === n - 1 ? { start: "2024-01-01", duration: "1d" } : { after: [`t${i + 1}`], duration: "1d" })
    )
  })
  it("follows eleven tasks written backwards", () => {
    expect(spans(chain(11))[0]).toEqual(["2024-01-11", "2024-01-12"])
    expect(plan(chain(11)).problems).toEqual([])
  })

  it("leaves the first of twelve tasks written backwards unscheduled, and says so", () => {
    const { problems } = plan(chain(12))
    expect(spans(chain(12)).slice(0, 2)).toEqual([["none", "none"], ["2024-01-11", "2024-01-12"]])
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["gantt/never-starts", "/tasks/t0"]])
  })
})

describe("how long a Gantt task's duration is", () => {
  const lengths: ReadonlyArray<readonly [duration: string, start: string, end: string]> = [
    ["1500ms", "2024-01-31T00:00:00", "2024-01-31T00:00:01.500Z"],
    ["90s", "2024-01-31T00:00:00", "2024-01-31T00:01:30.000Z"],
    ["90m", "2024-01-31T23:00:00", "2024-02-01T00:30:00.000Z"],
    ["1.5h", "2024-01-31T00:00:00", "2024-01-31T01:30:00.000Z"],
    ["3d", "2024-02-27T06:00:00", "2024-03-01T06:00:00.000Z"],
    ["1.4d", "2024-01-31T00:00:00", "2024-02-01T00:00:00.000Z"],
    ["2w", "2024-01-31T00:00:00", "2024-02-14T00:00:00.000Z"],
    // 10.5 days are 11.
    ["1.5w", "2024-01-31T00:00:00", "2024-02-11T00:00:00.000Z"],
    ["13M", "2024-01-31T00:00:00", "2025-02-28T00:00:00.000Z"],
    ["1y", "2024-02-29T00:00:00", "2025-02-28T00:00:00.000Z"],
    ["0d", "2024-01-31T00:00:00", "2024-01-31T00:00:00.000Z"],
    // Past the last day a date holds, a task ends where it starts.
    ["999999999d", "2024-01-31T00:00:00", "2024-01-31T00:00:00.000Z"]
  ]
  for (const [duration, start, end] of lengths) {
    it(`adds ${duration} to ${start}`, () => {
      const [planned] = plan({ dateFormat: "YYYY-MM-DDTHH:mm:ss", tasks: [task("a", { start, duration })] }).tasks
      expect(DateTime.formatIso(DateTime.makeUnsafe(planned?.end ?? NaN))).toBe(end)
    })
  }

  it("counts the whole day an end date names where the chart says so, and no day more of a duration", () => {
    const tasks = [
      task("a", { start: "2024-01-01", end: "2024-01-03" }),
      task("b", { start: "2024-01-01", duration: "2d" }),
      task("c", { start: "2024-01-01", until: ["d"] }),
      task("d", { start: "2024-01-09", end: "2024-01-09" })
    ]
    const ends = (inclusiveEndDates?: boolean) =>
      Array.map(spans(inclusiveEndDates === undefined ? { tasks } : { tasks, inclusiveEndDates }), ([, end]) => end)
    expect(ends(true)).toEqual(["2024-01-04", "2024-01-03", "2024-01-09", "2024-01-10"])
    expect(ends(false)).toEqual(["2024-01-03", "2024-01-03", "2024-01-09", "2024-01-09"])
    expect(ends()).toEqual(ends(false))
  })
})

describe("the days a Gantt chart leaves out", () => {
  type Case = readonly [
    name: string,
    model: Omit<Gantt, "tasks">,
    start: string,
    duration: string,
    end: string,
    shown: string
  ]
  const cases: ReadonlyArray<Case> = [
    ["a weekend after a Friday", { excludes: ["weekends"] }, "2024-01-05", "1d", "2024-01-08", "2024-01-06"],
    ["a weekend in the middle", { excludes: ["weekends"] }, "2024-01-04", "3d", "2024-01-09", "2024-01-09"],
    [
      "a weekend from Friday",
      { excludes: ["weekends"], weekend: "friday" },
      "2024-01-04",
      "1d",
      "2024-01-07",
      "2024-01-05"
    ],
    [
      "no Friday where the weekend starts on Saturday",
      { excludes: ["weekends"], weekend: "saturday" },
      "2024-01-04",
      "1d",
      "2024-01-05",
      "2024-01-05"
    ],
    ["a weekday by its name", { excludes: ["tuesday"] }, "2024-01-01", "1d", "2024-01-03", "2024-01-02"],
    ["a Sunday by its name, in capitals", { excludes: [" SUNDAY "] }, "2024-01-06", "1d", "2024-01-08", "2024-01-07"],
    ["the last day by its date", { excludes: ["2024-01-03"] }, "2024-01-01", "2d", "2024-01-04", "2024-01-03"],
    ["a day in the middle by its date", { excludes: ["2024-01-03"] }, "2024-01-01", "3d", "2024-01-05", "2024-01-05"],
    [
      "two days by their dates",
      { excludes: ["2024-01-03", "2024-01-05"] },
      "2024-01-01",
      "3d",
      "2024-01-06",
      "2024-01-05"
    ],
    ["not the day a task starts on", { excludes: ["2024-01-01"] }, "2024-01-01", "1d", "2024-01-02", "2024-01-02"],
    [
      "not a weekend's day the chart includes by its date",
      { excludes: ["weekends"], includes: ["2024-01-06"] },
      "2024-01-05",
      "1d",
      "2024-01-06",
      "2024-01-06"
    ],
    [
      "not a day the chart includes by its name",
      { excludes: ["weekends"], includes: ["Sunday"] },
      "2024-01-05",
      "1d",
      "2024-01-07",
      "2024-01-06"
    ],
    [
      "a weekend though the includes say weekends, a word for excludes alone",
      { excludes: ["weekends"], includes: ["weekends"] },
      "2024-01-05",
      "1d",
      "2024-01-08",
      "2024-01-06"
    ],
    ["a weekend before 1970", { excludes: ["weekends"] }, "1969-12-26", "1d", "1969-12-29", "1969-12-27"]
  ]
  for (const [name, model, start, duration, end, shown] of cases) {
    it(`leaves out ${name}`, () => {
      const [planned] = plan({ ...model, tasks: [task("a", { start, duration })] }).tasks
      expect([day(planned?.end), day(planned?.shownEnd)]).toEqual([end, shown])
    })
  }

  const formats: ReadonlyArray<readonly [dateFormat: string, start: string, excluded: string]> = [
    ["DD/MM/YYYY", "01/01/2024", "03/01/2024"],
    ["DD/MM/YYYY", "01/01/2024", "2024-01-03"],
    ["D.M.YYYY", "1.1.2024", "3.1.2024"],
    ["D MMM YYYY", "1 Jan 2024", "3 JAN 2024"],
    ["D MMM YYYY", "1 Jan 2024", "2024-01-03"],
    ["Do MMMM YYYY", "1st January 2024", "3rd january 2024"]
  ]
  for (const [dateFormat, start, excluded] of formats) {
    it(`leaves out ${excluded} of a chart whose dates are ${dateFormat}`, () => {
      const out = (duration: string) =>
        plan({ dateFormat, excludes: [excluded], tasks: [task("a", { start, duration })] })
      expect([day(out("1d").tasks[0]?.end), day(out("2d").tasks[0]?.end)]).toEqual(["2024-01-02", "2024-01-04"])
    })
  }

  it("leaves a day out at any hour of it", () => {
    const { tasks } = plan({
      dateFormat: "YYYY-MM-DD HH:mm",
      excludes: ["2024-01-03"],
      tasks: [task("a", { start: "2024-01-01 23:30", duration: "2d" })]
    })
    expect(time(tasks[0]?.end)).toBe("2024-01-04T23:30")
  })

  it("leaves out no day where the list of them is empty, and has no other end to show", () => {
    const { tasks } = plan({ excludes: [], tasks: [task("a", { start: "2024-01-05", duration: "1d" })] })
    expect([day(tasks[0]?.end), tasks[0]?.shownEnd]).toEqual(["2024-01-06", undefined])
  })

  it("starts the next task where the days left out pushed the end to", () => {
    expect(spans({
      excludes: ["weekends"],
      tasks: [task("a", { start: "2024-01-05", duration: "1d" }), task("b", { duration: "1d" })]
    })).toEqual([["2024-01-05", "2024-01-08"], ["2024-01-08", "2024-01-09"]])
  })
})

describe("a Gantt chart that takes too much work", () => {
  const codes = (model: Gantt) => Array.map(plan(model).problems, (p) => [p.code, p.at])

  it("is scheduled up to two million days, and past them said to be too much", () => {
    // 5,000 years are 1.8 million days, 6,000 are 2.2 million.
    const long = (duration: string): Gantt => ({
      excludes: ["2024-01-03"],
      tasks: [task("a", { start: "2024-01-01", duration })]
    })
    expect([codes(long("5000y")), codes(long("6000y"))]).toEqual([[], [["gantt/too-much-work", "/tasks"]]])
  })

  it("leaves the tasks unscheduled where the dates alone are too long to read", () => {
    const model = { tasks: [task("a", { start: `2024-01-01${String.repeat(" ", 2_000_000)}`, duration: "1d" })] }
    expect(codes(model)).toEqual([["gantt/too-much-work", "/tasks"], ["gantt/never-starts", "/tasks/a"]])
    expect(spans(model)).toEqual([["none", "none"]])
  })
})

describe("what checking a Gantt chart says", () => {
  const at = { start: "2024-01-05", duration: "1d" }
  const fix = (op: string, path: string, value?: string) =>
    expect.objectContaining(value === undefined ? { op, path } : { op, path, value })
  const cases: ReadonlyArray<
    readonly [string, Gantt, ReadonlyArray<readonly [code: string, at: string, fix?: unknown]>]
  > = [
    ["a sound chart", { tasks: [task("a", at)] }, []],
    ["no tasks", { tasks: [] }, [["gantt/no-tasks", "/tasks"]]],
    ["no name", { tasks: [{ ...at, name: "" }] }, [["gantt/no-name", "/tasks/#0/name"]]],
    ["a name of spaces", { tasks: [task("a", at), { ...at, name: "  " }] }, [["gantt/no-name", "/tasks/#1/name"]]],
    ["no end", { tasks: [task("a", { start: "2024-01-05" })] }, [
      ["gantt/no-end", "/tasks/a", fix("add", "/tasks/a/duration", "1d")]
    ]],
    ["an end before the start", { tasks: [task("a", { start: "2024-01-05", end: "2024-01-04" })] }, [
      ["gantt/backwards", "/tasks/a"]
    ]],
    ["an end at the start", { tasks: [task("a", { start: "2024-01-05", end: "2024-01-05" })] }, []],
    ["a line that is a milestone", { tasks: [task("a", { ...at, vert: true, milestone: true })] }, [
      ["gantt/vert-milestone", "/tasks/a"]
    ]],
    ["a line, and a milestone beside it", {
      tasks: [task("a", { ...at, vert: true }), task("b", { ...at, milestone: true })]
    }, []],
    ["both a start and an after", { tasks: [task("a", at), task("b", { ...at, after: ["a"] })] }, [
      ["lossy", "/tasks/b/start", fix("remove", "/tasks/b/start")]
    ]],
    ["a today of another format", { today: "5 May", tasks: [task("a", at)] }, [["gantt/date", "/today"]]],
    ["every day left out", {
      excludes: ["monday", "tuesday", "wednesday", "thursday", "friday", "weekends"],
      tasks: [task("a", at)]
    }, [["gantt/excluded-always", "/tasks/a", fix("remove", "/excludes")]]],
    ["a tick interval of words", { tickInterval: "weekly", tasks: [task("a", at)] }, [
      ["gantt/tick-interval", "/tickInterval", fix("remove", "/tickInterval")]
    ]]
  ]
  for (const [name, model, expected] of cases) {
    it(`says ${expected.length === 0 ? "nothing of" : `${expected[0]?.[0]} of`} ${name}`, () => {
      expect(Array.map(Diagram.problems(Gantt, model), (p) => [p.code, p.at, p.severity, p.fix?.[0]])).toEqual(
        Array.map(expected, ([code, at, fix]) => [code, at, code === "lossy" ? "info" : "warning", fix])
      )
    })
  }

  it("takes a count and a unit as a tick interval, and nothing else", () => {
    const takes = (tickInterval: string) =>
      Diagram.problems(Gantt, { tickInterval, tasks: [task("a", at)] }).length === 0
    const good = ["1millisecond", "30second", "15minute", "6hour", "2day", "1week", "12month"]
    const bad = ["0day", "01day", "1 day", "2days", "day", "1year", "-1day", "1.5day"]
    expect([Array.filter(good, takes), Array.filter(bad, takes)]).toEqual([good, []])
  })

  it("says why a task is never scheduled: what it waits on, what it ends at, or its own start", () => {
    const { problems } = plan({
      tasks: [
        task("loop", { after: ["loop"], duration: "1d" }),
        task("waits", { after: ["loop"], until: ["loop"] }),
        task("ends", { start: "2024-01-01", until: ["loop"] }),
        task("late", { after: ["ok"], until: ["loop"] }),
        task("ok", { start: "2024-01-01", duration: "1d" }),
        task("bad", { start: "soon", duration: "1d" })
      ]
    })
    const why = Array.map(Array.filter(problems, (p) => p.code === "gantt/never-starts"), (p) => p.message)
    expect(why).toEqual([
      "task loop waits on a task that never ends; it is drawn unscheduled",
      "task waits waits on a task that never ends; it is drawn unscheduled",
      "task ends ends at a task that never starts; it is drawn unscheduled",
      "task late ends at a task that never starts; it is drawn unscheduled",
      "task bad has no start; it is drawn unscheduled"
    ])
  })
})

describe("what a Gantt chart is as a whole", () => {
  const jan = (n: number) => Date.UTC(2024, 0, n)

  it("spans its first start to its last end, whichever tasks have them", () => {
    const tasks = [
      task("a", { start: "2024-01-05", duration: "20d" }),
      task("b", { start: "2024-01-03", duration: "1d" }),
      task("c", { start: "2024-01-09", duration: "1d" })
    ]
    expect(timeSpan({ tasks })).toEqual([jan(3), jan(25)])
  })

  it("spans a day where its tasks take no time, and nothing where none is scheduled", () => {
    expect(timeSpan({ tasks: [task("a", { start: "2024-01-05", duration: "0d" })] })).toEqual([jan(5), jan(6)])
    expect(timeSpan({ tasks: [] })).toBe(undefined)
  })

  it("shares one time axis with its siblings, or keeps its own", () => {
    const one: Gantt = { tasks: [task("a", { start: "2024-01-05", duration: "2d" })] }
    const other: Gantt = { tasks: [task("b", { start: "2024-01-02", duration: "1d" })] }
    expect(Array.map(resolve([one, other]), (c) => c.domain)).toEqual([[jan(2), jan(7)], [jan(2), jan(7)]])
    expect(resolve([one, other], { scale: { x: "independent" } })).toEqual([one, other])
    expect(Array.map(resolve([one, other], { scale: { x: "shared" } }), (c) => c.domain?.[1])).toEqual([jan(7), jan(7)])
  })

  it("says its title, its tasks with their days, its sections and its span", () => {
    expect(said({
      title: "Plan",
      sections: [{ id: "s", name: "S" }],
      tasks: [
        task("Draw", { start: "2024-01-05", duration: "2d" }),
        task("Wait", { after: ["Wait"], duration: "1d" }),
        task("Cut", { start: "2024-01-02", duration: "1d" })
      ]
    })).toBe(
      "Plan: a Gantt chart of 3 tasks in 1 section, from 2024-01-02 to 2024-01-07: Draw 2024-01-05; Wait (no date); "
        + "Cut 2024-01-02."
    )
    expect(said({ tasks: [task("Wait", { after: ["Wait"], duration: "1d" })] })).toBe(
      "A Gantt chart of 1 task: Wait (no date)."
    )
  })
})
