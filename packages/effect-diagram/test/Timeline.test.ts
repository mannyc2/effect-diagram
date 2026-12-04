import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Model as TimelineModel, Timeline } from "effect-diagram/types/timeline"
import type { Model_ as Model } from "effect-diagram/types/timeline"
import { drawable } from "effect-diagram/types/timeline/draw"
import { mermaid } from "effect-diagram/types/timeline/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/timeline-docs.json" with { type: "json" }

const isModel = Schema.is(TimelineModel)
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
  Effect.runSync(Diagram.draw(Timeline)(model, { width, layout }).pipe(Effect.provide(Testing.fixedText())))
const box = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([m])
}
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const corpus: ReadonlyArray<string> = docs
const inputs = corpus.map(read)
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && l !== "---")

describe("Timeline", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Timeline)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 14 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, corpus.map((text, i) => ({ name: `timeline-docs #${i}`, text })))
      expect([result.ok, result.held, result.total]).toEqual([true, 14, 14])
    }))

  it("reads periods, their events on later lines even past a section, line breaks, the title and TD", () => {
    const m = read(
      "timeline TD\n  title Ages\n  accDescr: How it went\n  2002 : LinkedIn\n  section Then<br>now\n  2004 : A : B<br/>C\n  : D\n  section Later\n  : E\n  2005"
    )
    expect(m).toEqual({
      title: "Ages",
      description: "How it went",
      layout: { direction: "TB" },
      sections: [{ id: "Then-now", name: "Then\nnow" }, { id: "Later", name: "Later" }],
      periods: [
        { name: "2002", events: ["LinkedIn"] },
        { name: "2004", section: "Then-now", events: ["A", "B\nC", "D", "E"] },
        { name: "2005", section: "Later" }
      ]
    })
    expect(read("---\nconfig:\n  timeline:\n    disableMulticolor: true\n---\ntimeline\n  2002 : x").periods).toEqual([
      { name: "2002", events: ["x"] }
    ])
  })

  it("refuses an event with no period, a colon with no space after it and a header direction it does not know", () => {
    const at = (text: string) => readAll(text).problems.filter((p) => p.code === "syntax").map((p) => p.message)
    expect(at("timeline\n  : orphan")).toEqual([expect.stringMatching(/^line 2: events need a period/)])
    expect(at("timeline\n  10:30 : meeting")).toEqual([expect.stringMatching(/^line 2: .*is no period/)])
    expect(at("timeline BT\n  2002")).toEqual([expect.stringMatching(/^line 1: timeline takes LR or TD/)])
  })

  it("writes sections where they start, line breaks as <br>, and says what Mermaid cannot hold", () => {
    const m: Model = {
      title: "T",
      layout: { direction: "TB" },
      sections: [{ id: "a", name: "A: one" }, { id: "b", name: "Empty" }],
      periods: [{ name: "x", events: ["e: f", "g\nh"] }, { name: "y", section: "a" }, { name: "z" }]
    }
    const r = Mermaid.write(mermaid)(m)
    expect(lines(r.text)).toEqual([
      "title: T",
      "timeline TD",
      "x : e  f : g<br>h",
      "section A  one",
      "y",
      "z",
      "section Empty"
    ])
    expect(codes(r.problems)).toEqual(["lossy", "lossy", "lossy"])
  })

  it("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () => {
    for (const m of inputs) {
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = draw(m, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
        expect(problems.filter((p) => p.code === "scrolls" || p.code === "overlap" || p.code === "omitted")).toEqual([])
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
      }
    }
  })

  it("runs periods across under their sections with events below, and down at 390 px, saying so", () => {
    const m = inputs.find((x) => (x.sections?.length ?? 0) > 1) ?? { periods: [] }
    const wide = draw(m, 1440).scene
    const [p0, p1] = [box(wide, `periods/#0/box`), box(wide, `periods/#1/box`)]
    expect([p1.x > p0.x, p1.y]).toEqual([true, p0.y])
    expect(box(wide, `periods/#0/events/0/box`).y).toBeGreaterThan(p0.y + p0.height)
    const s = box(wide, `sections/${m.sections?.[0]?.id}/box`)
    expect(s.y + s.height).toBeLessThanOrEqual(p0.y)
    const { scene, problems } = draw(m, 390)
    expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
    const [n0, n1] = [box(scene, `periods/#0/box`), box(scene, `periods/#1/box`)]
    expect(n1.y).toBeGreaterThan(n0.y)
    expect(box(scene, `periods/#0/events/0/box`).x).toBeGreaterThan(n0.x + n0.width)
  })

  it("sorts periods by an Order rule, sets them apart by a Gap rule, and reports a rule it does not honour", () => {
    const m: Model = { periods: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }] }
    const x = (s: Scene.Scene, id: string) => box(s, `periods/${id}/box`).x
    const ordered = draw(m, 1440, { rules: [{ _tag: "Order", targets: ["c", "b", "a"] }] }).scene
    expect(x(ordered, "c")).toBeLessThan(x(ordered, "b"))
    const plain = draw(m, 1440).scene
    const apart = draw(m, 1440, { rules: [{ _tag: "Gap", axis: "x", from: "a", to: "b", min: 400 }] }).scene
    expect(x(apart, "b") - x(apart, "a")).toBeGreaterThan(x(plain, "b") - x(plain, "a"))
    const pinned = draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0, y: 0 }] })
    expect(codes(pinned.problems)).toContain("unhonored")
  })

  it("reports a section with no periods, which it does not draw", () => {
    const m: Model = { sections: [{ id: "s", name: "S" }], periods: [{ name: "x" }] }
    const { scene, problems } = draw(m, 1440)
    expect(problems.filter((p) => p.code === "omitted").map((p) => p.at)).toEqual(["/sections/s"])
    expect(scene.marks.some((k) => k.id.startsWith("sections/"))).toBe(false)
  })

  it("paints by the look's rules: a period's box and words, a period hidden; a weight it measures before is unhonored", () => {
    const m: Model = {
      sections: [{ id: "s", name: "Early" }],
      periods: [{ id: "p1", name: "2001", section: "s", events: ["one"] }, { id: "p2", name: "2002", section: "s" }]
    }
    const { scene, problems } = draw({
      ...m,
      look: {
        rules: [
          { when: { ids: ["p1"] }, set: { fill: "dangerTint", stroke: "danger", color: "danger", weight: 700 } },
          { when: { ids: ["p2"] }, set: { hidden: true } }
        ]
      }
    })
    const paint = (id: string) => scene.marks.find((k) => k.id === id)?.paint
    expect([paint("periods/p1/box"), paint("periods/p1")?.fill]).toEqual([
      expect.objectContaining({ fill: "dangerTint", stroke: "danger" }),
      "danger"
    ])
    expect(scene.marks.filter((k) => k.part === "periods/p2")).toEqual([])
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/0/set/weight"])
  })

  it("draws the same through the Schema-free drawable and the type, problems included", () => {
    const m = inputs[3] ?? { periods: [] }
    const a = Effect.runSync(Diagram.draw(drawable)(m, { width: 768 }).pipe(Effect.provide(Testing.fixedText())))
    expect(a).toEqual(draw(m, 768))
  })
})
