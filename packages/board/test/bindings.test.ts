/**
 * A rule a board keeps (`Options.bindings`): what it answers to a change lands with that change, in one commit, one event
 * and one undo step, and the page is asked once, about both. On the small kanban, the rules reading the card docs and the
 * columns it may stand in.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Patch from "@effect-diagram/doc/Patch"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { accent, isEdited, isRefused, kanban, move, named, paths, relook, retitle, run, START } from "./changes.ts"
import { Kanban } from "./kanban.ts"

type Rule = Board.Binding<Kanban>
const docsOf = (m: Kanban) => Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === "docs"))
const TICKET = "/cards/docs/ticket"
/** The card docs's ticket written. */
const ticket = (value: string): Patch.Patch => [{ op: "add", path: TICKET, value }]

/** A card in Done carries the ticket "shipped". */
const shipped: Rule = (m) => {
  const docs = docsOf(m)
  return docs?.column === "done" && docs.ticket !== "shipped" ? Option.some(ticket("shipped")) : Option.none()
}
/** The card docs's name is in capitals. */
const capitals: Rule = (m) => {
  const name = docsOf(m)?.name ?? ""
  return name === String.toUpperCase(name) ? Option.none() : Option.some(retitle(String.toUpperCase(name)))
}
/** A card goes with its column. */
const follows: Rule = (m) => {
  const cards = Array.filter(m.cards, (c) => Array.some(m.columns, (col) => col.id === c.column))
  return cards.length === m.cards.length ? Option.none() : Option.some(Kanban.differ.diff(m, { ...m, cards }))
}
/** Never settled: one more on the ticket each time it is asked. */
const counts: Rule = (m) => Option.some(ticket(`${Number(docsOf(m)?.ticket ?? 0) + 1}`))

describe("a rule's answer to a change", () => {
  it.effect("lands in the change's commit, event and undo step, and the page is asked once, about both", () =>
    run(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const { board, events, state } = yield* kanban({
        bindings: [shipped],
        accept: (change) =>
          Effect.sync(() => {
            const next = change.target === "model" ? docsOf(change.next) : undefined
            asked.push([paths(change.patch), next?.column, next?.ticket])
            return Board.accepted
          })
      })
      expect(yield* board.edit(move("done"))).toBe(1)
      const both = ["/cards/docs/column", TICKET]
      expect(asked).toEqual([[both, "done", "shipped"]])
      expect(Array.map(Array.filter(yield* events, isEdited), (e) => [e.version, paths(e.patch)])).toEqual([[1, both]])
      yield* board.undo
      expect((yield* state).model).toEqual(Kanban.guide.example)
      expect((yield* state).canUndo).toBe(false)
      yield* board.redo
      expect([docsOf((yield* state).model)?.column, docsOf((yield* state).model)?.ticket]).toEqual(["done", "shipped"])
    })))

  it.effect("on the very field the change wrote goes back in one undo, past what the change left there", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ bindings: [capitals] })
      yield* board.edit(retitle("ship it"))
      expect(named((yield* state).model).title).toBe("SHIP IT")
      yield* board.undo
      expect(named((yield* state).model)).toEqual(START)
    })))

  it.effect("is asked for again until no rule wants more: one rule's answer sets off the other's", () =>
    run(Effect.gen(function*() {
      // Asked first of a card in Done with no ticket, `noted` has nothing to say until `shipped` has answered.
      const noted: Rule = (m) =>
        docsOf(m)?.ticket === "shipped" && docsOf(m)?.assigned !== "nobody"
          ? Option.some([{ op: "replace", path: "/cards/docs/assigned", value: "nobody" }])
          : Option.none()
      const { board, events } = yield* kanban({ bindings: [noted, shipped] })
      yield* board.edit(move("done"))
      expect(Array.map(Array.filter(yield* events, isEdited), (e) => paths(e.patch))).toEqual([
        ["/cards/docs/column", TICKET, "/cards/docs/assigned"]
      ])
    })))

  it.effect("yields to an earlier rule's where both write one place, and is asked again on what that left", () =>
    run(Effect.gen(function*() {
      const wants = (value: string): Rule => (m) =>
        docsOf(m)?.ticket === undefined ? Option.some(ticket(value)) : Option.none()
      const { board, events, state } = yield* kanban({ bindings: [wants("first"), wants("second")] })
      yield* board.edit(move("done"))
      expect(docsOf((yield* state).model)?.ticket).toBe("first")
      expect(Array.map(Array.filter(yield* events, isEdited), (e) => e.patch.length)).toEqual([2])
    })))

  it.effect("lands whole where it says one thing twice: two cards of one key go", () =>
    run(Effect.gen(function*() {
      // Neither card has an id, so each goes by its place, the second by the first's once that is gone.
      const twice: Kanban = {
        columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
        cards: [{ name: "one", column: "todo" }, { name: "two", column: "todo" }, { name: "three", column: "done" }]
      }
      const gone: Rule = (m) =>
        m.columns[0]?.name === "Closed" && m.cards.length === 3
          ? Option.some([{ op: "remove", path: "/cards/0" }, { op: "remove", path: "/cards/0" }])
          : Option.none()
      const { board, state } = yield* kanban({ bindings: [gone] }, twice)
      yield* board.edit([{ op: "replace", path: "/columns/todo/name", value: "Closed" }])
      expect(Array.map((yield* state).model.cards, (c) => c.name)).toEqual(["three"])
    })))

  it.effect("lands whole where it adds more cards than the times a rule is asked", () =>
    run(Effect.gen(function*() {
      const names = Array.makeBy(12, (i) => `card ${i}`)
      const fills: Rule = (m) =>
        docsOf(m)?.column === "done" && m.cards.length === 2
          ? Option.some(Array.map(names, (name) => ({ op: "add", path: "/cards/-", value: { name, column: "todo" } })))
          : Option.none()
      const { board, state } = yield* kanban({ bindings: [fills] })
      expect(yield* board.edit(move("done"))).toBe(1)
      expect(Array.map((yield* state).model.cards, (c) => c.name)).toEqual([
        "Write the docs",
        "Parse the grammar",
        ...names
      ])
      yield* board.undo
      expect((yield* state).model).toEqual(Kanban.guide.example)
    })))

  it.effect("of a rule that never settles is asked for eight times", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ bindings: [counts] })
      expect(yield* board.edit(move("done"))).toBe(1)
      expect(docsOf((yield* state).model)?.ticket).toBe("8")
      yield* board.undo
      expect((yield* state).model).toEqual(Kanban.guide.example)
    })))

  it.effect("is not asked of a new look", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban({ bindings: [counts] })
      yield* board.restyle(relook("mine"))
      yield* board.restyle(accent("#aa0000"))
      expect((yield* state).model).toBe(Kanban.guide.example)
      expect(Array.filter(yield* events, isEdited)).toEqual([])
    })))

  it.effect("that does not apply refuses the change it answers, with why", () =>
    run(Effect.gen(function*() {
      const lost: Rule = (m) => docsOf(m)?.column === "done" ? Option.some(retitleOf("nobody")) : Option.none()
      const { board, events, state } = yield* kanban({ bindings: [lost] })
      const error = yield* Effect.flip(board.edit(move("done")))
      expect((yield* state).version).toBe(0)
      const why = Result.getOrThrow(Result.flip(Patch.apply(Kanban)(moved, retitleOf("nobody"))))
      expect(error.problems).toEqual(why.problems)
      expect(Array.map(Array.filter(yield* events, isRefused), (e) => [e.patch, e.problems])).toEqual([
        [move("done"), why.problems]
      ])
    })))
})

