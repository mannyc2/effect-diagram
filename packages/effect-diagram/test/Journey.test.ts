import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Journey, Model as JourneyModel } from "effect-diagram/types/journey"
import type { Model_ as Model } from "effect-diagram/types/journey"
import { drawable } from "effect-diagram/types/journey/draw"
import { mermaid } from "effect-diagram/types/journey/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/journey-docs.json" with { type: "json" }

const isModel = Schema.is(JourneyModel)
const readAll = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isSuccess(r)) return { model: r.success.model, problems: r.success.problems }
  return { model: undefined, problems: "problems" in r.failure.reason ? r.failure.reason.problems : [] }
}
const read = (text: string): Model => {
  const { model, problems } = readAll(text)
  if (!isModel(model)) throw new Error(problems.map((p) => p.message).join("; "))
  return model
}
const draw = (model: Model, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  Effect.runSync(Diagram.draw(Journey)(model, { width, layout }).pipe(Effect.provide(Testing.fixedText())))
const box = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([m])
}
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const corpus: ReadonlyArray<string> = docs
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && l !== "---")
const day = read(corpus[0] ?? "")
const many: Model = {
  title: "A longer day",
  sections: [{ id: "a", name: "Morning" }, { id: "b", name: "Afternoon and a long evening at home" }],
  tasks: Array.from({ length: 9 }, (_, i) => ({
    name: `Task number ${i + 1}`,
    score: (i % 5) + 1,
    section: i < 4 ? "a" : "b",
    ...(i % 3 === 0 ? {} : { actors: ["Me", "A colleague"] })
  }))
}

describe("Journey", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Journey)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's example", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, corpus.map((text, i) => ({ name: `journey-docs #${i}`, text })))
      expect([result.ok, result.held, result.total]).toEqual([true, 1, 1])
    }))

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
    const at = (text: string) => readAll(text).problems.filter((p) => p.code === "syntax").map((p) => p.message)
    expect(at("journey\n  Wait: soon: Me")).toEqual([expect.stringMatching(/^line 2: a task's score is a number/)])
    expect(at("journey\n  Wait")).toEqual([expect.stringMatching(/^line 2: does not read/)])
  })

  it("writes sections where they start and says what Mermaid cannot hold", () => {
    const m: Model = {
      title: "T",
      sections: [{ id: "a", name: "A" }],
      tasks: [{ name: "x: y", score: 4, actors: ["Me, too"] }, { name: "z", section: "a", score: 1 }]
    }
    const r = Mermaid.write(mermaid)(m)
    expect(lines(r.text)).toEqual(["title: T", "journey", "x  y: 4: Me  too", "section A", "z: 1"])
    expect(codes(r.problems)).toEqual(["lossy", "lossy"])
  })

  it("draws the example and a longer day inside 390, 768 and 1440 px with no text under 12 px and no overlap", () => {
    for (const m of [day, many]) {
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = draw(m, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
        expect(problems.filter((p) => p.code === "scrolls" || p.code === "overlap" || p.code === "omitted")).toEqual([])
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
      }
    }
  })

  it("puts a better score higher across, further right down, and re-forms at 390 px, saying so", () => {
    const wide = draw(day, 1440).scene
    const [tea, work] = [box(wide, "tasks/#0/score/box"), box(wide, "tasks/#2/score/box")]
    expect([tea.y < work.y, box(wide, "tasks/#1/box").x > box(wide, "tasks/#0/box").x]).toEqual([true, true])
    const { scene, problems } = draw(many, 390)
    expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
    const [a, b] = [box(scene, "tasks/#0/score/box"), box(scene, "tasks/#4/score/box")]
    expect([b.x > a.x, box(scene, "tasks/#1/box").y > box(scene, "tasks/#0/box").y]).toEqual([true, true])
  })

  it("sorts tasks by an Order rule and reports a rule it does not honour", () => {
    const m: Model = { tasks: [{ id: "a", name: "A", score: 3 }, { id: "b", name: "B", score: 4 }] }
    const ordered = draw(m, 1440, { rules: [{ _tag: "Order", targets: ["b", "a"] }] }).scene
    expect(box(ordered, "tasks/b/box").x).toBeLessThan(box(ordered, "tasks/a/box").x)
    expect(codes(draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0 }] }).problems)).toContain("unhonored")
  })

  it("reports a score outside 1 to 5 with its fix, and a section with no tasks", () => {
    const m: Model = { sections: [{ id: "s", name: "S" }], tasks: [{ id: "t", name: "T", score: 7 }] }
    const { problems } = draw(m, 1440)
    expect(problems.filter((p) => p.code !== "form-changed").map((p) => [p.code, p.severity, p.at, p.fix?.[0]]))
      .toEqual([
        ["omitted", "warning", "/sections/s", undefined],
        ["journey/score", "warning", "/tasks/t/score", { op: "replace", path: "/tasks/t/score", value: 5 }]
      ])
  })

  it("paints by the look's rules: a task's card and words, a section's box, a task hidden; a font is unhonored", () => {
    const m: Model = {
      sections: [{ id: "s", name: "Shop" }],
      tasks: [
        { id: "t1", name: "Browse", score: 5, section: "s" },
        { id: "t2", name: "Pay", score: 2, section: "s" },
        { id: "t3", name: "Leave", score: 3, section: "s" }
      ]
    }
    const { scene, problems } = draw({
      ...m,
      look: {
        rules: [
          { when: { ids: ["t2"] }, set: { fill: "dangerTint", color: "danger", font: "mono" } },
          { when: { collection: "sections" }, set: { fill: "accentTint" } },
          { when: { ids: ["t3"] }, set: { hidden: true } }
        ]
      }
    })
    const paint = (id: string) => scene.marks.find((k) => k.id === id)?.paint
    expect([paint("tasks/t2/box")?.fill, paint("tasks/t2")?.fill, paint("sections/s/box")?.fill]).toEqual([
      "dangerTint",
      "danger",
      "accentTint"
    ])
    expect(scene.marks.filter((k) => k.part === "tasks/t3")).toEqual([])
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/0/set/font"])
  })

  it("draws the same through the Schema-free drawable and the type, problems included", () => {
    const a = Effect.runSync(Diagram.draw(drawable)(many, { width: 768 }).pipe(Effect.provide(Testing.fixedText())))
    expect(a).toEqual(draw(many, 768))
  })
})
