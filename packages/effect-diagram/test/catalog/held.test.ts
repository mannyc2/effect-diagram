/**
 * The held part's key once a choice is drawn (`DragTarget.heldAfter`), for a part known by its place: a kanban's card
 * with no id is keyed by its index among the cards (`cards/#1`), so an `order` move that puts it elsewhere in the list
 * gives it the key of its new place, while a card with an id keeps its key. What the engine and `Drag.targetOf` look
 * for in a choice's drawing, so a wrong key finds another card there, or none.
 *
 * Worked by hand for three cards in one column, each pressed in turn: the order each move leaves (`Put B before A`
 * leaves B, A, C) and the key of the held card's place there (B first: `cards/#0`), under which the move's drawing
 * shows the held card's name. Then with a card that has an id among them, and with one whose id is a number, which
 * the moves' index tokens step round (`2` names that card, so index 2 is written `##2`).
 *
 * Each table is checked on `DragTarget.make(Kanban)` and shown failing on a target whose held card keeps its key
 * across an order move.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Kanban, type Model_ } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { rejects } from "../stage/kit.ts"
import { isText } from "../tags.ts"

type Model = Model_

/** A press at a card's middle: a card has no ends. */
const BODY: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** One column of cards, each named and some with ids. */
const column = (cards: ReadonlyArray<{ readonly id?: string; readonly name: string }>): Model => ({
  columns: [{ id: "todo", name: "Todo" }],
  cards: Array.map(cards, (c) => ({ ...c, column: "todo" }))
})

/** The name a drawing shows under a card's key: the lines of its label. */
const nameUnder = (scene: Scene.Scene, key: string): string =>
  Option.match(Array.findFirst(Array.filter(scene.marks, isText), (m) => m.part === key && m.role === "label"), {
    onNone: () => "nothing",
    onSome: (m) => Array.join(m.lines, " ")
  })

/**
 * Each order move offered for a press on `part`, in the keyboard's order: its label, the cards' names in the order it
 * leaves, the held card's key there, and the name the move's drawing shows under that key.
 */
const moves = (target: Diagram.DragTarget<Model>, model: Model, part: string) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Kanban, model)
    const ref = Option.getOrThrow(Part.fromKey(part))
    const order = DragTarget.generate(Kanban, model, scene, ref).order
    return yield* Effect.forEach(order === undefined ? [] : Drag.reach(order), (choice) =>
      Effect.gen(function*() {
        const next = Option.getOrThrow(target.apply(model, choice))
        const key = target.heldAfter?.(part, choice, BODY, model) ?? part
        const drawn = yield* target.render(next, scene)
        return [choice.label, Array.map(next.cards, (c) => c.name), key, nameUnder(drawn, key)]
      }), { concurrency: 1 })
  })

/** The tables worked by hand: for each model, each card pressed and what each of its order moves leaves. */
const TABLES: ReadonlyArray<readonly [Model, ReadonlyArray<readonly [string, ReadonlyArray<unknown>]>]> = [
  [column([{ name: "A" }, { name: "B" }, { name: "C" }]), [
    ["cards/#0", [
      ["Put A before C", ["B", "A", "C"], "cards/#1", "A"],
      ["Put A after C", ["B", "C", "A"], "cards/#2", "A"]
    ]],
    ["cards/#1", [
      ["Put B before A", ["B", "A", "C"], "cards/#0", "B"],
      ["Put B after C", ["A", "C", "B"], "cards/#2", "B"]
    ]],
    ["cards/#2", [
      ["Put C before A", ["C", "A", "B"], "cards/#0", "C"],
      ["Put C before B", ["A", "C", "B"], "cards/#1", "C"]
    ]]
  ]],
  // A card with an id keeps it wherever it goes; one with none takes its new place's key.
  [column([{ id: "x", name: "X" }, { name: "B" }, { name: "C" }]), [
    ["cards/x", [
      ["Put X before C", ["B", "X", "C"], "cards/x", "X"],
      ["Put X after C", ["B", "C", "X"], "cards/x", "X"]
    ]],
    ["cards/#1", [
      ["Put B before X", ["B", "X", "C"], "cards/#0", "B"],
      ["Put B after C", ["X", "C", "B"], "cards/#2", "B"]
    ]]
  ]],
  // The id `2` names the first card: index 2 is no plain token while it does, and `#2` is C's own key.
  [column([{ id: "2", name: "Two" }, { name: "B" }, { name: "C" }]), [
    ["cards/#1", [
      ["Put B before Two", ["B", "Two", "C"], "cards/#0", "B"],
      ["Put B after C", ["Two", "C", "B"], "cards/#2", "B"]
    ]],
    ["cards/#2", [
      ["Put C before Two", ["C", "Two", "B"], "cards/#0", "C"],
      ["Put C before B", ["Two", "C", "B"], "cards/#1", "C"]
    ]]
  ]]
]

/** Every table checked on `target`. */
const tables = (target: Diagram.DragTarget<Model>) =>
  Effect.forEach(
    TABLES,
    ([model, presses]) =>
      Effect.forEach(presses, ([part, expected]) =>
        Effect.map(moves(target, model, part), (got) =>
          expect([part, got]).toEqual([part, expected])), {
        concurrency: 1
      }),
    { concurrency: 1 }
  )

const real = DragTarget.make(Kanban)

/** Broken: a target whose held card keeps its key across an order move, as one keyed by its id does. */
const keyKept: Diagram.DragTarget<Model> = {
  ...real,
  heldAfter: (part, choice, grab, state) =>
    choice.gesture === "order" ? part : real.heldAfter?.(part, choice, grab, state) ?? part
}

describe("DragTarget.heldAfter: a card known by its place takes its new place's key once an order move draws", () => {
  it.effect("three cards, one with an id, and one whose id is a number, each pressed, each move worked by hand", () =>
    Effect.gen(function*() {
      yield* tables(real)
      yield* rejects(tables(keyKept))
    }).pipe(Effect.provide(Testing.fixedText())))
})
