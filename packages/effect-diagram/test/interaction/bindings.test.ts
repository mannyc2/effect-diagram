/**
 * Suite 3 of the interaction laws (`InteractionLaws`, spec 04 §4.2): a board keeps its bindings after any edit, their
 * reactions landed to a fixpoint in the edit's own commit and undo step (`bindingHoldsLaw`), and a key made between two
 * others sorts between them (`keyBetweenOrderedLaw`). Each passes on the real board and on `Order.keyBetween`, and
 * rejects its planted mutant: a board whose bindings react one round only, and a `keyBetween` that answers the key
 * below at the list's end.
 *
 * The flowchart's two bindings need two rounds after an edit that writes the first node's label in small letters: the
 * first round puts the label in capitals and the title to the label as it was, the second the title to the capitals.
 */
import * as Order from "@effect-diagram/doc/Order"
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Boards from "../../../board/src/internal/board/board.ts"

const { InteractionLaws } = Testing

/** The patch that makes `model` into `next`: none when they are the same. */
const towards = (model: FlowModel, next: FlowModel): Option.Option<Patch.Patch> =>
  Option.liftPredicate(Flowchart.differ.diff(model, next), Array.isReadonlyArrayNonEmpty)

/** The first node's label, where it has one. */
const firstLabel = (model: FlowModel) => Option.flatMap(Array.head(model.nodes), (n) => Option.fromUndefinedOr(n.label))

const FIRST = { collection: "nodes", id: "write" }
const TITLE = { collection: "model", id: "title" }

/** The first node's label is written in capitals. */
const capitals: Board.Binding<FlowModel> = {
  type: "capitals",
  from: FIRST,
  to: FIRST,
  react: (model) =>
    Option.flatMap(firstLabel(model), (label) =>
      towards(model, {
        ...model,
        nodes: Array.map(model.nodes, (n, i) => (i === 0 ? { ...n, label: String.toUpperCase(label) } : n))
      }))
}

/** The title is the first node's label. */
const titled: Board.Binding<FlowModel> = {
  type: "titled",
  from: FIRST,
  to: TITLE,
  react: (model) => Option.flatMap(firstLabel(model), (label) => towards(model, { ...model, title: label }))
}

const bindings = [capitals, titled]

const board: Testing.InteractionLaws.BoardMaker<FlowModel, Text.TextMetrics> = (model, options) =>
  Board.makeRecorded(Flowchart)(model, options)

/** Broken: a board whose bindings react one round after an edit, not to a fixpoint. */
const onceOnly: Testing.InteractionLaws.BoardMaker<FlowModel, Text.TextMetrics> = (model, options) =>
  Boards.makeRecorded(Flowchart, model, options, { rounds: 1 })

/** Broken: at the list's end, the key below itself. */
const sameAtEnd = (before: Option.Option<Order.OrderKey>, after: Option.Option<Order.OrderKey>): Order.OrderKey =>
  Option.isSome(before) && Option.isNone(after) ? before.value : Order.keyBetween(before, after)

describe("InteractionLaws, suite 3: bindings and order keys", () => {
  it.effect("bindingHoldsLaw holds on the board, and fails on one whose bindings react one round", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.bindingHoldsLaw(Flowchart, bindings, board)).toEqual({
        law: "bindingHoldsLaw",
        ok: true
      })
      const once = yield* InteractionLaws.bindingHoldsLaw(Flowchart, bindings, onceOnly)
      expect([once.ok, once.message]).toEqual([false, expect.stringContaining("titled still reacts")])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("keyBetweenOrderedLaw holds on Order.keyBetween, and fails on one that answers the key below at the end", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyBetweenOrderedLaw(Order.keyBetween)).toEqual({
        law: "keyBetweenOrderedLaw",
        ok: true
      })
      const same = yield* InteractionLaws.keyBetweenOrderedLaw(sameAtEnd)
      expect([same.ok, same.message]).toEqual([false, expect.stringContaining("not between them")])
    }))
})
