/**
 * Parcel and its mitten are diagram types like any other: each passes every law the library holds its own types to
 * (`Testing.laws`: the line form's round trip, drawing that never fails, a fit at every width, patches undone, the
 * look's contrast, honest layout, a still redraw, groups that compose, paint that moves nothing, the camera and the
 * reduced form), over its guide example and the random states its Schema draws. Parcel's own drags keep the feel laws
 * (`./feel-laws.ts`, a test file for each group of parts).
 */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import * as Mitten from "../src/Mitten.ts"
import * as Parcel from "../src/Parcel.ts"

describe("the library's laws", () => {
  it.effect("hold for Parcel", () => Testing.laws(Parcel.Parcel).pipe(Effect.provide(Testing.fixedText())))

  it.effect("hold for its mitten", () => Testing.laws(Mitten.Mitten).pipe(Effect.provide(Testing.fixedText())))
})
