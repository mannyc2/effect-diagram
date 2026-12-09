import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { Toy } from "../toy.ts"

describe("the toy type", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Toy)
      expect(Array.map(results, (r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
      for (const r of results) expect(r, `${r.law}: ${r.message}`).toMatchObject({ ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))
})
