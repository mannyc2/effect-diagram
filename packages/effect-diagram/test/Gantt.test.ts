import { describe, expect, it, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Gantt, plan, resolve } from "effect-diagram/types/gantt"
import { drawable } from "effect-diagram/types/gantt/draw"
import { mermaid } from "effect-diagram/types/gantt/mermaid"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { add, excluder, loose, parse } from "../../types/src/types/gantt/dates.ts"
import docs from "./corpus/gantt-docs.json" with { type: "json" }
import { isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Gantt, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Gantt => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Gantt, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const day = (
  t: number | undefined
) => (t === undefined ? undefined : String.slice(DateTime.formatIso(DateTime.makeUnsafe(t)), 0, 16))
const dates = (m: Gantt) => Array.map(plan(m).tasks, (t) => [day(t.start), day(t.end)])
const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
const { box, codes } = TestDiagram.Asserts

layer(Testing.TestTextMetrics.layer())("Gantt", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 11 examples", () => laws.verifyCorpusEffect(docs, "gantt-docs", 11))

  it.effect("says only no-tasks of the example with no tasks, and keeps its tick settings", () =>
    Effect.gen(function*() {
      const m = read(docs[6] ?? "")
      expect([m.tickInterval, m.weekday]).toEqual(["1week", "monday"])
      expect(codes((yield* draw(m)).problems)).toEqual(["gantt/no-tasks"])
    }))

  it.effect("reads front matter compact and config.gantt, reports Mermaid's own sizes, and the ends that are comments", () =>
    Effect.gen(function*() {
      const { model: m, problems } = reading.succeed(docs[10] ?? "")
      expect([m.title, m.compact, m.topAxis]).toEqual(["Timeline - Gantt Sampler", true, true])
      expect(Array.filter(problems, (p) => p.code === "lossy").length).toBeGreaterThanOrEqual(3)
      expect(codes(Array.filter((yield* draw(m)).problems, (p) => p.severity !== "info"))).toEqual([
        "gantt/date",
        "gantt/date",
        "gantt/tick-interval"
      ])
      const sized = read("---\nconfig:\n  gantt:\n    barHeight: 30\n    barGap: 6\n---\ngantt\n  a :2024-01-01, 1d")
      expect(sized.layout).toEqual({
        spacing: { node: 6 },
        rules: [{ _tag: "Size", targets: { collection: "tasks" }, height: 30 }]
      })
    }))
})

