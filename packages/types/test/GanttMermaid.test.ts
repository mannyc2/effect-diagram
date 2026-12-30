/** A Gantt chart as Mermaid writes it: each statement, each mistake at its place, the config, and the text a model gives. */
import { Gantt } from "@effect-diagram/types/types/gantt"
import { mermaid } from "@effect-diagram/types/types/gantt/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Gantt, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

describe("a line of a Mermaid gantt", () => {
  const settings: ReadonlyArray<readonly [line: string, model: Omit<Gantt, "tasks">]> = [
    ["dateFormat DD/MM/YYYY", { dateFormat: "DD/MM/YYYY" }],
    ["axisFormat %d %b", { axisFormat: "%d %b" }],
    ["tickInterval 2week", { tickInterval: "2week" }],
    ["todayMarker stroke-width:5px", { todayMarker: "stroke-width:5px" }],
    ["weekday Monday", { weekday: "monday" }],
    ["weekend FRIDAY", { weekend: "friday" }],
    ["includes 2024-01-06, Monday 2024-01-06", { includes: ["2024-01-06", "monday"] }],
    ["excludes weekends", { excludes: ["weekends"] }],
    ["excludes monday\n  excludes sunday monday", { excludes: ["monday", "sunday"] }],
    ["inclusiveEndDates", { inclusiveEndDates: true }],
    ["topAxis", { topAxis: true }],
    ["title The plan", { title: "The plan" }],
    ["title: The plan", { title: "The plan" }],
    ["accTitle: The plan", { title: "The plan" }],
    ["accDescr: What it is", { description: "What it is" }],
    ["accDescr {\n    One\n    Two\n  }", { description: "One\nTwo" }],
    ["section One two", { sections: [{ id: "One-two", name: "One two" }] }],
    ["section A\n  section A", { sections: [{ id: "A", name: "A" }, { id: "A-2", name: "A" }] }]
  ]
  for (const [line, model] of settings) {
    it(`reads ${line}`, () => {
      expect(read(`gantt\n  ${line}`)).toEqual({ model: { ...model, tasks: [] }, problems: [] })
    })
  }

  const one = { name: "Draw", start: "2024-01-05", duration: "3d" }
  const tasks: ReadonlyArray<readonly [line: string, task: Gantt["tasks"][number]]> = [
    ["Draw :3d", { name: "Draw", duration: "3d" }],
    ["Draw :2024-01-09", { name: "Draw", end: "2024-01-09" }],
    ["Draw :2024-01-05, 3d", one],
    ["Draw : 2024-01-05 ,3d", one],
    ["Draw it all :2024-01-05, 3d", { ...one, name: "Draw it all" }],
    ["Draw :a1, 2024-01-05, 3d", { id: "a1", ...one }],
    ["Draw :2024-01-05, 3d # a note, and more", one],
    ["Draw :2024-01-05, 3d; and more", one],
    ["Draw :1.5w", { name: "Draw", duration: "1.5w" }],
    ["Draw :20ms", { name: "Draw", duration: "20ms" }],
    ["Draw :1.w", { name: "Draw", end: "1.w" }],
    ["Draw :active, 2024-01-05, 3d", { ...one, active: true }],
    ["Draw :done, 2024-01-05, 3d", { ...one, done: true }],
    ["Draw :crit, 2024-01-05, 3d", { ...one, crit: true }],
    ["Draw :milestone, 2024-01-05, 3d", { ...one, milestone: true }],
    ["Draw :vert, 2024-01-05, 3d", { ...one, vert: true }],
    ["Draw :done, crit, active, a1, 2024-01-05, 3d", { id: "a1", ...one, active: true, crit: true, done: true }],
    // A tag's name after the tags is a start as any other word.
    ["Draw :a1, crit, 3d", { id: "a1", ...one, start: "crit" }]
  ]
  for (const [line, task] of tasks) {
    it(`reads the task ${line}`, () => {
      expect(read(`gantt\n  ${line}`)).toEqual({ model: { tasks: [task] }, problems: [] })
    })
  }

  const three = "gantt\n  A :a, 2024-01-01, 1d\n  B :b, 2024-01-02, 1d\n  "
  const refs: ReadonlyArray<readonly [line: string, task: Gantt["tasks"][number]]> = [
    ["C :after a, 3d", { name: "C", after: ["a"], duration: "3d" }],
    ["C :c, after b a, 3d", { id: "c", name: "C", after: ["b", "a"], duration: "3d" }],
    ["C :c, 2023-12-30, until b a", { id: "c", name: "C", start: "2023-12-30", until: ["b", "a"] }],
    ["C :until a", { name: "C", until: ["a"] }],
    ["C :after a, until b", { name: "C", after: ["a"], until: ["b"] }]
  ]
  for (const [line, task] of refs) {
    it(`reads the task ${line}`, () => {
      const { model, problems } = read(`${three}${line}`)
      expect([model?.tasks[2], problems]).toEqual([task, []])
    })
  }

  it("holds each task in the section above it, and none before the first", () => {
    const { model } = read("gantt\n  A :1d\n  section One\n  B :1d\n  C :1d\n  section Two\n  D :1d")
    expect(Array.map(model?.tasks ?? [], (t) => [t.name, t.section])).toEqual([
      ["A", undefined],
      ["B", "One"],
      ["C", "One"],
      ["D", "Two"]
    ])
  })

  it("reads over comments and empty lines, and a text that ends in a line's middle", () => {
    const { model, problems } = read("%% first\ngantt\n\n  %% a comment\n  A :1d\n\n    %% another\n  B :2d")
    expect([Array.map(model?.tasks ?? [], (t) => [t.name, t.duration]), problems]).toEqual([
      [["A", "1d"], ["B", "2d"]],
      []
    ])
  })

  it("gives the tasks a click names their links and calls, also those the line stands before", () => {
    const { model, problems } = read(
      "gantt\n  click a,b href \"https://x.test\" _blank\n  click b call go(1, 2)\n  A :a, 2024-01-01, 1d\n  B :b, 2024-01-02, 1d"
    )
    expect(Array.map(model?.tasks ?? [], (t) => [t.id, t.link, t.call])).toEqual([
      ["a", "https://x.test", undefined],
      ["b", "https://x.test", "go(1, 2)"]
    ])
    expect(problems).toEqual([])
  })

  it("links a data or script address nowhere", () => {
    const link = (href: string) => read(`gantt\n  A :a, 2024-01-01, 1d\n  click a href "${href}"`).model?.tasks[0]?.link
    expect(Array.map(["DATA:text/html,x", " vbscript:x", "javascript:x", "/data:x"], link)).toEqual([
      "about:blank",
      "about:blank",
      "about:blank",
      "/data:x"
    ])
  })

  it("names the tasks without an id by their number among those, one with that id before them", () => {
    const { model } = read(
      "gantt\n  A :1d\n  Own :own, 2024-01-01, 1d\n  B :1d\n  C :task1, 2024-01-01, 1d\n  D :after task2 task1, 1d"
    )
    // B is the second with no id. C is called task1, so A keeps none.
    expect(Array.map(model?.tasks ?? [], (t) => t.id)).toEqual([undefined, "own", "task2", "task1", undefined])
  })
})

