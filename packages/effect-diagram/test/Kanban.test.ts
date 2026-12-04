import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Kanban, Model as KanbanModel } from "effect-diagram/types/kanban"
import type { Model_ as Model } from "effect-diagram/types/kanban"
import { drawable } from "effect-diagram/types/kanban/draw"
import { mermaid } from "effect-diagram/types/kanban/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/kanban-docs.json" with { type: "json" }

const isModel = Schema.is(KanbanModel)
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
  Effect.runSync(Diagram.draw(Kanban)(model, { width, layout }).pipe(Effect.provide(Testing.fixedText())))
const box = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([m])
}
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const corpus: ReadonlyArray<string> = docs
const inputs = corpus.map(read)
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && l !== "---")

describe("Kanban", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Kanban)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 3 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, corpus.map((text, i) => ({ name: `kanban-docs #${i}`, text })))
      expect([result.ok, result.held, result.total]).toEqual([true, 3, 3])
    }))

  it("reads columns at the first indent and cards under them, their data, bare words, and an id used twice", () => {
    const m = inputs[2] ?? { columns: [], cards: [] }
    expect(m.ticketBaseUrl).toBe("https://mermaidchart.atlassian.net/browse/#TICKET#")
    expect(m.columns.map((c) => [c.id, c.name])).toEqual([
      ["Todo", "Todo"],
      ["In-progress", "In progress"],
      ["id9", "Ready for deploy"],
      ["id10", "Ready for test"],
      ["id11", "Done"],
      ["id12", "Can't reproduce"]
    ])
    expect(m.cards.slice(0, 2)).toEqual([
      { name: "Create Documentation", column: "Todo" },
      { id: "docs", name: "Create Blog about the new diagram", column: "Todo" }
    ])
    expect(m.cards.find((c) => c.id === "id4")).toEqual({
      id: "id4",
      name: "Create parsing tests",
      column: "id10",
      ticket: "MC-2038",
      assigned: "K.Sveidqvist",
      priority: "High"
    })
    expect(m.cards.filter((c) => c.name.startsWith("Weird") || c.id === "id3").map((c) => c.id)).toEqual([
      "id3",
      "id3-2"
    ])
    expect(read("kanban\ntodo[Todo]\n  id3[Update]@{ ticket: MC-2037 }").cards).toEqual([
      { id: "id3", name: "Update", column: "todo", ticket: "MC-2037" }
    ])
  })

  it("refuses a card indented less than its column, and keeps no icon, at its line", () => {
    const r = readAll("kanban\n    todo[Todo]\n  a[A]")
    expect(r.problems.filter((p) => p.code === "syntax").map((p) => p.message)).toEqual([
      expect.stringMatching(/^line 3: A is indented less than its column/)
    ])
    const icon = readAll("kanban\n  todo[Todo]\n    a[A]@{ icon: 'star' }\n    ::icon(fa fa-book)")
    expect(codes(icon.problems)).toEqual(["lossy", "lossy"])
  })

  it("writes columns with their cards under them, data quoted, and back", () => {
    const m: Model = {
      ticketBaseUrl: "https://t/#TICKET#",
      columns: [{ id: "todo", name: "To do" }, { id: "done", name: "Done" }],
      cards: [{ name: "Say \"hi\"", column: "done", assigned: "O'Neil" }, { id: "a", name: "A", column: "todo" }]
    }
    const r = Mermaid.write(mermaid)(m)
    expect(lines(r.text)).toEqual([
      "config:",
      "kanban:",
      "ticketBaseUrl: https://t/#TICKET#",
      "kanban",
      "todo[\"To do\"]",
      "a[\"A\"]",
      "done[\"Done\"]",
      "[\"Say  hi\"]@{ assigned: 'O''Neil' }"
    ])
    expect(codes(r.problems)).toEqual(["lossy"])
    expect(read(r.text)).toEqual({ ...m, cards: [m.cards[1], { ...m.cards[0], name: "Say  hi" }] })
  })

  it("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () => {
    for (const m of inputs) {
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = draw(m, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
        expect(problems.filter((p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
      }
    }
  })

  it("breaks a word wider than its column with a hyphen and says so (the builtin metrics break; fixedText does not)", () => {
    const name = "Pneumonoultramicroscopicsilicovolcanoconiosis, again"
    const m: Model = { columns: [{ id: "c", name: "Words" }], cards: [{ id: "u", name, column: "c" }] }
    const builtin = Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
    const { scene, problems } = Effect.runSync(Diagram.draw(Kanban)(m, { width: 1440 }).pipe(builtin))
    const words = scene.marks.find((k) => k.id === "cards/u")
    expect(words?._tag === "Text" && words.lines[0]?.endsWith("-")).toBe(true)
    expect(problems.filter((p) => p.code === "wrapped").map((p) => [p.severity, p.at])).toEqual([[
      "info",
      "/cards/u/name"
    ]])
  })

  it("runs columns across with cards under their names, and down at 390 px, saying so", () => {
    const m = inputs[2] ?? { columns: [], cards: [] }
    const wide = draw(m, 1440).scene
    expect(box(wide, "columns/id9").x).toBeGreaterThan(box(wide, "columns/Todo").x)
    expect(box(wide, "cards/docs/box").y).toBeGreaterThan(box(wide, "cards/#0/box").y)
    const { scene, problems } = draw(m, 390)
    expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
    expect(box(scene, "columns/id9").y).toBeGreaterThan(box(scene, "cards/docs/box").y)
    expect(box(scene, "cards/id4/priority").width).toBeGreaterThan(0)
  })

  it("sorts columns by an Order rule and reports a rule it does not honour", () => {
    const m: Model = { columns: [{ id: "a", name: "A" }, { id: "b", name: "B" }], cards: [] }
    const ordered = draw(m, 1440, { rules: [{ _tag: "Order", targets: ["b", "a"] }] }).scene
    expect(box(ordered, "columns/b").x).toBeLessThan(box(ordered, "columns/a").x)
    expect(codes(draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0 }] }).problems)).toContain("unhonored")
  })

  it("paints by the look's rules: a card and its words, a column's lane, a card hidden; a shape is unhonored", () => {
    const m: Model = {
      columns: [{ id: "todo", name: "To do" }, { id: "done", name: "Done" }],
      cards: [{ id: "c1", name: "Write", column: "todo" }, { id: "c2", name: "Ship", column: "done" }]
    }
    const { scene, problems } = draw({
      ...m,
      look: {
        rules: [
          { when: { ids: ["c1"] }, set: { fill: "accentTint", color: "accentText", opacity: 0.5 } },
          { when: { collection: "columns", ids: ["done"] }, set: { fill: "muted" } },
          { when: { collection: "cards", ids: ["c2"] }, set: { hidden: true, shape: "circle" } }
        ]
      }
    })
    const paint = (id: string) => scene.marks.find((k) => k.id === id)?.paint
    expect([paint("cards/c1/box"), paint("cards/c1")?.fill, paint("columns/done/lane")?.fill]).toEqual([
      expect.objectContaining({ fill: "accentTint", opacity: 0.5 }),
      "accentText",
      "muted"
    ])
    expect(scene.marks.filter((k) => k.part === "cards/c2")).toEqual([])
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/2/set/shape"])
  })

  it("draws the same through the Schema-free drawable and the type, problems included", () => {
    const m = inputs[2] ?? { columns: [], cards: [] }
    const a = Effect.runSync(Diagram.draw(drawable)(m, { width: 768 }).pipe(Effect.provide(Testing.fixedText())))
    expect(a).toEqual(draw(m, 768))
  })
})