layer(Testing.TestTextMetrics.layer())("Gantt reading and writing", (it) => {
  it("numbers tasks with no id as Mermaid does, keeping the number only when a line names it", () => {
    const m = read(
      "gantt\n  dateFormat YYYY-MM-DD\n  a :2024-01-01, 2d\n  b :3d\n  c :after task1, 1d\n  click task2 href \"https://x.test\""
    )
    expect(Array.map(m.tasks, (t) => t.id)).toEqual(["task1", "task2", undefined])
    expect(m.tasks[1]?.link).toBe("https://x.test")
  })

  it("puts tasks before any section in none, and tells a duration from a date by a format written later", () => {
    const m = read("gantt\n  a :20240105, 20240107\n  section S\n  b :2d\n  dateFormat YYYYMMDD")
    expect(m.tasks[0]).toEqual({ name: "a", start: "20240105", end: "20240107" })
    expect(m.tasks[1]).toEqual({ name: "b", section: "S", duration: "2d" })
  })

  it("keeps tags in any order, merges and lower-cases excludes, and points at a line that does not read", () => {
    const text = "gantt\n  excludes Weekends\n  excludes 2024-01-03, sunday\n  a :crit, done, x1, 2024-01-01, 1d"
    const m = read(text)
    expect(m.excludes).toEqual(["weekends", "2024-01-03", "sunday"])
    expect(m.tasks[0]).toMatchObject({ id: "x1", crit: true, done: true })
    const r = readAll(`${text}\n  this is not a task`)
    expect(Array.map(r.problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 5]])
  })

  it.effect(
    "reads an after or until that names no task: dropped and said at its line, a near task its fix, the rest drawn",
    () =>
      Effect.gen(function*() {
        const text =
          "gantt\n  dateFormat YYYY-MM-DD\n  a :a, 2024-01-01, 2d\n  c :c, 2024-01-05, 1d\n  b :b, after aa c, 1d\n  d :d, 2024-01-01, until bb\n  e :e, after release, 1d"
        const r = readAll(text)
        expect(Array.map(r.problems, (p) => [p.code, p.severity, p.at, p.span?.line, p.fix?.[0]])).toEqual([
          [
            "gantt/dropped-ref",
            "warning",
            "/tasks/b/after/0",
            5,
            expect.objectContaining({ op: "add", value: ["a", "c"] })
          ],
          ["gantt/dropped-ref", "warning", "/tasks/d/until/0", 6, expect.objectContaining({ op: "add", value: ["b"] })],
          // Past `Keys.inReach` (a third of the name's length), a near task would be a guess: no fix.
          ["gantt/dropped-ref", "warning", "/tasks/e/after/0", 7, undefined]
        ])
        const m = read(write(read(text)).text)
        expect([m.tasks[2]?.after, m.tasks[3]?.until]).toEqual([["c"], undefined])
        expect(read(text).tasks[4]?.after).toBeUndefined()
        expect(dates(m)[2]).toEqual(["2024-01-06T00:00", "2024-01-07T00:00"])
        expect(mark((yield* draw(m)).scene, "tasks/b#bar")).toBeDefined()
      })
  )

  it("makes a script link about:blank, keeps a callback, and writes both back", () => {
    const m = read(
      "gantt\n  a :a1, 2024-01-01, 1d\n  b :b1, 2024-01-02, 1d\n  click a1 href \"javascript:alert(1)\"\n  click b1 call go(1)"
    )
    expect(Array.map(m.tasks, (t) => [t.link, t.call])).toEqual([["about:blank", undefined], [undefined, "go(1)"]])
    const text = write(m).text
    expect(text).toContain("click a1 href \"about:blank\"")
    expect(text).toContain("click b1 call go(1)")
  })

  it("writes sections, settings and tasks so they read back the same", () => {
    const m = read(docs[1] ?? "")
    const text = write(m).text
    const lines = String.split(text, "\n")
    expect(lines.slice(lines.indexOf("gantt"), lines.indexOf("gantt") + 4)).toEqual([
      "gantt",
      "  dateFormat YYYY-MM-DD",
      "  excludes weekends",
      "  section A section"
    ])
    expect(read(text)).toEqual(m)
  })
})