describe("a wrong line of a Mermaid gantt", () => {
  const cases: ReadonlyArray<readonly [line: string, code: string, severity: string, says: string]> = [
    ["Draw :", "syntax", "error", "task \"Draw\" needs an end or a duration after the colon"],
    ["Draw :active, crit", "syntax", "error", "task \"Draw\" needs an end or a duration after the colon"],
    ["Draw :a, b, c, d", "syntax", "error", "task \"Draw\" has 4 fields; it takes an id, a start, and an end"],
    ["weekday someday", "syntax", "error", "the weekday is monday, tuesday"],
    ["weekend sunday", "syntax", "error", "the weekend is friday, saturday: sunday"],
    ["no colon here", "syntax", "error", "does not read: no colon here"],
    ["click nobody href \"x\"", "unsupported", "warning", "click names no task nobody"],
    ["click next to it", "lossy", "info", "the click on next is neither href nor call"]
  ]
  for (const [line, code, severity, says] of cases) {
    it(`says ${code} of ${line} at its place, and reads the lines round it`, () => {
      const { model, problems } = read(`gantt\n  First :1d\n    ${line}\n  Next :next, 2024-01-01, 1d`)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span])).toEqual([
        [code, severity, { line: 3, column: 5, endLine: 3, endColumn: 5 + line.length }]
      ])
      expect(problems[0]?.message).toContain(says)
      // A text with an error gives no model; one with less keeps both tasks.
      expect(model?.tasks.length).toBe(severity === "error" ? undefined : 2)
    })
  }

  it("takes three fields after the tags, and says a fourth", () => {
    expect(read("gantt\n  A :done, crit, a, 2024-01-01, 1d").problems).toEqual([])
    expect(Array.map(read("gantt\n  A :done, crit, a, 2024-01-01, 1d, 2d").problems, (p) => p.code)).toEqual(["syntax"])
  })
})

