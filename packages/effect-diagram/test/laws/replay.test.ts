/**
 * A law checks its models as a property: a failure shrinks to a small model that still breaks the law, and carries a
 * token that checks that model again. The mutant passes on the guide example (three nodes, and four in the input with
 * a duplicate that `drawTotal` salvages) and throws past four.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import { drawing, Model, options } from "../toy.ts"

/** A drawing that throws on a model of more than four nodes. */
const Crowded = Diagram.make(Model, {
  ...options,
  name: "toy-crowded",
  drawing: (model, context) => {
    if (model.nodes.length > 4) throw new Error(`${model.nodes.length} nodes`)
    return drawing(model, context)
  }
})

describe("a law checks, not samples", () => {
  it.effect("a failure shrinks to a small model and replays from its token", () =>
    Effect.gen(function*() {
      const first = yield* Testing.drawTotal(Crowded)
      expect(first.ok).toBe(false)
      expect(first.replay).toBeTypeOf("string")
      // Shrunk: the drawing that threw has the fewest nodes that break it, whether the model or its salvaged input.
      expect(first.message).toBe("the toy-crowded drawing threw: 5 nodes")
      const again = yield* Testing.drawTotal(Crowded, { replay: first.replay })
      expect(again).toEqual(first)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the guide example passes, so a run of no models passes", () =>
    Effect.gen(function*() {
      expect(yield* Testing.drawTotal(Crowded, { runs: 0 })).toEqual({ law: "drawTotal", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))
})