describe("Gantt schedule", () => {
  it("starts a task on its date, after the one before, after the latest named, and until the first named", () => {
    const m = read(
      "gantt\n  a :a, 2024-01-01, 2d\n  b :b, 2024-01-05, 1d\n  c :after a b, 1d\n  d :1d\n  e :2024-01-01, until b"
    )
    expect(dates(m)).toEqual([
      ["2024-01-01T00:00", "2024-01-03T00:00"],
      ["2024-01-05T00:00", "2024-01-06T00:00"],
      ["2024-01-06T00:00", "2024-01-07T00:00"],
      ["2024-01-07T00:00", "2024-01-08T00:00"],
      ["2024-01-01T00:00", "2024-01-05T00:00"]
    ])
  })

  it("lets a task follow one written after it, and counts inclusive end dates", () => {
    expect(dates(read("gantt\n  a :after b, 1d\n  b :b, 2024-01-01, 2d"))[0]).toEqual([
      "2024-01-03T00:00",
      "2024-01-04T00:00"
    ])
    expect(dates(read("gantt\n  inclusiveEndDates\n  a :2024-01-01, 2024-01-02"))[0]).toEqual([
      "2024-01-01T00:00",
      "2024-01-03T00:00"
    ])
  })

  it("pushes a duration's end past excluded days, keeps where the bar was to end, and never pushes an end date", () => {
    const p = plan(read("gantt\n  excludes weekends\n  a :2024-01-05, 5d\n  b :2024-01-05, 2024-01-10"))
    expect([day(p.tasks[0]?.end), day(p.tasks[0]?.shownEnd), day(p.tasks[1]?.end)]).toEqual([
      "2024-01-12T00:00",
      "2024-01-12T00:00",
      "2024-01-10T00:00"
    ])
    const friday = plan(read("gantt\n  excludes weekends\n  weekend friday\n  a :2024-01-04, 2d"))
    expect(day(friday.tasks[0]?.end)).toBe("2024-01-08T00:00")
  })

  it("adds days and weeks rounded as dayjs does, and months by the calendar to the month's last day", () => {
    const m = read(
      "gantt\n  a :2024-01-31, 1.5d\n  b :2024-01-31, 0.5w\n  c :2024-01-31, 1M\n  d :2024-01-01T00:00, 90m\n  dateFormat YYYY-MM-DD"
    )
    expect(Array.map(dates(m), (d) => d[1])).toEqual([
      "2024-02-02T00:00",
      "2024-02-04T00:00",
      "2024-02-29T00:00",
      "2024-01-01T01:30"
    ])
  })

  it("reads times, unix seconds, month names and ordinals in the chart's format, never the clock", () => {
    expect(dates(read("gantt\n  dateFormat HH:mm\n  a :17:49, 2m"))[0]).toEqual([
      "1970-01-01T17:49",
      "1970-01-01T17:51"
    ])
    expect(dates(read("gantt\n  dateFormat X\n  a :0, 71"))[0]).toEqual(["1970-01-01T00:00", "1970-01-01T00:01"])
    expect(dates(read("gantt\n  dateFormat D MMMM YYYY\n  a :3 March 2024, 1d"))[0]?.[0]).toBe("2024-03-03T00:00")
    expect(dates(read("gantt\n  dateFormat Do MMM YYYY\n  a :21st Mar 2024, 1d"))[0]?.[0]).toBe("2024-03-21T00:00")
    expect(dates(read("gantt\n  dateFormat YYYY-MM-DD\n  a :2024-02-30, 1d"))[0]).toEqual([undefined, undefined])
  })

  it("says a task that waits on a loop never starts, and a chart whose every later day is excluded", () => {
    const loop = plan(read("gantt\n  a :a, after b, 1d\n  b :b, after a, 1d"))
    expect(Array.map(loop.problems, (p) => [p.code, p.at])).toEqual([["gantt/never-starts", "/tasks/a"], [
      "gantt/never-starts",
      "/tasks/b"
    ]])
    const always = plan(
      read("gantt\n  excludes monday tuesday wednesday thursday friday saturday sunday\n  a :a, 2024-01-01, 2d")
    )
    expect(codes(always.problems)).toEqual(["gantt/excluded-always"])
    // Millennia are stepped a day at a time; how fast is the bench's to say (bench/micro/gantt.bench.ts).
    const longOneHoliday = plan({
      excludes: ["2024-01-03"],
      tasks: [{ id: "a", name: "a", start: "2024-01-01", duration: "5000y" }]
    })
    const longWeekends = plan({
      excludes: ["weekends"],
      tasks: [{ id: "a", name: "a", start: "2024-01-01", duration: "5000y" }]
    })
    expect(day(longOneHoliday.tasks[0]?.end)).toBe("7024-01-02T00:00")
    expect(codes(longWeekends.problems)).toEqual(["gantt/excluded-always"])
  })
})

