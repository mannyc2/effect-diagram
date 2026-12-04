import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import type { Model_ as Model } from "effect-diagram/types/ishikawa"
import { mermaid } from "effect-diagram/types/ishikawa/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/ishikawa-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(Ishikawa)(m, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("Ishikawa", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Ishikawa)
      expect(results.map((r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill"
      ])
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's example", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `ishikawa #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 1, total: 1 })
    }))

  it("reads the effect, then causes nested by their indent from the first cause", () => {
    const m = model("%% a comment\nISHIKAWA\n      Late\n  People\n    Too few\n      Hiring\n  People\n  Process")
    expect(m.effect).toBe("Late")
    expect(m.causes).toEqual([
      { id: "People" },
      { id: "Too_few", label: "Too few", parent: "People" },
      { id: "Hiring", parent: "Too_few" },
      { id: "People_2", label: "People" },
      { id: "Process" }
    ])
  })

  it("writes the effect and the causes indented under theirs, and reads them back", () => {
    const m: Model = {
      title: "Delays",
      effect: "Late deliveries",
      causes: [{ id: "People" }, { id: "drivers", label: "Too few drivers", parent: "People" }, { id: "Process" }]
    }
    const { problems, text } = Mermaid.write(mermaid)(m)
    expect(text).toContain("ishikawa-beta\n  Late deliveries\n  People\n    Too few drivers\n  Process\n")
    expect(problems.map((p) => [p.code, p.at])).toEqual([["lossy", "/causes/drivers"]])
    expect(read(text).model).toEqual({
      ...m,
      causes: [m.causes[0], { ...m.causes[1], id: "Too_few_drivers" }, m.causes[2]]
    })
  })

  it("draws the fish at width, categories alternating above and below, and a list when narrow", () => {
    const m = model(docs[0] ?? "")
    const wide = draw(m).scene
    expect(wide.fit.form).toBe("fish")
    const box = (id: string) => {
      const mark = wide.marks.find((k) => k.id === `causes/${id}#box`)
      return mark?._tag === "Rect" ? mark : undefined
    }
    const spine = wide.marks.find((k) => k.id === "spine")
    const y = spine?._tag === "Path" ? spine.outline.points[1] ?? 0 : 0
    expect(box("Process")?.y).toBeLessThan(y)
    expect(box("User")?.y).toBeGreaterThan(y)
    expect(box("Equipment")?.x).toBeLessThan(box("Process")?.x ?? 0)
    const parts = new Set(wide.marks.map((k) => k.part))
    expect(m.causes.every((c) => parts.has(`causes/${c.id}`))).toBe(true)
    const narrow = draw(m, 390).scene
    expect(narrow.fit.form).toBe("list")
    const rows = ["Process", "Out_of_focus", "User"].map((id) => narrow.points[`causes/${id}`]?.y ?? 0)
    rows.slice(1).forEach((r, i) => expect(r).toBeGreaterThan(rows[i] ?? 0))
  })
})
