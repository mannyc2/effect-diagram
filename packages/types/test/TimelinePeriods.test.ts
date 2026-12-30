/**
 * A timeline's periods: what each Mermaid line leaves in the model, how several timelines share their periods, what is
 * read aloud, and how periods and their events stand to each other across and down.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { resolve, Timeline } from "@effect-diagram/types/types/timeline"
import { mermaid } from "@effect-diagram/types/types/timeline/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Timeline, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: Timeline, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, lines, mark } = TestDiagram.Asserts

describe("a statement of Mermaid's timeline", () => {
  const cases: ReadonlyArray<readonly [text: string, model: Timeline]> = [
    ["timeline LR\n2004", { layout: { direction: "LR" }, periods: [{ name: "2004" }] }],
    ["timeline td\n2004", { layout: { direction: "TB" }, periods: [{ name: "2004" }] }],
    ["timeline\nIndustry 1.0 : Steam", { periods: [{ name: "Industry 1.0", events: ["Steam"] }] }],
    ["timeline\n2004 : a : b:c : d", { periods: [{ name: "2004", events: ["a", "b:c", "d"] }] }],
    ["timeline\n2004 : a :  : b", { periods: [{ name: "2004", events: ["a", "b"] }] }],
    ["timeline\n2004\n: a : b\n: c", { periods: [{ name: "2004", events: ["a", "b", "c"] }] }],
    ["timeline\n2004\n2004", { periods: [{ name: "2004" }, { name: "2004" }] }],
    ["timeline\nsection One\n2004\nsection One\n2005", {
      sections: [{ id: "One", name: "One" }, { id: "One-2", name: "One" }],
      periods: [{ name: "2004", section: "One" }, { name: "2005", section: "One-2" }]
    }]
  ]
  for (const [text, model] of cases) {
    it(`reads ${JSON.stringify(text)}`, () => {
      expect(read(text)).toEqual({ model, problems: [] })
    })
  }

  it("says a way it does not run, and an event before any period, where each stands", () => {
    const says = (text: string) => Array.map(read(text).problems, (p) => [p.code, p.severity, p.message, p.span?.line])
    expect(says("timeline RL\n2004")).toEqual([
      ["syntax", "error", expect.stringContaining("timeline takes LR or TD, not RL"), 1]
    ])
    expect(says("timeline\nsection One\n: a\n2004")).toEqual([
      ["syntax", "error", expect.stringContaining("events need a period before them, such as 2004 : Facebook"), 3]
    ])
  })
})

describe("a timeline written as Mermaid", () => {
  const cases: ReadonlyArray<readonly [name: string, model: Timeline, text: ReadonlyArray<string>]> = [
    ["with no way of its own", { periods: [{ name: "2004" }] }, ["timeline", "2004"]],
    ["across", { layout: { direction: "LR" }, periods: [{ name: "2004" }] }, ["timeline LR", "2004"]],
    ["down", { layout: { direction: "TB" }, periods: [{ name: "2004" }] }, ["timeline TD", "2004"]],
    ["with its events on the period's line", { periods: [{ name: "a\nb", events: ["c", "d:e"] }] }, [
      "timeline",
      "a<br>b : c : d:e"
    ]],
    ["with its sections in turn", {
      sections: [{ id: "One", name: "One" }, { id: "Two", name: "Two" }],
      periods: [{ name: "1" }, { name: "2", section: "One" }, { name: "3", section: "Two" }]
    }, ["timeline", "1", "section One", "2", "section Two", "3"]]
  ]
  for (const [name, model, text] of cases) {
    it(`is written ${name}, and reads back the same`, () => {
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([text, []])
      expect(read(got.text).model).toEqual(model)
    })
  }
})

describe("timelines on one time scale", () => {
  const named = (...names: ReadonlyArray<string>): Timeline => ({
    periods: Array.map(names, (name) => ({ name, events: [name] }))
  })
  /** Each timeline's periods, one it lacks in brackets. */
  const shared = (...all: ReadonlyArray<Timeline>) =>
    Array.map(resolve(all), (t) => Array.map(t.periods, (p) => (p.events?.length === 0 ? `(${p.name})` : p.name)))

  const cases: ReadonlyArray<
    readonly [name: string, all: ReadonlyArray<Timeline>, periods: ReadonlyArray<ReadonlyArray<string>>]
  > = [
    ["years in the order of their numbers", [named("2004", "1991"), named("998", "2004")], [
      ["(998)", "1991", "2004"],
      ["998", "(1991)", "2004"]
    ]],
    ["names in the order they first come", [named("Spring", "Autumn"), named("Winter", "Spring")], [
      ["Spring", "Autumn", "(Winter)"],
      ["Spring", "(Autumn)", "Winter"]
    ]],
    ["years among names in the order they first come", [named("2004", "1991"), named("Now")], [
      ["2004", "1991", "(Now)"],
      ["(2004)", "(1991)", "Now"]
    ]],
    ["a name of spaces as no number", [named("5", " "), named("3")], [["5", " ", "(3)"], ["(5)", "( )", "3"]]],
    // So 3 is the fourth of each.
    ["a period named twice as two, in each of them", [named("2", "1", "2"), named("2", "3")], [
      ["1", "2", "2", "(3)"],
      ["(1)", "2", "(2)", "3"]
    ]]
  ]
  for (const [name, all, periods] of cases) {
    it(`have ${name}`, () => {
      expect(shared(...all)).toEqual(periods)
    })
  }

  it("keep all else, a period they lack being in no section", () => {
    const one: Timeline = { title: "One", sections: [{ id: "s", name: "S" }], periods: [{ name: "1", section: "s" }] }
    expect(resolve([one, named("2")])[0]).toEqual({
      ...one,
      periods: [{ name: "1", section: "s" }, { name: "2", events: [] }]
    })
  })

  it("keep their own periods where the scale is independent, and not where it is shared", () => {
    const all = [named("2"), named("1")]
    expect(resolve(all, { scale: { x: "independent" } })).toEqual(all)
    expect(resolve(all, { scale: { x: "shared" } })).toEqual(resolve(all))
    expect(resolve(all)[0]?.periods).toHaveLength(2)
  })
})

