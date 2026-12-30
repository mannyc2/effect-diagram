import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Journey } from "@effect-diagram/types/types/journey"
import { drawable } from "@effect-diagram/types/types/journey/draw"
import { mermaid } from "@effect-diagram/types/types/journey/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import docs from "../../effect-diagram/test/corpus/journey-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Journey, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Journey => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Journey, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const { box, codes, lines } = TestDiagram.Asserts
const day = read(docs[0] ?? "")
const many: Journey = {
  title: "A longer day",
  sections: [{ id: "a", name: "Morning" }, { id: "b", name: "Afternoon and a long evening at home" }],
  tasks: globalThis.Array.from({ length: 9 }, (_, i) => ({
    name: `Task number ${i + 1}`,
    score: (i % 5) + 1,
    section: i < 4 ? "a" : "b",
    ...(i % 3 === 0 ? {} : { actors: ["Me", "A colleague"] })
  }))
}

layer(Testing.TestTextMetrics.layer())("Journey", (it) => {
  it.effect("passes every law", () => laws.verifyEffect({ runs: 50 }))

  it.effect("the corpus law holds on Mermaid's example", () => laws.verifyCorpusEffect(docs, "journey-docs", 1))

  it("reads sections, tasks with their scores and actors, and the title", () => {
    expect(day).toEqual({
      title: "My working day",
      sections: [{ id: "Go-to-work", name: "Go to work" }, { id: "Go-home", name: "Go home" }],
      tasks: [
        { name: "Make tea", section: "Go-to-work", score: 5, actors: ["Me"] },
        { name: "Go upstairs", section: "Go-to-work", score: 3, actors: ["Me"] },
        { name: "Do work", section: "Go-to-work", score: 1, actors: ["Me", "Cat"] },
        { name: "Go downstairs", section: "Go-home", score: 5, actors: ["Me"] },
        { name: "Sit down", section: "Go-home", score: 5, actors: ["Me"] }
      ]
    })
    expect(read("journey\n  Wait: 2").tasks).toEqual([{ name: "Wait", score: 2 }])
  })

  it("refuses a score that is no number and a line with no score, at its line", () => {
    const at = (text: string) =>
      Array.map(Array.filter(readAll(text).problems, (p) => p.code === "syntax"), (p) => p.message)
    expect(at("journey\n  Wait: soon: Me")).toEqual([expect.stringMatching(/^line 2: a task's score is a number/)])
    expect(at("journey\n  Wait")).toEqual([expect.stringMatching(/^line 2: does not read/)])
  })

  it("leaves out what follows a task's actors, and says it without the colon before it", () => {
    const { model, problems } = readAll("journey\n  Make tea: 5: Me, Cat: at home: late")
    expect(model).toEqual({ tasks: [{ name: "Make tea", score: 5, actors: ["Me", "Cat"] }] })
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([
      ["lossy", "what follows a task's actors is not kept: at home: late"]
    ])
  })

  it("writes sections where they start and says what Mermaid cannot hold", () => {
    const m: Journey = {
      title: "T",
      sections: [{ id: "a", name: "A" }],
      tasks: [{ name: "x: y", score: 4, actors: ["Me, too"] }, { name: "z", section: "a", score: 1 }]
    }
    const r = write(m)
    expect(lines(r.text)).toEqual(["title: T", "journey", "x  y: 4: Me  too", "section A", "z: 1"])
    // A section's id comes from its name, and a colon or a comma in a name or an actor is a space.
    expect(Array.map(r.problems, (p) => p.message)).toEqual([
      "/sections/a is not kept",
      "the text adds {\"id\":\"A\",\"name\":\"A\"} at /sections",
      "/tasks/#0/name reads back as \"x  y\"",
      "/tasks/#0/actors reads back as [\"Me  too\"]",
      "/tasks/#1/section reads back as \"A\""
    ])
  })

  it.effect("draws the example and a longer day inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of [day, many]) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap" || p.code === "omitted"))
            .toEqual(
              []
            )
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))

  it.effect("puts a better score higher across, further right down, and re-forms at 390 px, saying so", () =>
    Effect.gen(function*() {
      const wide = (yield* draw(day, 1440)).scene
      const tea = box(wide, "tasks/#0#score#box")
      const work = box(wide, "tasks/#2#score#box")
      expect([tea.y < work.y, box(wide, "tasks/#1#box").x > box(wide, "tasks/#0#box").x]).toEqual([true, true])
      const { scene, problems } = yield* draw(many, 390)
      expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
      const a = box(scene, "tasks/#0#score#box")
      const b = box(scene, "tasks/#4#score#box")
      expect([b.x > a.x, box(scene, "tasks/#1#box").y > box(scene, "tasks/#0#box").y]).toEqual([true, true])
    }))

  it.effect("sorts tasks by an Order rule and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m: Journey = { tasks: [{ id: "a", name: "A", score: 3 }, { id: "b", name: "B", score: 4 }] }
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["b", "a"] }] })).scene
      expect(box(ordered, "tasks/b#box").x).toBeLessThan(box(ordered, "tasks/a#box").x)
      expect(codes((yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0 }] })).problems)).toContain(
        "unhonored"
      )
    }))

  it.effect("reports a score outside 1 to 5 with its fix, and a section with no tasks", () =>
    Effect.gen(function*() {
      const m: Journey = { sections: [{ id: "s", name: "S" }], tasks: [{ id: "t", name: "T", score: 7 }] }
      const { problems } = yield* draw(m, 1440)
      expect(
        Array.map(
          Array.filter(problems, (p) => p.code !== "form-changed"),
          (p) => [p.code, p.severity, p.at, p.fix?.[0]]
        )
      )
        .toEqual([
          ["omitted", "warning", "/sections/s", undefined],
          ["journey/score", "warning", "/tasks/t/score", { op: "replace", path: "/tasks/t/score", value: 5 }]
        ])
    }))

  it.effect("paints by the look's rules: a task's card and words, a section's box, a task hidden; a font is unhonored", () =>
    Effect.gen(function*() {
      const m: Journey = {
        sections: [{ id: "s", name: "Shop" }],
        tasks: [
          { id: "t1", name: "Browse", score: 5, section: "s" },
          { id: "t2", name: "Pay", score: 2, section: "s" },
          { id: "t3", name: "Leave", score: 3, section: "s" }
        ]
      }
      const { scene, problems } = yield* draw({
        ...m,
        look: {
          rules: [
            { when: { ids: ["t2"] }, set: { fill: "dangerTint", color: "danger", font: "mono" } },
            { when: { collection: "sections" }, set: { fill: "accentTint" } },
            { when: { ids: ["t3"] }, set: { hidden: true } }
          ]
        }
      })
      const paint = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint
      expect([paint("tasks/t2#box")?.fill, paint("tasks/t2")?.fill, paint("sections/s#box")?.fill]).toEqual([
        "dangerTint",
        "danger",
        "accentTint"
      ])
      expect(Array.filter(scene.marks, (k) => k.part === "tasks/t3")).toEqual([])
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/0/set/font"
      ])
    }))

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const a = yield* Diagram.draw(drawable, many, { width: 768 })
      expect(a).toEqual(yield* draw(many, 768))
    }))
})
