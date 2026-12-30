/**
 * A kanban board's cards: what Mermaid's `@{ … }` says of one, where each sits in its column, where a move puts it,
 * and what its card shows.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Ordered from "@effect-diagram/doc/Order"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Kanban, move, placesIn } from "@effect-diagram/types/types/kanban"
import { mermaid } from "@effect-diagram/types/types/kanban/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Kanban, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts

type Card = Kanban["cards"][number]
const todo = { id: "todo", name: "Todo" }
const key = (s: string) => Ordered.OrderKey.make(s)

describe("a card in Mermaid's kanban", () => {
  const cases: ReadonlyArray<readonly [line: string, card: Omit<Card, "column">, written: string]> = [
    ["a[Write it]", { id: "a", name: "Write it" }, "a[\"Write it\"]"],
    ["a", { id: "a", name: "a" }, "a[\"a\"]"],
    ["[Write it]", { name: "Write it" }, "[\"Write it\"]"],
    ["a[\"Write [it]\"]", { id: "a", name: "Write [it]" }, "a[\"Write [it]\"]"],
    ["a(Write it)", { id: "a", name: "Write it" }, "a[\"Write it\"]"],
    ["a[A]@{ ticket: MC-1 }", { id: "a", name: "A", ticket: "MC-1" }, "a[\"A\"]@{ ticket: 'MC-1' }"],
    ["a[A]@{ assigned: 'O''Neil' }", { id: "a", name: "A", assigned: "O'Neil" }, "a[\"A\"]@{ assigned: 'O''Neil' }"],
    ["a[A]@{ assigned: \"K, S\" }", { id: "a", name: "A", assigned: "K, S" }, "a[\"A\"]@{ assigned: 'K, S' }"],
    [
      "a[A]@{ priority: 'Very High', ticket: T1, assigned: me }",
      { id: "a", name: "A", ticket: "T1", assigned: "me", priority: "Very High" },
      "a[\"A\"]@{ ticket: 'T1', assigned: 'me', priority: 'Very High' }"
    ],
    ["a[A]@{ order: 'V' }", { id: "a", name: "A", order: key("V") }, "a[\"A\"]@{ order: 'V' }"],
    ["a[A]@{ label: \"Better\" }", { id: "a", name: "Better" }, "a[\"Better\"]"],
    ["a[A]@{ ticket: '' }", { id: "a", name: "A" }, "a[\"A\"]"]
  ]
  for (const [line, card, written] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: Kanban = { columns: [todo], cards: [{ ...card, column: "todo" }] }
      expect(read(`kanban\ntodo[Todo]\n  ${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["kanban", "todo[\"Todo\"]", written], []])
    })
  }

  const lost: ReadonlyArray<readonly [line: string, says: string]> = [
    ["a[A]@{ icon: star }", "icon is not kept"],
    ["a[A]@{ order: '!' }", "order ! is no order key; it is not kept"],
    ["::icon(fa-book)", "::icon(fa-book) is not kept"]
  ]
  for (const [line, says] of lost) {
    it(`${line} loses it, and says so`, () => {
      const { model, problems } = read(`kanban\ntodo[Todo]\n  ${line}`)
      expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([["lossy", expect.stringContaining(says)]])
      expect(model?.cards).toEqual(String.startsWith("a")(line) ? [{ id: "a", name: "A", column: "todo" }] : [])
    })
  }

  it("goes to the column before it, however deep it is", () => {
    const { model } = read(
      "kanban\n  todo[Todo]\n    a[A]\n        b[B]\n  [In progress]\n    c[C]\n  todo[Again]\n   d[D]"
    )
    expect(model?.columns).toEqual([
      todo,
      { id: "In-progress", name: "In progress" },
      { id: "todo-2", name: "Again" }
    ])
    expect(Array.map(model?.cards ?? [], (c) => [c.id, c.column])).toEqual([
      ["a", "todo"],
      ["b", "todo"],
      ["c", "In-progress"],
      ["d", "todo-2"]
    ])
  })

  it("is an error when it stands further out than the columns", () => {
    const { model, problems } = read("kanban\n   todo[Todo]\n  a[A]")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.span?.line, p.span?.column])).toEqual([["syntax", 3, 3]])
  })

  it("is written under its column in the order the column shows, not the list's", () => {
    const cards: ReadonlyArray<Card> = [
      { id: "a", name: "A", column: "todo", order: key("V") },
      { id: "b", name: "B", column: "done" },
      { id: "c", name: "C", column: "todo", order: key("F") }
    ]
    expect(lines(write({ columns: [todo, { id: "done", name: "Done" }], cards }).text)).toEqual([
      "kanban",
      "todo[\"Todo\"]",
      "c[\"C\"]@{ order: 'F' }",
      "a[\"A\"]@{ order: 'V' }",
      "done[\"Done\"]",
      "b[\"B\"]"
    ])
  })

  it("the page its ticket goes to is the config's", () => {
    const model: Kanban = { ticketBaseUrl: "https://t.example/#TICKET#", columns: [todo], cards: [] }
    const { problems, text } = write(model)
    expect(problems).toEqual([])
    expect(read(text)).toEqual({ model, problems: [] })
    expect(text).toContain("ticketBaseUrl: ")
  })
})

describe("where a card sits", () => {
  const card = (id: string, column: string, order?: string): Card => ({
    id,
    name: id,
    column,
    ...(order !== undefined && { order: key(order) })
  })

  const cases: ReadonlyArray<readonly [name: string, cards: ReadonlyArray<Card>, places: ReadonlyArray<number>]> = [
    ["in the list's order without keys", [card("a", "x"), card("b", "x"), card("c", "x")], [0, 1, 2]],
    ["by key", [card("a", "x", "l"), card("b", "x", "V"), card("c", "x", "F")], [2, 1, 0]],
    ["those with a key first", [card("a", "x"), card("b", "x", "V"), card("c", "x"), card("d", "x", "F")], [
      3,
      1,
      0,
      2
    ]],
    ["keyed alike, in the list's order", [card("a", "x", "V"), card("b", "x", "V")], [0, 1]],
    ["capitals before small letters, as strings compare", [card("a", "x", "a"), card("b", "x", "Z")], [1, 0]],
    ["only among those of its column", [card("a", "x"), card("b", "y"), card("c", "x")], [0, 2]]
  ]
  for (const [name, cards, places] of cases) {
    it(name, () => expect(placesIn(cards, "x")).toEqual(places))
  }

  const columns = [{ id: "x", name: "X" }, { id: "y", name: "Y" }]
  const shown = (model: Kanban, column: string) => Array.map(placesIn(model.cards, column), (i) => model.cards[i]?.id)
  /** A list with one more in it at an index, counted from its start and held within it. */
  const withAt = (others: ReadonlyArray<string>, index: number, id: string) => {
    const at = Number.clamp(index, { minimum: 0, maximum: others.length })
    return [...Array.take(others, at), id, ...Array.drop(others, at)]
  }

  const boards: ReadonlyArray<readonly [name: string, cards: ReadonlyArray<Card>]> = [
    ["with no keys", [card("a", "x"), card("b", "x"), card("c", "x"), card("m", "y"), card("n", "y")]],
    ["with keys", [
      card("a", "x", "F"),
      card("b", "x", "V"),
      card("c", "x", "l"),
      card("m", "y", "V"),
      card("n", "y", "l")
    ]],
    ["with some keys", [card("a", "x", "V"), card("b", "x"), card("c", "x"), card("m", "y"), card("n", "y", "V")]],
    ["with keys alike", [card("a", "x", "V"), card("b", "x", "V"), card("c", "x", "V"), card("m", "y"), card("n", "y")]]
  ]
  for (const [name, cards] of boards) {
    it(`a move puts it at its index among the others, to and in any column, on a board ${name}`, () => {
      const model: Kanban = { columns, cards }
      for (const [i, { column: from, id = "" }] of cards.entries()) {
        for (const to of ["x", "y"]) {
          for (const index of [-1, 0, 1, 2, 3, 9]) {
            const moved = move(model, i, { column: to, index })
            const others = Array.filter(shown(model, to), (o): o is string => o !== undefined && o !== id)
            const at = `${id} to ${to} at ${index}`
            expect(shown(moved, to), at).toEqual(withAt(others, index, id))
            if (from !== to) expect(shown(moved, from), at).toEqual(Array.filter(shown(model, from), (o) => o !== id))
            expect(Array.map(moved.cards, (c) => c.id), at).toEqual(Array.map(cards, (c) => c.id))
          }
        }
      }
    })
  }

  it("a move among cards whose keys tell them apart writes no other card", () => {
    const cards = [card("a", "x", "F"), card("b", "x", "V"), card("c", "x", "l"), card("d", "y")]
    const moved = move({ columns, cards }, 3, { column: "x", index: 1 })
    expect(Array.take(moved.cards, 3)).toEqual(Array.take(cards, 3))
    const order = moved.cards[3]?.order ?? ""
    expect([order > "F", order < "V"]).toEqual([true, true])
  })

  it("a move of a card there is not changes nothing", () => {
    const model: Kanban = { columns, cards: [card("a", "x")] }
    expect(move(model, 1, { column: "y", index: 0 })).toBe(model)
    expect(move(model, -1, { column: "y", index: 0 })).toBe(model)
  })
})