describe("a timeline read aloud", () => {
  const sections = [{ id: "s", name: "S" }]
  const cases: ReadonlyArray<readonly [name: string, model: Timeline, says: string]> = [
    [
      "its first and last period",
      { title: "Web", periods: [{ name: "1991" }, { name: "1998" }, { name: "2004" }] },
      "Web: a timeline of 3 periods, from 1991 to 2004."
    ],
    [
      "its one period, in its section",
      { sections, periods: [{ name: "1991", section: "s" }] },
      "A timeline of 1 period in 1 section, 1991."
    ],
    ["no period", { periods: [] }, "A timeline of 0 periods."]
  ]
  for (const [name, model, says] of cases) {
    it(`says ${name}`, () => {
      expect(Diagram.describe(Timeline, model)).toBe(says)
    })
  }

  it("is told of a section that holds nothing", () => {
    const model: Timeline = {
      sections: [...sections, { id: "t", name: "Then" }],
      periods: [{ name: "1", section: "s" }]
    }
    expect(Array.map(Diagram.problems(Timeline, model), (p) => [p.code, p.at, p.message])).toEqual([
      ["omitted", "/sections/t", "section Then holds nothing, so it is not drawn"]
    ])
  })
})

layer(Testing.TestTextMetrics.layer())("a timeline's drawing", (it) => {
  const right = (b: Scene.Box) => b.x + b.width
  const bottom = (b: Scene.Box) => b.y + b.height
  const model: Timeline = {
    periods: [{ name: "One", events: ["a", "b", "c"] }, { name: "Two" }, { name: "Three", events: ["d"] }]
  }
  const parts = (model: Timeline, width?: number) =>
    Effect.map(draw(model, width), ({ scene }) => {
      const m = mark(scene, "axis")
      const line = isPath(m) ? m.outline.contours[0]?.points ?? [] : []
      return {
        scene,
        line,
        periods: Array.map([0, 1, 2], (i) => box(scene, `periods/#${i}#box`)),
        event: (i: number, j: number) => box(scene, `periods/#${i}#events/${j}#box`)
      }
    })

  it.effect("runs across: boxes of one size in a row, each one's events in turn under it, past the arrow", () =>
    Effect.gen(function*() {
      const { event, line, periods: [one, two, three], scene } = yield* parts({ ...model, layout: { direction: "LR" } })
      if (one === undefined || two === undefined || three === undefined) return expect.fail("three periods")
      expect(Array.map([two, three], (b) => [b.y, b.width, b.height])).toEqual(
        Array.replicate([one.y, one.width, one.height], 2)
      )
      expect(two.x - right(one)).toBeGreaterThan(0)
      expect(three.x - right(two)).toBeCloseTo(two.x - right(one), 4)
      expect([event(0, 0).x, event(0, 2).x, event(2, 0).x]).toEqual([one.x, one.x, three.x])
      expect(event(2, 0).y).toBe(event(0, 0).y)
      expect(event(0, 1).y - bottom(event(0, 0))).toBeGreaterThan(0)
      expect(event(0, 2).y - event(0, 1).y).toBeCloseTo(event(0, 1).y - event(0, 0).y, 4)
      // The arrow is flat, midway between the periods and their events, and runs past the last period.
      const [, from = NaN] = line
      const [x = NaN, to = NaN] = line.slice(-2)
      expect([from, to]).toEqual([to, expect.closeTo((bottom(one) + event(0, 0).y) / 2, 4)])
      expect(x).toBeGreaterThan(right(three))
      // A spine ties the periods that have events to the last of them.
      const spines = Array.filter(Array.map(scene.marks, (k) => k.id), (id) => String.endsWith(id, "#spine"))
      expect(spines).toEqual(["periods/#0#spine", "periods/#2#spine"])
      const spine = box(scene, "periods/#0#spine")
      expect([spine.y, bottom(spine)]).toEqual([expect.closeTo(bottom(one), 4), expect.closeTo(bottom(event(0, 2)), 4)])
    }))

  it.effect("runs down: boxes under each other, each one's events at its right, past the arrow", () =>
    Effect.gen(function*() {
      const { event, line, periods: [one, two, three] } = yield* parts({ ...model, layout: { direction: "TB" } }, 390)
      if (one === undefined || two === undefined || three === undefined) return expect.fail("three periods")
      expect([two.x, three.x, two.width]).toEqual([one.x, one.x, one.width])
      // The next period starts under the last event of the one before.
      expect([two.y > bottom(event(0, 2)), three.y > bottom(two)]).toEqual([true, true])
      expect([event(0, 0).y, event(2, 0).y]).toEqual([expect.closeTo(one.y, 4), expect.closeTo(three.y, 4)])
      expect(event(0, 1).x).toBe(event(2, 0).x)
      const [from = NaN] = line
      const [x = NaN, y = NaN] = line.slice(-2)
      expect([from, x]).toEqual([x, expect.closeTo((right(one) + event(0, 0).x) / 2, 4)])
      expect(y).toBeGreaterThan(bottom(event(2, 0)))
    }))

  it.effect("of no period has no arrow", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ periods: [] })
      expect(scene.marks).toEqual([])
    }))
})