describe("Gantt checks", () => {
  it("fixes a misspelt after to the nearest other task, never to the task itself", () => {
    const problems = Diagram.problems(Gantt, {
      tasks: [
        { id: "build", name: "Build", start: "2024-01-01", duration: "1d" },
        { id: "test", name: "Test", after: ["buidl"], duration: "1d" },
        // testss is one edit from tests, itself, and two from test, within its reach of two.
        { id: "tests", name: "T2", after: ["testss"], duration: "1d" }
      ]
    })
    expect(Array.map(Array.filter(problems, (p) => p.code === "dangling-ref"), (p) => [p.at, p.fix?.[0]]))
      .toEqual([
        ["/tasks/test/after/0", expect.objectContaining({ op: "replace", value: "build" })],
        ["/tasks/tests/after/0", expect.objectContaining({ op: "replace", value: "test" })]
      ])
  })

  it("finds an id used twice, a task with no name, an empty chart, and an after naming a task by its place", () => {
    const tasks = [{ id: "a", name: "", start: "2024-01-01", duration: "1d" }, { id: "a", name: "b", duration: "1d" }]
    expect(codes(Diagram.problems(Gantt, { tasks }))).toContain("duplicate-id")
    expect(codes(Diagram.problems(Gantt, { tasks: tasks.slice(0, 1) }))).toContain("gantt/no-name")
    expect(codes(Diagram.problems(Gantt, { tasks: [] }))).toContain("gantt/no-tasks")
    const placed = Diagram.problems(Gantt, {
      tasks: [{ name: "a", duration: "1d" }, { name: "b", after: ["#0"], duration: "1d" }]
    })
    expect(codes(placed)).toContain("dangling-ref")
  })
})

const inputs = Array.map(docs, read)