describe("a kanban board's alt text", () => {
  it("counts each column's cards", () => {
    const model: Kanban = {
      title: "Work",
      columns: [todo, { id: "done", name: "Done" }],
      cards: [{ name: "A", column: "todo" }, { name: "B", column: "todo" }, { name: "C", column: "gone" }]
    }
    expect(Diagram.describe(Kanban, model)).toBe("Work: a kanban board of 3 cards in 2 columns: Todo 2; Done 0.")
    expect(Diagram.describe(Kanban, { columns: [todo], cards: [{ name: "A", column: "todo" }] })).toBe(
      "A kanban board of 1 card in 1 column: Todo 1."
    )
  })
})

layer(Testing.TestTextMetrics.layer())("a card drawn", (it) => {
  const draw = (cards: ReadonlyArray<Omit<Card, "column">>, width = 1440) =>
    Effect.map(
      td.drawing().succeedEffect({
        columns: [todo, { id: "done", name: "Done" }],
        cards: Array.map(cards, (c) => ({ ...c, column: "todo" }))
      }, { width }),
      ({ scene }) => scene
    )
  const words = (scene: Scene.Scene, id: string) =>
    Option.getOrUndefined(
      Array.findFirst(scene.marks, (m) => isText(m) && m.id === id ? Option.some(m.lines) : Option.none())
    )

  const cases: ReadonlyArray<readonly [name: string, more: Partial<Card>, meta: ReadonlyArray<string> | undefined]> = [
    ["nothing but its words", {}, undefined],
    ["its ticket", { ticket: "T1" }, ["T1"]],
    ["ticket, person and priority, in that order", { ticket: "T1", assigned: "me", priority: "Low" }, [
      "T1 · me · Low"
    ]],
    ["the two it has", { ticket: "T1", priority: "High" }, ["T1 · High"]]
  ]
  for (const [name, more, meta] of cases) {
    it.effect(`says ${name}`, () =>
      Effect.gen(function*() {
        const scene = yield* draw([{ id: "a", name: "Write", ...more }])
        expect([words(scene, "cards/a"), words(scene, "cards/a#meta")]).toEqual([["Write"], meta])
      }))
  }

  it.effect("sets what does not fit on one line each on its own", () =>
    Effect.gen(function*() {
      const scene = yield* draw([{
        id: "a",
        name: "A",
        ticket: "TICKET-123456",
        assigned: "somebody.long",
        priority: "High"
      }])
      expect(words(scene, "cards/a#meta")).toEqual(["TICKET-123456 ·", "somebody.long ·", "High"])
    }))

  it.effect("has a stripe when it is urgent and another when it can wait, and none between", () =>
    Effect.gen(function*() {
      const all = ["Very High", "High", "Medium", "Low", "Very Low"] as const
      const scene = yield* draw([...Array.map(all, (priority, i) => ({ id: `c${i}`, name: "A", priority })), {
        id: "c5",
        name: "A"
      }])
      const stripes = Array.map(
        Array.range(0, 5),
        (i) =>
          Array.findFirst(scene.marks, (m) => m.id === `cards/c${i}#priority`).pipe(
            Option.map((m) => m.paint?.fill),
            Option.getOrUndefined
          )
      )
      const [urgent, high, medium, low, last, none] = stripes
      expect([high, last, medium, none]).toEqual([urgent, low, undefined, undefined])
      expect([urgent === undefined, low === undefined, urgent === low]).toEqual([false, false, false])
    }))

  it.effect("stands in its column's lane, under its name, each under the one before; lanes are of one height", () =>
    Effect.gen(function*() {
      const scene = yield* draw([{ id: "a", name: "A" }, { id: "b", name: "B" }])
      const lane = box(scene, "columns/todo#lane")
      const name = box(scene, "columns/todo")
      const a = box(scene, "cards/a#box")
      const b = box(scene, "cards/b#box")
      expect([name.y + name.height < a.y, a.y + a.height < b.y, b.y + b.height < lane.y + lane.height]).toEqual([
        true,
        true,
        true
      ])
      expect([lane.x < a.x, a.x + a.width < lane.x + lane.width]).toEqual([true, true])
      const other = box(scene, "columns/done#lane")
      expect([other.y, other.height]).toEqual([expect.closeTo(lane.y, 6), expect.closeTo(lane.height, 6)])
      expect(other.x).toBeGreaterThan(lane.x + lane.width)
    }))

  it.effect("narrow, its column ends right under it and the next is below", () =>
    Effect.gen(function*() {
      const scene = yield* draw([{ id: "a", name: "A" }], 320)
      expect(scene.fit.form).toBe("narrow")
      const lane = box(scene, "columns/todo#lane")
      const a = box(scene, "cards/a#box")
      const other = box(scene, "columns/done#lane")
      expect(a.y + a.height).toBeLessThan(lane.y + lane.height)
      expect(other.y).toBeGreaterThan(lane.y + lane.height)
      expect(other.height).toBeLessThan(lane.height)
      expect([other.x, other.width]).toEqual([expect.closeTo(lane.x, 6), expect.closeTo(lane.width, 6)])
    }))
})
