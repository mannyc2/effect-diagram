/** The `animate` verb needs exactly the verbs' services and never fails: what it could not do is in its answer. */
import { describe, expectTypeOf, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import type * as Effect from "effect/Effect"

describe("Agent.animate", () => {
  it("needs exactly the verbs' services, and answers every request", () => {
    expectTypeOf(Agent.animate).returns.toEqualTypeOf<Effect.Effect<Agent.AnimateResult, never, Agent.Requirements>>()
  })
})