layer(Testing.TestTextMetrics.layer())("Gantt drawing", (it) => {
  it.effect("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of inputs) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width).toBeLessThanOrEqual(width)
          if (Array.some(scene.marks, isText)) {
            expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          }
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))

  it.effect("re-forms at 390 px: each label above its bar, the axis repeated at the foot, and says so", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(inputs[1] ?? { tasks: [] }, 390)
      expect(scene.fit.form).toBe("narrow")
      expect(codes(problems)).toContain("form-changed")
      expect(box(scene, "tasks/des1#label").y + box(scene, "tasks/des1#label").height).toBeLessThanOrEqual(
        box(scene, "tasks/des1#bar").y
      )
      expect(Array.some(scene.marks, (m) => String.startsWith(m.id, "axis/foot/"))).toBe(true)
    }))

  it.effect("packs compact rows in the wide form only", () =>
    Effect.gen(function*() {
      const m = inputs[7] ?? { tasks: [] }
      const wide = (yield* draw(m, 1440)).scene
      const a1 = box(wide, "tasks/a1#bar")
      const a3 = box(wide, "tasks/a3#bar")
      expect(a1.y).toBe(a3.y)
      const narrow = (yield* draw(m, 320)).scene
      expect(box(narrow, "tasks/a3#bar").y).toBeGreaterThan(box(narrow, "tasks/a1#bar").y)
    }))

  it.effect(
    "shares a compact row only where labels meet nothing: a bar whose label would meet another's takes a new row",
    () =>
      Effect.gen(function*() {
        const rides = [["n0", "05-22", "07-03"], ["n1", "07-03", "08-14"], ["n2", "08-14", "09-25"], [
          "n3",
          "09-25",
          "11-06"
        ]]
        const m = read(Array.join([
          "---\ndisplayMode: compact\n---\ngantt\n  dateFormat YYYY-MM-DD\n  section Nightly",
          ...Array.map(rides, ([id, a, b], i) => `    1.${98 + i} :done, ${id}, 2026-${a}, 2026-${b}`),
          "  section Stable\n    1.98 :done, s0, 2026-08-20, 2026-10-01\n    1.99 :s1, 2026-10-01, 2026-11-12",
          "    1.100 :s2, 2026-11-12, 2026-12-24"
        ], "\n"))
        for (const width of [390, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(Array.filter(problems, (p) => p.code === "overlap")).toEqual([])
          expect(box(scene, "tasks/n2#bar").y).toBe(box(scene, "tasks/n0#bar").y)
          expect(box(scene, "tasks/n1#bar").y).toBeGreaterThan(box(scene, "tasks/n0#bar").y)
        }
      })
  )

  it.effect("takes the row gap from a Gap rule, the bar height from a Size rule, and a Nudge in em", () =>
    Effect.gen(function*() {
      const base = inputs[0] ?? { tasks: [] }
      const y = (s: Scene.Scene, id: string) => box(s, id).y
      const plain = (yield* draw(base, 1440)).scene
      const gapped = (yield* draw(base, 1440, { rules: [{ _tag: "Gap", from: "a1", to: "#1", axis: "y", min: 80 }] }))
        .scene
      expect(y(gapped, "tasks/#1#bar") - y(gapped, "tasks/a1#bar")).toBeCloseTo(80, 0)
      expect(y(plain, "tasks/#1#bar") - y(plain, "tasks/a1#bar")).toBeLessThan(80)
      const sized =
        (yield* draw(base, 1440, { rules: [{ _tag: "Size", targets: { collection: "tasks" }, height: 32 }] }))
          .scene
      expect(box(sized, "tasks/a1#bar").height).toBeCloseTo(32, 0)
      const nudged = (yield* draw(base, 1440, { rules: [{ _tag: "Nudge", targets: ["a1"], dy: 1 }] })).scene
      expect(y(nudged, "tasks/a1#bar") - y(plain, "tasks/a1#bar")).toBeCloseTo(14, 0)
    }))

  it.effect("reports a rule it does not honour, a coarser tick step and the authored ticks it drops, losing no word", () =>
    Effect.gen(function*() {
      const m = { ...(inputs[1] ?? { tasks: [] }), tickInterval: "1day" }
      const { problems, scene } = yield* draw(m, 390, { rules: [{ _tag: "Pin", part: "des1", x: 0 }] })
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual(["/layout/rules/0"])
      const thinned = Array.filter(problems, (p) => p.code === "thinned-ticks")
      expect(Array.map(thinned, (p) => [p.severity, p.at])).toEqual([["info", "/tickInterval"]])
      const auto = Array.filter(
        (yield* draw({ ...(inputs[2] ?? { tasks: [] }) }, 390)).problems,
        (p) => p.code === "thinned-ticks"
      )
      expect(Array.map(auto, (p) => [p.severity, p.message])).toEqual([[
        "info",
        expect.stringMatching(/a coarser step is taken$/)
      ]])
      expect(Array.filter(scene.marks, (k) => isText(k) && Array.some(k.lines, (l) => String.endsWith(l, "…"))))
        .toEqual([])
    }))

  it.effect("draws the ticks it would choose itself where tickInterval asks for over a thousand, and says so", () =>
    Effect.gen(function*() {
      const m = read("gantt\n  a :a, 2024-01-01, 10d")
      const ticks = (s: Scene.Scene) => Array.filter(s.marks, (k) => k.role === "axis" || k.role === "grid")
      const { problems, scene } = yield* draw({ ...m, tickInterval: "1minute" }, 640)
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        [
          "thinned-ticks",
          "/tickInterval",
          "tickInterval 1minute gives too many ticks for this chart; round steps are drawn"
        ]
      ])
      expect(ticks(scene).length).toBeGreaterThan(4)
      expect(ticks(scene)).toEqual(ticks((yield* draw(m, 640)).scene))
    }))

  it.effect("says a label has no room once a nudge brings the next bar on its row too near", () =>
    Effect.gen(function*() {
      const tasks = "  First task :a, 2024-01-01, 1d\n  B :b, 2024-01-16, 5d"
      const m = read(`---\ndisplayMode: compact\n---\ngantt\n${tasks}`)
      const right = (s: Scene.Scene, id: string) => box(s, id).x + box(s, id).width
      const apart = yield* draw(m, 640)
      expect(apart.problems).toEqual([])
      expect(box(apart.scene, "tasks/b#bar").y).toBe(box(apart.scene, "tasks/a#bar").y)
      // The label is 70 px long and 10 from its bar. The nudge leaves 42 px between the bars; left of a's are 50.
      const { problems, scene } = yield* draw(m, 640, { rules: [{ _tag: "Nudge", targets: ["b"], dx: -24 }] })
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["overlap", "/tasks/a/label", "tasks/a's label meets another on its row, with no room beside its bar"]
      ])
      expect(box(scene, "tasks/b#bar").x - right(scene, "tasks/a#bar")).toBe(42)
      expect(box(scene, "tasks/a#label").x - right(scene, "tasks/a#bar")).toBe(10)
    }))

  it.effect("lays under a task and under a line down a box with no paint, 24 px at least each way, to press", () =>
    Effect.gen(function*() {
      const m = read("gantt\n  a :a, 2024-01-01, 10d\n  b :b, 2024-01-02, 1h\n  v :vert, v, 2024-01-04, 1d")
      for (const width of [320, 640]) {
        const { scene } = yield* draw(m, width)
        const areas = Array.filter(Array.filter(scene.marks, isRect), (k) => /^tasks\/[abv]$/.test(k.id))
        expect(Array.map(areas, (k) => [k.id, k.part, k.role, k.width >= 24, k.height >= 24, "paint" in k])).toEqual(
          Array.map(["tasks/a", "tasks/b", "tasks/v"], (id) => [id, id, "node", true, true, false])
        )
      }
    }))

  it.effect("draws a link, the today line, excluded days and vert lines, and says what it leaves out", () =>
    Effect.gen(function*() {
      const m = read(
        "gantt\n  excludes weekends\n  a :a, 2024-01-01, 10d\n  v :vert, 2024-01-04, 1d\n  click a href \"https://x.test\""
      )
      const s = (yield* draw({ ...m, today: "2024-01-03" }, 1440)).scene
      expect(mark(s, "tasks/a#bar")?.key).toBe("https://x.test")
      expect(mark(s, "today")).toBeDefined()
      expect(Array.filter(s.marks, (k) => String.startsWith(k.id, "excluded/")).length).toBe(2)
      expect(mark(s, "tasks/#1#bar")?._tag).toBe("Path")
      const styled = yield* draw({ ...m, today: "2024-01-03", todayMarker: "stroke:red" }, 1440)
      expect(Array.map(Array.filter(styled.problems, (p) => p.at === "/todayMarker"), (p) => [p.code, p.severity]))
        .toEqual([
          ["unhonored", "warning"]
        ])
      const unstarted = yield* draw({
        tasks: [{ id: "v", name: "v", vert: true, after: ["w"] }, { id: "w", name: "w", after: ["v"] }]
      })
      expect(Array.map(Array.filter(unstarted.problems, (p) => p.at === "/tasks/v"), (p) => [p.code, p.severity]))
        .toContainEqual([
          "omitted",
          "warning"
        ])
    }))
})

