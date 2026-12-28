/**
 * The polymorphic drag law's type (`InteractionLaws.dragPolymorphicLaw`): the app's own knob needs nothing, so the law
 * run on it needs nothing, no text measure among it; a target that measures text is refused where it is passed. The
 * `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import { sceneAt } from "../../drag/slider.ts"
import { app, type AppState, casesOf } from "./app.ts"

const { InteractionLaws } = Testing

/** Broken: the knob drawn after asking for the text measure, which a polymorphic drag never needs. */
const measuring = Drag.target<AppState, Text.TextMetrics>({
  render: (state) => Effect.as(Effect.service(Text.TextMetrics), sceneAt(state.value)),
  specAt: app.specAt
})

describe("dragPolymorphicLaw's type", () => {
  it("needs nothing on the app's knob, and refuses a target that measures text", () => {
    expectTypeOf(InteractionLaws.dragPolymorphicLaw(app, casesOf(["stops"]))).toEqualTypeOf<
      Effect.Effect<void, Testing.LawError, never>
    >()
    // @ts-expect-error TS2345 a target whose requirements hold TextMetrics is no polymorphic drag
    const refused = InteractionLaws.dragPolymorphicLaw(measuring, casesOf(["stops"]))
    expect(Effect.isEffect(refused)).toBe(true)
  })
})
