import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as Model } from "effect-diagram/types/kanban"
import { drawable } from "effect-diagram/types/kanban/draw"
import { mermaid } from "effect-diagram/types/kanban/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/kanban-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Kanban, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Model => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Model, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const { box, codes, lines } = TestDiagram.Asserts
const inputs = Array.map(docs, read)

layer(Testing.TestTextMetrics.layer())("Kanban", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 3 examples", () => laws.verifyCorpusEffect(docs, "kanban-docs", 3))

  it("reads columns at the first indent and cards under them, their data, bare words, and an id used twice", () => {
    const m = inputs[2] ?? { columns: [], cards: [] }
    expect(m.ticketBaseUrl).toBe("https://mermaidchart.atlassian.net/browse/#TICKET#")
    expect(Array.map(m.columns, (c) => [c.id, c.name])).toEqual([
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
    expect(Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === "id4"))).toEqual({
      id: "id4",
      name: "Create parsing tests",
      column: "id10",
      ticket: "MC-2038",
      assigned: "K.Sveidqvist",
      priority: "High"
    })
    expect(Array.map(Array.filter(m.cards, (c) => String.startsWith(c.name, "Weird") || c.id === "id3"), (c) => c.id))
      .toEqual([
        "id3",
        "id3-2"
      ])
    expect(read("kanban\ntodo[Todo]\n  id3[Update]@{ ticket: MC-2037 }").cards).toEqual([
      { id: "id3", name: "Update", column: "todo", ticket: "MC-2037" }
    ])
  })

  it("refuses a card indented less than its column, and keeps no icon, at its line", () => {
    const r = readAll("kanban\n    todo[Todo]\n  a[A]")
    expect(Array.map(Array.filter(r.problems, (p) => p.code === "syntax"), (p) => p.message)).toEqual([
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
    const r = write(m)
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

  it.effect("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of inputs) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))

  it.effect(
    "breaks a word wider than its column with a hyphen and says so (the builtin metrics break; fixedText does not)",
    () =>
      Effect.gen(function*() {
        const name = "Pneumonoultramicroscopicsilicovolcanoconiosis, again"
        const m: Model = { columns: [{ id: "c", name: "Words" }], cards: [{ id: "u", name, column: "c" }] }
        const { scene, problems } = yield* draw(m, 1440)
        const words = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === "cards/u"))
        expect(words?._tag === "Text" && String.endsWith(words.lines[0] ?? "", "-")).toBe(true)
        expect(Array.map(Array.filter(problems, (p) => p.code === "wrapped"), (p) => [p.severity, p.at])).toEqual([[
          "info",
          "/cards/u/name"
        ]])
      }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )

  it.effect("runs columns across with cards under their names, and down at 390 px, saying so", () =>
    Effect.gen(function*() {
      const m = inputs[2] ?? { columns: [], cards: [] }
      const wide = (yield* draw(m, 1440)).scene
      expect(box(wide, "columns/id9").x).toBeGreaterThan(box(wide, "columns/Todo").x)
      expect(box(wide, "cards/docs/box").y).toBeGreaterThan(box(wide, "cards/#0/box").y)
      const { scene, problems } = yield* draw(m, 390)
      expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
      expect(box(scene, "columns/id9").y).toBeGreaterThan(box(scene, "cards/docs/box").y)
      expect(box(scene, "cards/id4/priority").width).toBeGreaterThan(0)
    }))

  it.effect("sorts columns by an Order rule and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m: Model = { columns: [{ id: "a", name: "A" }, { id: "b", name: "B" }], cards: [] }
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["b", "a"] }] })).scene
      expect(box(ordered, "columns/b").x).toBeLessThan(box(ordered, "columns/a").x)
      expect(codes((yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0 }] })).problems)).toContain(
        "unhonored"
      )
    }))

  it.effect("paints by the look's rules: a card and its words, a column's lane, a card hidden; a shape is unhonored", () =>
    Effect.gen(function*() {
      const m: Model = {
        columns: [{ id: "todo", name: "To do" }, { id: "done", name: "Done" }],
        cards: [{ id: "c1", name: "Write", column: "todo" }, { id: "c2", name: "Ship", column: "done" }]
      }
      const { scene, problems } = yield* draw({
        ...m,
        look: {
          rules: [
            { when: { ids: ["c1"] }, set: { fill: "accentTint", color: "accentText", opacity: 0.5 } },
            { when: { collection: "columns", ids: ["done"] }, set: { fill: "muted" } },
            { when: { collection: "cards", ids: ["c2"] }, set: { hidden: true, shape: "circle" } }
          ]
        }
      })
      const paint = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint
      expect([paint("cards/c1/box"), paint("cards/c1")?.fill, paint("columns/done/lane")?.fill]).toEqual([
        expect.objectContaining({ fill: "accentTint", opacity: 0.5 }),
        "accentText",
        "muted"
      ])
      expect(Array.filter(scene.marks, (k) => k.part === "cards/c2")).toEqual([])
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/2/set/shape"
      ])
    }))

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const m = inputs[2] ?? { columns: [], cards: [] }
      const a = yield* Diagram.draw(drawable)(m, { width: 768 })
      expect(a).toEqual(yield* draw(m, 768))
    }))
})
