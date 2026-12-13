import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"

const { VisualLaws } = Testing

describe("the Visual laws", () => {
  for (
    const law of [
      VisualLaws.ownership,
      VisualLaws.cycle,
      VisualLaws.prepareDeterminism,
      VisualLaws.localizeSeals,
      VisualLaws.cacheSound,
      VisualLaws.connectAttached,
      VisualLaws.bounds,
      VisualLaws.contiguousGroups
    ]
  ) {
    it.effect(law.name, () =>
      Effect.gen(function*() {
        const r = yield* law({ runs: 40 })
        expect(r, `${r.law}: ${r.message} at ${Inspectable.toStringUnknown(r.counterexample)}`).toMatchObject({
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))
  }
})
