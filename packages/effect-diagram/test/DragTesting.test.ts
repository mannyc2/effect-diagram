/**
 * The drag engine's feel laws from outside, through `effect-diagram/DragTesting`: cases in, one result per law out, on
 * a diagram as a drag's target (`DragTarget.make`). A free layout's node drags by a vary, which `follow` checks; a
 * laid-out flowchart has no continuous state, so `blend` has nothing there, and a page's `between` over a free layout's
 * moves gives it its checks; and `small` runs over a `whenFar` under the spec's root. The suite's own shape (one result
 * per law, in order; the same verdict for the same seed; none for no cases) is `laws/drag-feel-laws.test.ts`'s.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { type Hand, PlainHand, tipAt, turned } from "./dial.ts"
import { branching, free, nested } from "./drag-models.ts"

/** Each model drawn as a drag starts from it. */
const cases = <M, E>(diagram: Diagram.Diagram<M, E>, models: ReadonlyArray<M>) =>
  Effect.forEach(models, (state) => Effect.map(Diagram.drawTotal(diagram, state), ({ scene }) => ({ state, scene })), {
    concurrency: 1
  })

/** The one law's verdict, held having checked something. */
const holds = (result: DragTesting.Result | undefined) => {
  expect(result?.message).toBeUndefined()
  expect(result?.ok).toBe(true)
  expect(result?.checked).toBeGreaterThan(0)
}

describe("DragTesting.feel on a diagram's drags", () => {
  /**
   * A node keeps its grabbed point under the pointer as far as its pin reaches, and past that where the pin stops: the
   * pin keeps n0's box in the engine's frame, its x stopped at 35 by the frame's left edge. At rest there, 40 screen px
   * past its anchors at zoom 0.5, each solve, corrected by the last landed render, whose pin is rounded to a tenth of
   * a px, answered new numbers, the pin's y 84.5943, 84.5629, 84.5314, then 84.6000 and round again (REST_CYCLE,
   * `./drag/diagnosed-varies.test.ts`): a render landed at every sample at rest and faded in, the preview drawing
   * edges/n0->n1 2.25 px from its render. Since M5 a correction within a render's rounding, a tenth of a px, is none
   * (land.ts `ROUNDING`), and `follow` holds. Before its sixth round drew n0 where the pin stops
   * (PAST_REACH), the preview drew it 28.28 px off.
   */
  it.effect("follow holds on a free layout's vary, past its reach and at rest there too", () =>
    Effect.gen(function*() {
      const pinned = yield* cases(Flowchart, [free(5), free(7)] as ReadonlyArray<Model>)
      const [result] = yield* DragTesting.feel(DragTarget.make(Flowchart), pinned, { laws: ["follow"] })
      holds(result)
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))

  it.effect("blend has nothing on a laid-out flowchart, and holds on a page's between over a free layout's moves", () =>
    Effect.gen(function*() {
      const laid = yield* cases(Flowchart, [branching(6), nested(6)] as ReadonlyArray<Model>)
      const [plain] = yield* DragTesting.feel(DragTarget.make(Flowchart), laid, { laws: ["blend"] })
      expect(plain).toMatchObject({ ok: false, checked: 0, message: "blend checked nothing: no case reached it" })
      // Between where the node is and each place its free move nudges it to: no text changes, so every mark can glide.
      const page: Diagram.Override<Model> = (generated) =>
        generated.move === undefined
          ? generated.all
          : Drag.between([
            generated.stay,
            ...Array.map(Drag.reach(generated.move), (choice) => Drag.fixed<Model, Diagram.Choice>(choice))
          ])
      const pinned = yield* cases(Flowchart, [free(5), free(7)] as ReadonlyArray<Model>)
      const [blended] = yield* DragTesting.feel(DragTarget.make(Flowchart, { drag: page }), pinned, {
        laws: ["blend"]
      })
      holds(blended)
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))

  it.effect(
    "small holds over a whenFar under the spec's root",
    () =>
      Effect.gen(function*() {
        const runs = yield* cases(PlainHand, Array.map([0, 30, 60, 90, 0, 45], (turn): Hand => ({ turn })))
        // The nearer of no turn and a quarter turn, back to where the hand was past 16 px and near again within 8 (a
        // band as wide as the stickiness), every drop mapped as a page that saves its drops maps them.
        const poses = Drag.closest<Hand, Diagram.Choice>([
          Drag.fixed(turned(0), { guess: tipAt(0) }),
          Drag.fixed(turned(90), { guess: tipAt(90) })
        ])
        const page: Diagram.Override<Hand> = (generated) =>
          poses.pipe(
            Drag.whenFar(generated.stay, { gapIn: 8, gapOut: 16 }),
            Drag.onDrop((choice: Diagram.Choice) => choice)
          )
        const [result] = yield* DragTesting.feel(DragTarget.make(PlainHand, { drag: page }), runs, {
          laws: ["small"]
        })
        holds(result)
      }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))
  )
})
