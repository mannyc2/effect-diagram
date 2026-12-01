import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Kanban as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.Kanban
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("kanban", () => {
  const board = `kanban\n  todo[Todo]\n    a[Fix it]@{ ticket: MC-1, assigned: 'ana', priority: 'High' }\n    b[Plain]\n  done[Done]\n    c[Shipped]`

  it("reads columns, cards and their data", () => {
    const model = read(board)
    expect(model.columns.map((column) => [column.label, column.cards.length])).toEqual([["Todo", 2], ["Done", 1]])
    expect(model.columns[0]?.cards[0]).toEqual({ id: "a", label: "Fix it", ticket: "MC-1", assigned: "ana", priority: "High" })
  })

  it("refuses a card indented under its column's level, at its line", () => {
    const failed = reader.decode(`kanban\n    a[A]\n  b[B]\n    c[C]`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(4)
  })

  it("checks the priority and the ticket address", () => {
    const model = Types.make({
      ticketBaseUrl: "javascript:alert(#TICKET#)",
      columns: [{ label: "A", cards: [{ label: "x", priority: "Hgh", ticket: "T-1" }] }]
    })
    const problems = Types.type.check(model)
    expect(problems.map((problem) => problem.code)).toEqual(["kanban-ticket-url", "kanban-priority"])
    expect(problems[1]?.change).toMatchObject({ value: "High" })
    expect(Types.type.check({ ...model, columnWidth: 20 }).some((problem) => problem.code === "kanban-column-width")).toBe(true)
  })

  it("links tickets only to addresses the allow-list passes", () => {
    const linked = Types.type.draw(Types.make({ ticketBaseUrl: "https://x.test/#TICKET#", columns: [{ label: "A", cards: [{ label: "x", ticket: "T-1" }] }] }))
    expect(linked.marks.find((mark) => mark.role === "ticket")?.link?.href).toBe("https://x.test/T-1")
    const plain = Types.type.draw(Types.make({ ticketBaseUrl: "javascript:#TICKET#", columns: [{ label: "A", cards: [{ label: "x", ticket: "T-1" }] }] }))
    expect(plain.marks.find((mark) => mark.role === "ticket")?.link).toBeUndefined()
  })

  it("names a column and a card by its id, which a card moved to another column keeps, and two cards of one id apart", () => {
    const model = read(board)
    const ids = (columns: typeof model.columns) => Types.type.draw({ ...model, columns }).marks.filter((mark) => mark.role === "card" || mark.role === "column").map((mark) => mark.id)
    expect(ids(model.columns)).toEqual(["column:todo", "card:a", "card:b", "column:done", "card:c"])
    const [todo, done] = model.columns
    if (todo === undefined || done === undefined) throw new Error("The board has two columns")
    const [a, b] = todo.cards
    if (a === undefined || b === undefined) throw new Error("Todo has two cards")
    expect(ids([{ ...todo, cards: [b] }, { ...done, cards: [a, ...done.cards] }])).toEqual(["column:todo", "card:b", "column:done", "card:a", "card:c"])
    expect(ids([{ ...todo, cards: [a, { ...b, id: "a" }] }, done])).toEqual(["column:todo", "card:a", "card:a#2", "column:done", "card:c"])
  })

  it("draws with nothing on anything, whole and folded into rows", () => {
    const model = read(board.replace("a[Fix it]", "a[Fix it, and a very long wordthatcannotbreakanywhereatall in it]"))
    for (const room of [undefined, 260]) {
      const picture = Types.type.draw(model, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    const narrow = Types.type.draw(model, { room: 260 })
    const whole = Types.type.draw(model)
    expect(narrow.width).toBeLessThan(whole.width)
    expect(narrow.height).toBeGreaterThan(whole.height)
  })

  it("says the board in words", () => {
    expect(Types.type.describe(read(board))).toContain("- Fix it, ticket MC-1, assigned to ana, priority High")
  })

  it("round trips", () => {
    for (const text of [board, `---\ntitle: Work\nconfig:\n  kanban:\n    ticketBaseUrl: 'https://x.test/#TICKET#'\n    sectionWidth: 240\n---\nkanban\n  c[One]\n    ::icon(fa fa-book)\n    k[Two]@{ ticket: T-9 }\n    :::urgent big`]) {
      const model = read(text)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  // Mermaid reads an id from a line's first mark that isn't a blank up to a bracket, blanks and all.
  it.each(["a b", "a  b", "docs ", "a\tb", "a\u00a0b", "a %% b"])("writes the id %j as it is and reads the same board back", (id) => {
    const text = `kanban\n  ${id}[Todo]\n    ${id}[A task]@{ assigned: 'ana' }\n`
    const model = read(text)
    expect(model.columns.map((column) => [column.id, ...column.cards.map((card) => card.id)])).toEqual([[id, id]])
    const written = encoded(reader, model)
    expect(read(written)).toEqual(model)
  })

  // No line gives these as an id: a blank first is an indent, a bracket starts the words, and `@` starts the data.
  it.each([" a", "a(b", "a@b", "a\nb", ""])("writes a card whose id is %j, which no line can give, under another id, with its words and its column", (id) => {
    const model: Types.Model = { title: "", columns: [{ id: "todo", label: "Todo", cards: [{ id, label: "A task" }, { id: "b", label: "Next" }] }, { id: "done", label: "Done", cards: [] }] }
    const written = encoded(reader, model)
    const again = read(written)
    expect(again.columns.map((column) => [column.label, ...column.cards.map((card) => card.label)])).toEqual([["Todo", "A task", "Next"], ["Done"]])
    expect(again.columns[0]?.cards[0]?.id).not.toBe(id)
  })

  // Words between quotes end at the first quote. Words with no quotes around them hold one anywhere but first.
  it.each(["say \"hi\"", "a\"", "x \"y\" [z", " \"spaced\" "])("writes the words %j with their quotes and reads the same board back", (label) => {
    const text = `kanban\n  todo[${label}]\n    a[${label}]@{ assigned: 'ana' }\n`
    const model = read(text)
    expect(model.columns.map((column) => [column.label, ...column.cards.map((card) => card.label)])).toEqual([[label, label]])
    const written = encoded(reader, model)
    expect(read(written)).toEqual(model)
  })

  it("keeps words with no quote between quotes, so a board's text changes no more than it must", () => {
    const text = "kanban\n  todo[\"To do\"]\n    a[\"Write the docs\"]\n"
    expect(encoded(reader, read(text))).toBe(text)
  })

  // No brackets hold these with their quotes: a quote first opens quoted words, which the first reads as, and a closing bracket ends bare ones.
  it.each(["\"all\"", "\"quoted\" first", "say \"hi\" (now)", "a \"b\"] c", "a \"b\" } c"])("writes the words %j, which no brackets hold, with each quote as its code", (label) => {
    const model: Types.Model = { title: "", columns: [{ id: "todo", label, cards: [{ id: "a", label }] }] }
    const written = encoded(reader, model)
    const coded = label.replaceAll("\"", "#quot;")
    expect(read(written).columns.map((column) => [column.label, ...column.cards.map((card) => card.label)])).toEqual([[coded, coded]])
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(board))).toEqual([])
  })
})
