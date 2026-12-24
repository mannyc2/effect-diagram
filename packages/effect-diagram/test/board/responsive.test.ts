/**
 * A board given no width keeps every form of its document for a view given none to draw until it measures its box
 * (`ViewAdapter.forms`), drawn where the document changes, never on the read: the read is plain, part of a view's
 * render, and a draw may wait (a face loaded for the text's measure, a solver that runs elsewhere).
 *
 * Worked on the guide's flowchart (Write the model, Check, Draw), its text measured by the test's measure prepared only
 * after a wait, a promise that resolves, so every draw under it suspends. The board's forms are what
 * `Diagram.responsive` draws from 320 to 1440 px in its look: two, top to bottom from 320 px (165 by 272) and left to
 * right from 325 px (374 by 72). After an edit that renames Write the model to Write the model down in full, the forms
 * are the renamed model's: top to bottom from 320 px (200 by 292), left to right from 399 px (465 by 72). Once the
 * board takes a width, a view draws its scene, and the board keeps no forms.
 *
 * Shown failing on the board as it was, which drew the forms on the read with `Effect.runSync`: under a measure that
 * waits, the read dies (`AsyncFiberError`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { isText } from "../tags.ts"

const model = Flowchart.guide.example as FlowModel

/** Write the model renamed, longer. */
const RENAMED: Patch.Patch = [{ op: "replace", path: "/nodes/write/label", value: "Write the model down in full" }]

/** The test's measure, prepared only after a wait: every draw under it suspends. */
const waiting = Layer.succeed(
  Text.TextMetrics,
  Text.TextMetrics.of({
    prepare: (fonts) =>
      Effect.andThen(Effect.promise(() => Promise.resolve()), Testing.TestTextMetrics.make().prepare(fonts))
  })
)

/** A form as the answers read it: the width it starts at, its scene's size and the words it draws. */
const read = (forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>) =>
  Array.map(forms, (f) => [
    f.from,
    f.scene.width,
    f.scene.height,
    Array.flatMap(f.scene.marks, (m) => (isText(m) ? [Array.join(m.lines, " ")] : []))
  ])

/** The width each form starts at and its scene's size, as the answers give them by hand. */
const sizes = (forms: ReturnType<typeof read>) => Array.map(forms, ([from, width, height]) => [from, width, height])

/** The forms `Diagram.responsive` draws for a model in the board's look, as the answers read them. */
const responsive = (board: Board.Board<FlowModel>, m: FlowModel) =>
  Effect.gen(function*() {
    const { look } = yield* SubscriptionRef.get(board.state)
    const all = yield* Diagram.responsive(Flowchart, m, { look, min: 320, max: 1440 })
    return read(Array.map(all, (d) => ({ from: d.from, scene: d.drawn.scene })))
  })

describe("a board given no width keeps its forms, drawn where its document changes", () => {
  it.effect("under a measure that waits: the forms of the model, then of the renamed model, then none once sized", () =>
    Effect.gen(function*() {
      const board = yield* Board.make(Flowchart, model)
      const first = read(board.viewAdapter.forms())
      expect(sizes(first)).toEqual([[320, 165, 272], [325, 374, 72]])
      expect(first).toEqual(yield* responsive(board, model))
      yield* board.edit(RENAMED)
      const second = read(board.viewAdapter.forms())
      expect(sizes(second)).toEqual([[320, 200, 292], [399, 465, 72]])
      expect(second).toEqual(yield* responsive(board, (yield* SubscriptionRef.get(board.state)).model))
      yield* board.resize(400)
      expect(board.viewAdapter.forms()).toEqual([])
    }).pipe(Effect.scoped, Effect.provide(waiting)))
})
