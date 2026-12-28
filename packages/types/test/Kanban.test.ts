import * as Diagram from "@effect-diagram/core/Diagram"
import { OrderKey } from "@effect-diagram/doc/Order"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { Kanban, move, placesIn } from "@effect-diagram/types/types/kanban"
import { drawable } from "@effect-diagram/types/types/kanban/draw"
import { mermaid } from "@effect-diagram/types/types/kanban/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/kanban-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Kanban, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Kanban => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Kanban, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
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
    const m: Kanban = {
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
    // The double quotes are spaces, and To do's card is written before Done's.
    expect(codes(r.problems)).toEqual(["lossy", "lossy"])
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
        const m: Kanban = { columns: [{ id: "c", name: "Words" }], cards: [{ id: "u", name, column: "c" }] }
        const { scene, problems } = yield* draw(m, 1440)
        const words = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === "cards/u"))
        expect(isText(words) && String.endsWith(words.lines[0] ?? "", "-")).toBe(true)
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
      expect(box(wide, "cards/docs#box").y).toBeGreaterThan(box(wide, "cards/#0#box").y)
      const { scene, problems } = yield* draw(m, 390)
      expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
      expect(box(scene, "columns/id9").y).toBeGreaterThan(box(scene, "cards/docs#box").y)
      expect(box(scene, "cards/id4#priority").width).toBeGreaterThan(0)
    }))

  it.effect("sorts columns by an Order rule and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m: Kanban = { columns: [{ id: "a", name: "A" }, { id: "b", name: "B" }], cards: [] }
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["b", "a"] }] })).scene
      expect(box(ordered, "columns/b").x).toBeLessThan(box(ordered, "columns/a").x)
      expect(codes((yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0 }] })).problems)).toContain(
        "unhonored"
      )
    }))

  it.effect("paints by the look's rules: a card and its words, a column's lane, a card hidden; a shape is unhonored", () =>
    Effect.gen(function*() {
      const m: Kanban = {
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
      expect([paint("cards/c1#box"), paint("cards/c1")?.fill, paint("columns/done#lane")?.fill]).toEqual([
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
      const a = yield* Diagram.draw(drawable, m, { width: 768 })
      expect(a).toEqual(yield* draw(m, 768))
    }))

  it.effect("orders a column by its cards' order keys, and a move writes one key between its neighbours'", () =>
    Effect.gen(function*() {
      const columns = [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }]
      const cards = [
        { id: "a", name: "Alpha", column: "todo" },
        { id: "b", name: "Bravo", column: "todo" },
        { id: "c", name: "Charlie", column: "done" }
      ]
      const model: Kanban = { columns, cards }
      // Unkeyed: the list's order. Moving c to the top of todo keys todo first, then c before a.
      expect(placesIn(cards, "todo")).toEqual([0, 1])
      const moved = move(model, 2, { column: "todo", index: 0 })
      const shown = (m: Kanban) => Array.map(placesIn(m.cards, "todo"), (i) => m.cards[i]?.id)
      expect(shown(moved)).toEqual(["c", "a", "b"])
      // The list keeps its order: only keys and c's column changed.
      expect(Array.map(moved.cards, (c) => c.id)).toEqual(["a", "b", "c"])
      // A second move, between a and b, writes c's key alone.
      const again = move(2, { column: "todo", index: 1 })(moved)
      expect(shown(again)).toEqual(["a", "c", "b"])
      expect([again.cards[0]?.order, again.cards[1]?.order]).toEqual([moved.cards[0]?.order, moved.cards[1]?.order])
      expect(move(again, 9, { column: "done", index: 0 })).toBe(again)
      // The drawing follows the keys: c's box is between a's and b's.
      const { scene } = yield* draw(again)
      const top = (id: string) => box(scene, `cards/${id}#box`).y
      expect(top("a") < top("c") && top("c") < top("b")).toBe(true)
      // And Mermaid keeps them: written with `order`, read back the same.
      const back = read(write(again).text)
      expect(shown(back)).toEqual(["a", "c", "b"])
      const keyOf = (m: Kanban, id: string) =>
        Array.findFirst(m.cards, (c) => c.id === id).pipe(Option.map((c) => c.order))
      expect(Array.map(["a", "b", "c"], (id) => keyOf(back, id))).toEqual(
        Array.map(["a", "b", "c"], (id) => keyOf(again, id))
      )
    }))

  it("a move between two cards keyed alike keys their column again first (two moves at once to one place)", () => {
    // a and b both at V, as two boards that each moved a card to Todo's top left them: no key lies between V and V, so
    // the move used to throw. Todo shows a, b (equal keys, the list's order) and is keyed again in that order: a at
    // the middle of no bounds, V (digit 31 of 62), b between V and the end, l (31 + 62 over 2, 46.5, taken up to 47).
    // Then c between a and b: 31 + 47 over 2, 39, d.
    const V = OrderKey.make("V")
    const model: Kanban = {
      columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
      cards: [
        { id: "a", name: "Alpha", column: "todo", order: V },
        { id: "b", name: "Bravo", column: "todo", order: V },
        { id: "c", name: "Charlie", column: "done" }
      ]
    }
    const moved = move(model, 2, { column: "todo", index: 1 })
    expect(Array.map(moved.cards, (c) => [c.id, c.column, c.order])).toEqual([
      ["a", "todo", "V"],
      ["b", "todo", "l"],
      ["c", "todo", "d"]
    ])
  })
})
