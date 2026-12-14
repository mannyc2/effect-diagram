/** The drag engine's feel laws from outside, through `effect-diagram/DragTesting`: cases in, one result per law out. */
import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as DragTesting from "effect-diagram/DragTestingV1"
import * as Drag from "effect-diagram/DragV1"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Hand, PlainHand, tipAt, turned } from "./dial.ts"
import { branching, free, nested } from "./drag-models.ts"

const LAWS: ReadonlyArray<DragTesting.Law> = ["reach", "still", "small", "follow", "blend", "order", "escape"]
const cases = (models: ReadonlyArray<Model>) =>
  Effect.forEach(models, (model) => Effect.map(Draw.draw(Flowchart, model), ({ scene }) => ({ model, scene })), {
    concurrency: 1
  })
const checked = (results: ReadonlyArray<DragTesting.Result>, law: DragTesting.Law) =>
  Option.getOrUndefined(Array.findFirst(results, (r) => r.law === law))?.checked
const label = (id: string, value: string): Drag.Choice => ({
  key: `label:${id}`,
  gesture: "custom",
  label: value,
  patch: [{ op: "replace", path: `/nodes/${id}/label`, value }],
  layout: []
})

layer(Testing.TestTextMetrics.layer())("DragTesting.feel", (it) => {
  it.effect("one result per law, in order, each kept, and the same for the same cases", () =>
    Effect.gen(function*() {
      const target = Draw.dragTargetV1(Flowchart)
      const runs = yield* cases([branching(6), nested(6), branching(9)] as ReadonlyArray<Model>)
      const results = yield* DragTesting.feel(target, runs)
      expect(Array.map(results, (r) => r.law)).toEqual(LAWS)
      expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      // One drop per case.
      expect(checked(results, "reach")).toBe(runs.length)
      expect(checked(results, "small")).toBeGreaterThan(0)
      expect(yield* DragTesting.feel(target, runs)).toEqual(results)
    }))

  it.effect("no cases: every law kept, none checked", () =>
    Effect.gen(function*() {
      const results = yield* DragTesting.feel(Draw.dragTargetV1(Flowchart), [])
      expect(results).toEqual(Array.map(LAWS, (law) => ({ law, ok: true, checked: 0 })))
    }))

  it.effect("checks a free layout's vary, and a page's drags over the type's", () =>
    Effect.gen(function*() {
      const target = Draw.dragTargetV1(Flowchart)
      // A free layout pins a dragged node: a vary, which `follow` checks.
      const pinned = yield* cases([free(5), free(7)] as ReadonlyArray<Model>)
      expect(checked(yield* DragTesting.feel(target, pinned), "follow")).toBeGreaterThan(0)
      // A laid-out flowchart has no `between`; a page's drags blending two states give `blend` its checks.
      const runs = yield* cases([branching(6), nested(6)] as ReadonlyArray<Model>)
      expect(checked(yield* DragTesting.feel(target, runs), "blend")).toBe(0)
      const page: Drag.Override<Model> = () =>
        Drag.between([Drag.fixed(label("n0", "A")), Drag.fixed(label("n1", "B"))])
      const blended = yield* DragTesting.feel(target, runs, { drag: page })
      expect(Array.filter(blended, (r) => !r.ok)).toEqual([])
      expect(checked(blended, "blend")).toBeGreaterThan(0)
    }))

  it.effect("small: a whenFar inside the spec switches at its own gap, not the 48 px of one at the root", () =>
    Effect.gen(function*() {
      const target = Draw.dragTargetV1(PlainHand)
      const runs = yield* Effect.forEach(
        [0, 30, 60, 90, 0, 45],
        (turn) => Effect.map(Draw.draw(PlainHand, { turn }), ({ scene }) => ({ model: { turn }, scene })),
        { concurrency: 1 }
      )
      // The nearer of no turn and a quarter turn, back to where the hand was past 12 px, every drop mapped as a page
      // that saves its drops maps them: the whenFar under the onDrop, not at the spec's root.
      const poses = Drag.closest<Hand>([
        Drag.fixed(turned(0), { guess: tipAt(0) }),
        Drag.fixed(turned(90), { guess: tipAt(90) })
      ])
      const page: Drag.Override<Hand> = (generated) =>
        poses.pipe(Drag.whenFar(generated.stay, { gap: 12 }), Drag.onDrop((choice) => choice))
      const results = yield* DragTesting.feel(target, runs, { drag: page })
      expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      expect(checked(results, "small")).toBeGreaterThan(0)
    }))
})
