/**
 * What the types that run across or down say their wide form needs: a wide form that cannot fit is passed by, and the
 * drawing, with what each form is said to need, is the one the full ladder gives.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Testing from "@effect-diagram/testing/testing"
import * as Text from "@effect-diagram/text/Text"
import type { EventModeling } from "@effect-diagram/types/types/eventmodeling"
import { mermaid as eventmodeling } from "@effect-diagram/types/types/eventmodeling/mermaid"
import { mermaid as kanban } from "@effect-diagram/types/types/kanban/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import events from "../../effect-diagram/test/corpus/eventmodeling-docs.json" with { type: "json" }
import boards from "../../effect-diagram/test/corpus/kanban-docs.json" with { type: "json" }

/** Frames of one id, which `check` refuses and `draw` is not asked to: they share a column. */
const TWICE: EventModeling = {
  frames: [
    { id: "1", kind: "ui", entity: "Cart" },
    { id: "2", kind: "command", entity: "Add item" },
    { id: "2", kind: "event", entity: "Item added" },
    { id: "3", kind: "readmodel", entity: "Cart items" }
  ]
}

/** The widths at which a model's wide form is drawn, and is not, each drawing held against one told no needs. */
const passes = Effect.fnUntraced(function*<M>(diagram: Diagram.Diagram<M>, docs: ReadonlyArray<M>) {
  const models = [...docs, ...yield* Arbitrary.sampleEffect(Testing.arbitrary(diagram), { count: 40, seed: 5 })]
  let laid = 0
  const counted: Diagram.Diagram<M> = {
    ...diagram,
    drawing: (model, attempt) => {
      laid++
      return diagram.drawing(model, attempt)
    }
  }
  const full = { ...counted, forms: Array.map(diagram.forms, ({ needs: _, ...form }) => form) }
  const saved: Array<number> = []
  for (const model of models) {
    for (const width of [240, 390, 660, 816, 1440]) {
      laid = 0
      const told = yield* Diagram.draw(counted, model, { width })
      const once = laid
      laid = 0
      expect(told).toEqual(yield* Diagram.draw(full, model, { width }))
      saved.push(laid - once)
    }
  }
  return saved
})

layer(Text.layerBuiltin)("the forms across and down", (it) => {
  it.effect("kanban passes its columns across by where they cannot fit", () =>
    Effect.gen(function*() {
      const saved = yield* passes(
        kanban.diagram,
        Array.map(boards, (text) => Result.getOrThrow(Mermaid.read([kanban])(text)).model)
      )
      expect([saved.includes(1), saved.includes(0)]).toEqual([true, true])
    }))

  it.effect("event modeling passes its frames across by where they cannot fit", () =>
    Effect.gen(function*() {
      const saved = yield* passes(
        eventmodeling.diagram,
        [...Array.map(events, (text) => Result.getOrThrow(Mermaid.read([eventmodeling])(text)).model), TWICE]
      )
      expect([saved.includes(1), saved.includes(0)]).toEqual([true, true])
    }))
})
