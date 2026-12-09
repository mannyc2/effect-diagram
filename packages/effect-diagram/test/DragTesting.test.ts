/** The drag engine's feel laws from outside, through `effect-diagram/DragTesting`: cases in, one result per law out. */
import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { branching, free, nested } from "./drag-models.ts"

const LAWS: ReadonlyArray<DragTesting.Law> = ["reach", "still", "small", "follow", "blend", "order", "escape"]
const cases = (models: ReadonlyArray<Model>) =>
  Effect.forEach(models, (model) => Effect.map(Draw.draw(Flowchart)(model), ({ scene }) => ({ model, scene })), {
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
      const target = Draw.draggable(Flowchart)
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
      const results = yield* DragTesting.feel(Draw.draggable(Flowchart), [])
      expect(results).toEqual(Array.map(LAWS, (law) => ({ law, ok: true, checked: 0 })))
    }))

  it.effect("checks a free layout's vary, and a page's drags over the type's", () =>
    Effect.gen(function*() {
      const target = Draw.draggable(Flowchart)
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
})
