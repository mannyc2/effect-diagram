/** A `replay` token beside models of one's own: a law given its models draws none, so the token stands for nothing. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Testing from "@effect-diagram/testing/testing"
import { TestTextMetrics } from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

const Model = M.model(
  { nodes: Part.collection(M.struct({ id: Part.Id }, "Box"), { role: "node" }) },
  { identifier: "Boxes", title: "Boxes" }
)

/** A type no model of which can be drawn. */
const Broken = Diagram.make(Model, {
  name: "boxes",
  drawing: () => Effect.die(new RangeError("no ink")),
  guide: { use: "Boxes.", avoid: "Else.", example: { nodes: [{ id: "a" }] } }
})

describe("CheckOptions.replay", () => {
  it.effect("models given are checked, though a token is given too", () =>
    Effect.gen(function*() {
      const options = { models: [{ nodes: [{ id: "b" }] }], replay: "a token" }
      const broke = yield* Effect.flip(Testing.drawTotal(Broken, options))
      expect(broke).toMatchObject({ law: "drawTotal", message: "the boxes drawing threw: no ink" })
    }).pipe(Effect.provideService(Text.TextMetrics, TestTextMetrics.make())))
})