describe("a Mermaid gantt's config", () => {
  const cases: ReadonlyArray<readonly [name: string, config: string, line: string, model: Omit<Gantt, "tasks">]> = [
    ["compact rows", "displayMode: compact", "", { compact: true }],
    ["the axis's format", "axisFormat: '%d'", "", { axisFormat: "%d" }],
    ["an axis format under a line's", "axisFormat: '%d'", "axisFormat %m", { axisFormat: "%m" }],
    ["the ticks", "tickInterval: 1week", "", { tickInterval: "1week" }],
    ["the weekday", "weekday: tuesday", "", { weekday: "tuesday" }],
    ["the axis at the foot", "topAxis: true", "", { topAxis: true }],
    ["the room between bars", "barGap: 7", "", { layout: { spacing: { node: 7 } } }],
    ["a bar's height", "barHeight: 31", "", {
      layout: { rules: [{ _tag: "Size", targets: { collection: "tasks" }, height: 31 }] }
    }]
  ]
  for (const [name, config, line, model] of cases) {
    it(`reads ${name}`, () => {
      expect(read(`---\nconfig:\n  gantt:\n    ${config}\n---\ngantt\n  ${line}\n  A :1d`)).toEqual({
        model: { ...model, tasks: [{ name: "A", duration: "1d" }] },
        problems: []
      })
    })
  }

  it("says a height that is no number, and keeps none", () => {
    const { model, problems } = read("---\nconfig:\n  gantt:\n    barHeight: tall\n---\ngantt\n  A :1d")
    expect([model, Array.map(problems, (p) => p.code)]).toEqual([{ tasks: [{ name: "A", duration: "1d" }] }, ["lossy"]])
  })
})