layer(Testing.TestTextMetrics.layer())("Gantt drawing", (it) => {
  it.effect(
    "paints by the look's rules: a bar's fill, its words' colour, a task hidden; a shape it cannot draw is unhonored",
    () =>
      Effect.gen(function*() {
        const m = read("gantt\n  dateFormat YYYY-MM-DD\n  a :a, 2024-01-01, 2d\n  b :b, 2024-01-03, 1d")
        const { scene, problems } = yield* draw({
          ...m,
          look: {
            rules: [
              { when: { ids: ["a"] }, set: { fill: "danger", color: "accentText", shape: "circle" } },
              { when: { ids: ["b"] }, set: { hidden: true } }
            ]
          }
        })
        const paint = (id: string) => mark(scene, id)?.paint
        expect([paint("tasks/a#bar")?.fill, paint("tasks/a#label")?.fill]).toEqual(["danger", "accentText"])
        expect(Array.filter(scene.marks, (k) => k.part === "tasks/b")).toEqual([])
        const path = "/look/rules/0/set/shape"
        expect(Array.filter(problems, (p) => p.code === "unhonored")).toEqual([
          expect.objectContaining({ at: path, fix: [{ op: "remove", path }] })
        ])
      })
  )

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const m = inputs[1] ?? { tasks: [] }
      const free = yield* Diagram.draw(drawable, m, { width: 390 })
      expect(free).toEqual(yield* draw(m, 390))
      expect(codes((yield* draw(read("gantt\n  a :a1, 2024-13-45, 1d"))).problems)).toContain("gantt/date")
    }))

  it("validates zoned dates, year 0000, ReDoS templates, extended tokens, loose(), add(), excluder(), and empty refs", () => {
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
    const pushed = plan({
      excludes: ["2024-01-01"],
      includes: ["monday"],
      tasks: [{ id: "a", name: "a", start: "2023-12-31", end: "2024-01-02", after: [], until: [] }]
    })
    expect(pushed.tasks[0]?.end).toBe(Date.UTC(2024, 0, 2))
    const planned = plan({
      dateFormat: "DD/MM/YYYY",
      excludes: ["weekends"],
      tasks: [
        { id: "a", name: "a", start: "02/01/2026", end: "04/01/2026", after: [], until: [] }
      ]
    })
    expect(planned.tasks[0]?.start).toBe(Date.UTC(2026, 0, 2))
    expect(Array.filter(planned.problems, (p) => p.code === "lossy")).toEqual([])
  })

  it.effect("reads a domain written late first low first, draws a chart with no task on its domain alone, and leaves it out of resolve", () =>
    Effect.gen(function*() {
      const jan1 = Date.UTC(2024, 0, 1)
      const jan20 = Date.UTC(2024, 0, 20)
      const ticks = (scene: Scene.Scene) =>
        Array.flatMap(
          scene.marks,
          (k) => isText(k) && String.startsWith(k.id, "axis/top/") ? [Array.join(k.lines, " ")] : []
        )
      // Monday 1 January 2024 to the 20th, every second day: the year's first day by its year, then weekdays.
      const fortnight = [
        "2024",
        "Wed 03",
        "Fri 05",
        "Jan 07",
        "Tue 09",
        "Thu 11",
        "Sat 13",
        "Mon 15",
        "Wed 17",
        "Fri 19"
      ]
      for (const domain of [[jan1, jan20], [jan20, jan1]] as const) {
        // No task: today (the epoch here) is left out, not drawn from 1970.
        expect(ticks((yield* draw({ tasks: [], domain }, 768)).scene)).toEqual(fortnight)
      }
      const filled: Gantt = { tasks: [{ id: "t", name: "T", start: "2024-01-05", end: "2024-01-10" }] }
      const { scene } = yield* draw({ ...filled, domain: [jan20, jan1] }, 768)
      expect(ticks(scene)).toEqual(fortnight)
      // The bar from the 5th to the 10th: at the 5th's tick, five days long, a day half the ticks' step.
      const at3 = mark(scene, "axis/top/1")
      const at5 = mark(scene, "axis/top/2")
      const bar = mark(scene, "tasks/t#bar")
      const day = ((isText(at5) ? at5.x : 0) - (isText(at3) ? at3.x : 0)) / 2
      expect(isRect(bar) ? [bar.x, bar.width] : []).toEqual([
        expect.closeTo(isText(at5) ? at5.x : NaN, 6),
        expect.closeTo(5 * day, 6)
      ])
      // An unscheduled sibling shares nothing: the other keeps its own span, 5 to 10 January.
      expect(resolve([{ tasks: [] }, filled])).toEqual([
        { tasks: [] },
        { ...filled, domain: [Date.UTC(2024, 0, 5), Date.UTC(2024, 0, 10)] }
      ])
    }))
})
