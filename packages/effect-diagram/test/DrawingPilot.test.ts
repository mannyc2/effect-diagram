/**
 * Contract C1 at work (D1's pilot): a drawing may give a visual, which `draw` prepares, so the drawing's preparation
 * is `Visual.prepare`'s and Stage 2 reaches its parts by key; a type still on its scene hands on the scene standing as
 * one; and `DrawAttempt.previous` is the last drawing's preparation.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { StateDiagram } from "effect-diagram/types/state"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isRect } from "./tags.ts"

const two = { nodes: [{ id: "a", label: "Start" }, { id: "b", label: "End" }], edges: [{ from: "a", to: "b" }] }
const half = { opacities: new Map([["nodes/a", 0.5]]) }

/** A drawing that keeps the last drawing it is given and draws a 40 by 20 box. */
const probe = (seen: Array<Diagram.DrawAttempt["previous"]>): Diagram.Drawable<unknown> => ({
  name: "probe",
  forms: [],
  engines: [],
  drawing: (_, env) => {
    seen.push(env.previous)
    return Effect.succeed(Visual.rect({ width: 40, height: 20 }))
  }
})

describe("a drawing given as a visual (C1)", () => {
  it.effect("flowchart hands on Visual.prepare's preparation: half of node a's opacity is a group round its card", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(Flowchart, two)
      expect(Visual.evaluate(drawn.prepared)).toBe(drawn.scene)
      const lit = Visual.evaluate(drawn.prepared, half)
      // The card is the run of marks drawing nodes/a; its label is painted after b's card, a run of its own.
      expect(lit.groups).toEqual([{ id: "nodes/a", opacity: 0.5 }])
      expect(Array.map(lit.marks, (m) => [m.id, m.group])).toEqual([
        ["edges/a->b", undefined],
        ["edges/a->b#head0", undefined],
        ["nodes/a", "nodes/a"],
        ["nodes/b", undefined],
        ["nodes/a#label", undefined],
        ["nodes/b#label", undefined]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a part's box is its marks': node a's card, 16 px in from the corner", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(Flowchart, two)
      const card = Array.findFirst(drawn.scene.marks, (m) => m.id === "nodes/a")
      expect(Option.isSome(card) && isRect(card.value)).toBe(true)
      const rect = Option.isSome(card) && isRect(card.value) ? card.value : undefined
      // The margin is 16 px each way; the card's whole-pixel corner and reach are its own.
      expect(rect && [rect.x, rect.y]).toEqual([16, 16])
      expect(drawn.prepared.boxOf("nodes/a")).toEqual(
        expect.objectContaining({ value: { x: 16, y: 16, width: rect?.width, height: rect?.height } })
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a type still on its scene hands the scene on as its preparation: Stage 2 gives it at rest", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(StateDiagram, StateDiagram.guide.example)
      expect(Visual.evaluate(drawn.prepared, half)).toBe(drawn.scene)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a drawing of a box is drawn at its size, and gets the last drawing's preparation as previous", () =>
    Effect.gen(function*() {
      const seen: Array<Diagram.DrawAttempt["previous"]> = []
      const first = yield* Diagram.draw(probe(seen), 0)
      const [box] = first.scene.marks
      expect([first.scene.width, first.scene.height, first.scene.marks.length]).toEqual([40, 20, 1])
      expect(isRect(box) && [box.x, box.y, box.width, box.height]).toEqual([0, 0, 40, 20])
      yield* Diagram.draw(probe(seen), 0, { previous: first.prepared })
      yield* Diagram.draw(probe(seen), 0, { previous: first.scene })
      expect(seen[0]).toBeUndefined()
      expect(seen[1]).toBe(first.prepared)
      // A scene given stands as a preparation: its scene is the one given.
      expect(seen[2]?.scene).toBe(first.scene)
      expect(Scene.isScene(seen[2]?.scene)).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))
})
