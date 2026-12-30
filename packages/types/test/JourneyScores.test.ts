/**
 * A journey's tasks and their scores: what each Mermaid line leaves in the model, what checking and reading aloud say of
 * a score, and where it stands on its band of five steps.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Journey } from "@effect-diagram/types/types/journey"
import { mermaid } from "@effect-diagram/types/types/journey/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Journey, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: Journey, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, lines, mark } = TestDiagram.Asserts
const near = (n: number) => expect.closeTo(n, 4)

/** Tasks of these scores, in turn. */
const scored = (...scores: ReadonlyArray<number>): Journey => ({
  tasks: Array.map(scores, (score, i) => ({ name: `Task ${i + 1}`, score }))
})

describe("a task in Mermaid's journey", () => {
  const cases: ReadonlyArray<readonly [line: string, task: Journey["tasks"][number]]> = [
    ["Make tea: 5", { name: "Make tea", score: 5 }],
    ["Make tea : 3.5 : Me", { name: "Make tea", score: 3.5, actors: ["Me"] }],
    ["Make<br>tea: 0: Me, The cat ,You", { name: "Make\ntea", score: 0, actors: ["Me", "The cat", "You"] }]
  ]
  for (const [line, task] of cases) {
    it(`reads ${line}`, () => {
      expect(read(`journey\n${line}`)).toEqual({ model: { tasks: [task] }, problems: [] })
    })
  }

  it("leaves out what follows the actors, and says so", () => {
    const { model, problems } = read("journey\nMake tea: 5: Me: at home")
    expect(model).toEqual({ tasks: [{ name: "Make tea", score: 5, actors: ["Me"] }] })
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([
      ["lossy", expect.stringMatching(/^what follows a task's actors is not kept: .*at home$/)]
    ])
  })

  it("says a score that is no number, where it stands", () => {
    const { model, problems } = read("journey\n  Make tea: 5\n  Drink: good: Me")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.severity, p.span])).toEqual([
      ["syntax", "error", { line: 3, column: 3, endLine: 3, endColumn: 3 + "Drink: good: Me".length }]
    ])
    expect(problems[0]?.message).toContain("a task's score is a number")
  })
})

it("a journey is written as a task a line in its sections, and reads back the same", () => {
  const model: Journey = {
    title: "Day",
    description: "Mine",
    sections: [{ id: "Home", name: "Home" }, { id: "Work", name: "Work" }],
    tasks: [
      { name: "Wake\nup", score: 2 },
      { name: "Tea", section: "Home", score: 4.5, actors: ["Me", "Cat"] },
      { name: "Mail", section: "Work", score: 1, actors: ["Me"] }
    ]
  }
  const { problems, text } = write(model)
  expect([lines(text).slice(-7), problems]).toEqual([[
    "journey",
    "accDescr: Mine",
    "Wake<br>up: 2",
    "section Home",
    "Tea: 4.5: Me, Cat",
    "section Work",
    "Mail: 1: Me"
  ], []])
  expect(read(text).model).toEqual(model)
})

describe("what checking a journey says", () => {
  const cases: ReadonlyArray<readonly [score: number, fix: number | undefined]> = [
    [1, undefined],
    [5, undefined],
    [0.9, 1],
    [-3, 1],
    [5.1, 5],
    [50, 5]
  ]
  for (const [score, fix] of cases) {
    it(`${fix === undefined ? "takes a score of" : `makes ${fix} the fix for a score of`} ${score}`, () => {
      const model: Journey = { tasks: [{ name: "a", score: 3 }, { name: "b", score }, { id: "d", name: "c", score }] }
      const said = (at: string, name: string) => [
        "journey/score",
        at,
        `${name} scores ${score}, outside 1 to 5`,
        [{ op: "replace", path: at, value: fix }]
      ]
      expect(Array.map(Diagram.problems(Journey, model), (p) => [p.code, p.at, p.message, p.fix])).toEqual(
        fix === undefined ? [] : [said("/tasks/#1/score", "b"), said("/tasks/d/score", "c")]
      )
    })
  }

  it("says a section with no task", () => {
    const model: Journey = { ...scored(3), sections: [{ id: "s", name: "Rest" }] }
    expect(Array.map(Diagram.problems(Journey, model), (p) => [p.code, p.at])).toEqual([["omitted", "/sections/s"]])
  })
})