describe("a Gantt chart written as Mermaid", () => {
  const written = (model: Gantt) => {
    const { problems, text } = write(model)
    return { text: String.split(text, "\n"), problems: Array.map(problems, (p) => [p.code, p.at]) }
  }

  const full: Gantt = {
    dateFormat: "DD.MM.YYYY",
    axisFormat: "%d",
    tickInterval: "1week",
    todayMarker: "off",
    weekday: "monday",
    weekend: "friday",
    includes: ["monday"],
    excludes: ["weekends", "06.01.2024"],
    inclusiveEndDates: true,
    topAxis: true,
    sections: [{ id: "Build", name: "Build" }],
    tasks: [
      { id: "a", name: "A", start: "01.01.2024", end: "05.01.2024", crit: true, active: true },
      { name: "B", duration: "2d" },
      { id: "c", name: "C", section: "Build", after: ["a", "d"], until: ["a"], link: "https://x.test/\"q\"" },
      { id: "d", name: "D", section: "Build", start: "09.01.2024", duration: "0d", milestone: true, call: "go(1)" }
    ]
  }
  it("says each field on its line, the tasks of no section first and the clicks last", () => {
    expect(written(full)).toEqual({
      text: [
        "gantt",
        "  dateFormat DD.MM.YYYY",
        "  axisFormat %d",
        "  tickInterval 1week",
        "  todayMarker off",
        "  weekday monday",
        "  weekend friday",
        "  includes monday",
        "  excludes weekends 06.01.2024",
        "  inclusiveEndDates",
        "  topAxis",
        "  A :active, crit, a, 01.01.2024, 05.01.2024",
        "  B :2d",
        "  section Build",
        "    C :c, after a d, until a",
        "    D :milestone, d, 09.01.2024, 0d",
        "  click c href \"https://x.test/%22q%22\"",
        "  click d call go(1)",
        ""
      ],
      problems: [["lossy", "/tasks/c/link"]]
    })
  })

  const cases: ReadonlyArray<
    readonly [name: string, model: Gantt, lines: ReadonlyArray<string>, lost: ReadonlyArray<string>]
  > = [
    ["a task with no end as one of no days", { tasks: [{ name: "A", start: "2024-01-01" }] }, ["A :2024-01-01, 0d"], [
      "/tasks/#0/duration"
    ]],
    [
      "an id with no start after the task before it",
      {
        tasks: [{ id: "a", name: "A", start: "2024-01-01", duration: "1d" }, { id: "b", name: "B", duration: "2d" }]
      },
      ["A :a, 2024-01-01, 1d", "B :b, after a, 2d"],
      ["/tasks/b/after"]
    ],
    [
      "an id with no start and none before it without the id",
      {
        tasks: [{ id: "a", name: "A", duration: "1d" }]
      },
      ["A :1d"],
      ["/tasks/a", "/tasks"]
    ],
    [
      "marks that end a field or a name as spaces",
      {
        tasks: [{ name: "A: b", start: "2024,01#01", duration: "1d" }]
      },
      ["A  b :2024 01 01, 1d"],
      ["/tasks/#0/name", "/tasks/#0/start"]
    ],
    [
      "the times' ends and today, which no line says",
      {
        domain: [0, 1],
        today: "2024-01-02",
        tasks: [{ name: "A", duration: "1d" }]
      },
      ["A :1d"],
      ["/domain", "/today"]
    ],
    ["an empty list of days as no line", { excludes: [], tasks: [{ name: "A", duration: "1d" }] }, ["A :1d"], [
      "/excludes"
    ]],
    [
      "a click of a task with no id not at all",
      {
        tasks: [{ name: "A", duration: "1d", link: "https://x.test" }]
      },
      ["A :1d"],
      ["/tasks/#0/link"]
    ]
  ]
  for (const [name, model, expected, lost] of cases) {
    it(`writes ${name}, and says what the text does not hold`, () => {
      const { problems, text } = write(model)
      expect(lines(text)).toEqual(["gantt", ...expected])
      expect(Array.sort(Array.map(problems, (p) => p.at), Order.String)).toEqual(Array.sort(lost, Order.String))
    })
  }

  it("writes rows shared and a title of its own in front matter, which reads back the same", () => {
    const model: Gantt = { title: "Plan", description: "A # b", compact: true, tasks: [{ name: "A", duration: "1d" }] }
    const { problems, text } = write(model)
    expect(lines(text)).toEqual([
      "title: Plan",
      "description: \"A # b\"",
      "displayMode: compact",
      "gantt",
      "A :1d"
    ])
    expect([read(text).model, problems]).toEqual([model, []])
  })
})