const retitleOf = (card: string): Patch.Patch => [{ op: "replace", path: `/cards/${card}/name`, value: "x" }]
/** The guide's model with the card docs in Done. */
const moved: Kanban = {
  ...Kanban.guide.example,
  cards: Array.map(Kanban.guide.example.cards, (c) => (c.id === "docs" ? { ...c, column: "done" } : c))
}

describe("a change that leaves a part pointing nowhere", () => {
  const close: Patch.Patch = [{ op: "remove", path: "/columns/todo" }]

  it.effect("lands where a rule mends it: the card goes with its column, in one step", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban({ bindings: [follows] })
      expect(yield* board.edit(close)).toBe(1)
      const { cards, columns } = (yield* state).model
      expect([Array.map(columns, (c) => c.id), Array.map(cards, (c) => c.name)]).toEqual([["done"], [
        "Parse the grammar"
      ]])
      const told = Array.filter(yield* events, isEdited)
      expect(Array.map(told, (e) => [e.version, e.patch[0]])).toEqual([[1, close[0]]])
      yield* board.undo
      expect(Equal.equals((yield* state).model, Kanban.guide.example)).toBe(true)
    })))

  const unmended: ReadonlyArray<readonly [string, ReadonlyArray<Rule>, Patch.Patch]> = [
    ["no rule stands", [], close],
    ["the rules hold their peace", [shipped], close],
    ["what they answer mends nothing", [() => Option.some(retitle("still there"))], close],
    // Renaming nobody is no loose end: it names a card that never was.
    ["it is wrong for another reason", [follows, counts], [...close, ...retitleOf("nobody")]],
    ["it is wrong for another reason too", [follows, counts], [
      ...close,
      { op: "replace", path: "/cards/docs/priority", value: "Middling" }
    ]]
  ]
  for (const [when, bindings, patch] of unmended) {
    it.effect(`is refused with the problems it has alone where ${when}`, () =>
      run(Effect.gen(function*() {
        const { board, events, state } = yield* kanban({ bindings })
        const alone = Result.getOrThrow(Result.flip(Patch.apply(Kanban)(Kanban.guide.example, patch)))
        expect((yield* Effect.flip(board.edit(patch))).problems).toEqual(alone.problems)
        expect((yield* state).model).toBe(Kanban.guide.example)
        expect(Array.map(yield* events, (e) => isRefused(e) ? e.problems : e._tag)).toEqual([alone.problems])
      })))
  }
})