describe("a journey read aloud", () => {
  it("says the range of the scores, each actor once, and the tasks", () => {
    expect(Diagram.describe(Journey, {
      title: "Day",
      sections: [{ id: "s", name: "S" }],
      tasks: [
        { name: "Tea", score: 4, actors: ["Me"] },
        { name: "Work", score: 2, actors: ["Me", "Cat"] },
        { name: "Rest", score: 3 }
      ]
    })).toBe("Day: a user journey of 3 tasks in 1 section, scored 2 to 4 of 5, with Me and Cat: Tea; Work; Rest.")
  })

  it("says no actors and no scores where there are none", () => {
    expect(Diagram.describe(Journey, scored(2))).toBe("A user journey of 1 task, scored 2 to 2 of 5: Task 1.")
    expect(Diagram.describe(Journey, { tasks: [] })).toBe("A user journey of 0 tasks.")
  })
})

layer(Testing.TestTextMetrics.layer())("a journey's scores", (it) => {
  const middle = (b: Scene.Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
  const chips = (scene: Scene.Scene, n: number) => Array.makeBy(n, (i) => middle(box(scene, `tasks/#${i}#score#box`)))
  const cards = (scene: Scene.Scene, n: number) => Array.makeBy(n, (i) => box(scene, `tasks/#${i}#box`))

  it.effect("across stand under their task, a step up for each point, one past the ends at the end", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...scored(1, 2, 3.5, 5, 9, -4), layout: { direction: "LR" } })
      const at = chips(scene, 6)
      const step = (at[0]?.y ?? NaN) - (at[1]?.y ?? NaN)
      expect(step).toBeGreaterThan(0)
      expect(Array.map(at, (p) => ((at[0]?.y ?? NaN) - p.y) / step)).toEqual(Array.map([0, 1, 2.5, 4, 4, 0], near))
      expect(Array.map(at, (p) => p.x)).toEqual(Array.map(cards(scene, 6), (b) => near(middle(b).x)))
      const foot = Number.ReducerMax.combineAll(Array.map(cards(scene, 6), (b) => b.y + b.height))
      expect(Number.ReducerMin.combineAll(Array.map(at, (p) => p.y))).toBeGreaterThan(foot)
    }))

  it.effect("down stand at the right of their task, a step further for each point", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...scored(1, 2, 3.5, 5, 9, -4), layout: { direction: "TB" } }, 390)
      const at = chips(scene, 6)
      const step = (at[1]?.x ?? NaN) - (at[0]?.x ?? NaN)
      expect(step).toBeGreaterThan(0)
      expect(Array.map(at, (p) => (p.x - (at[0]?.x ?? NaN)) / step)).toEqual(Array.map([0, 1, 2.5, 4, 4, 0], near))
      expect(Array.map(at, (p) => p.y)).toEqual(Array.map(cards(scene, 6), (b) => near(middle(b).y)))
      expect(Number.ReducerMin.combineAll(Array.map(at, (p) => p.x))).toBeGreaterThan(
        Number.ReducerMax.combineAll(Array.map(cards(scene, 6), (b) => b.x + b.width))
      )
    }))

  it.effect("are joined by one line, in the tasks' order", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(scored(2, 5, 1))
      const m = mark(scene, "line")
      const p = isPath(m) ? m.outline.contours[0]?.points ?? [] : []
      // A side of the line is three points, the last of them its end.
      expect(Array.map([0, 1, 2], (i) => ({ x: p[6 * i], y: p[6 * i + 1] }))).toEqual(
        Array.map(chips(scene, 3), (c) => ({ x: near(c.x), y: near(c.y) }))
      )
      expect(p).toHaveLength(14)
      const alone = (yield* draw(scored(2))).scene
      expect(Array.some(alone.marks, (k) => k.id === "line")).toBe(false)
    }))

  it.effect("are ringed as good from 4 up, as bad from 2 down, and as neither between", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(scored(1, 2, 2.1, 3, 3.9, 4, 5))
      const ring = Array.makeBy(7, (i) => mark(scene, `tasks/#${i}#score#box`).paint?.stroke)
      const [bad, , between, , , good] = ring
      expect(ring).toEqual([bad, bad, between, between, between, good, good])
      expect(Array.dedupe([bad, between, good])).toHaveLength(3)
    }))

  it.effect("stand on cards of one size with the actors under the name", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({
        layout: { direction: "LR" },
        tasks: [{ name: "Tea", score: 3, actors: ["Me", "Cat"] }, { name: "Work", score: 3 }]
      })
      const [one, two] = cards(scene, 2)
      expect([two?.y, two?.width, two?.height]).toEqual([one?.y, one?.width, one?.height])
      const name = box(scene, "tasks/#0")
      const actors = box(scene, "tasks/#0#actors")
      expect(actors.y).toBeGreaterThanOrEqual(name.y + name.height)
      expect(middle(actors).x).toBeCloseTo(middle(name).x, 4)
      expect(Array.some(scene.marks, (k) => k.id === "tasks/#1#actors")).toBe(false)
    }))
})
