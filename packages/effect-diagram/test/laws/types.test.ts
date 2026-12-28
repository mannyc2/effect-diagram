/**
 * Every law of `Testing.laws` on each built-in type, over its guide's example and fifty random models. A type's own tests
 * (`packages/types/test`) take ten, so that they are quick to run while the type changes.
 */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Effect from "effect/Effect"

describe("every law holds on", () => {
  for (const { diagram } of Types.all) {
    it.effect(diagram.name, () => Testing.laws(diagram).pipe(Effect.provide(Testing.fixedText())))
  }
})
