/**
 * Parcel and its mitten are diagram types like any other: each passes every law the library holds its own types to
 * (`Testing.laws`: the line form's round trip, drawing that never fails, a fit at every width, patches undone, the
 * look's contrast, honest layout, a still redraw, groups that compose, paint that moves nothing, the camera and the
 * reduced form), over its guide example and the random states its Schema draws. Parcel's own drags keep the feel
 * laws (`Testing.dragFeelV1`: a drag reaches its states, holds still, moves a little for a little, follows the pointer,
 * blends, lands where it showed, and lets go) on states it starts from: placed, posed, turned, with mittens and without.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Mitten from "../src/Mitten.ts"
import { Moving } from "../src/Motion.ts"
import * as Parcel from "../src/Parcel.ts"
import * as Poses from "../src/Poses.ts"
import { offstage, posedAs, type State } from "../src/State.ts"

/** The laws that failed, each with why. */
const failed = (results: ReadonlyArray<Testing.LawResult>): ReadonlyArray<string> =>
  Array.map(Array.filter(results, (result) => !result.ok), (result) => `${result.law}: ${result.message ?? ""}`)

describe("the library's laws", () => {
  it.effect("hold for Parcel", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Parcel.Parcel)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("hold for its mitten", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Mitten.Mitten)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** Parcel standing on the page, at ease. */
const standing: State = {
  ...offstage(1, { mittens: true }),
  on: "page",
  place: { x: 200, y: 350, scale: 1, rotate: 0 }
}

/** Parcel in a pose of the table. */
const posed = (state: State, name: string): State => Option.getOrElse(posedAs(state, name), () => state)

/** States Parcel's drags start from: at ease, noticing, placed off the middle and leaning, thinking with no mittens. */
const STARTS: ReadonlyArray<State> = [
  standing,
  posed(standing, "notice"),
  { ...posed(standing, "hello"), place: { x: 420, y: 300, scale: 0.85, rotate: 8 } },
  { ...posed(posed(standing, "left-flap-up"), "thinking"), mittens: false },
  { ...standing, numbers: Poses.setting(standing.numbers, { "body.squash": 1.2, "body.rack": -0.3, "body.turn": 20 }) }
]

describe("the feel laws", () => {
  it.effect("hold for Parcel's own drags", () =>
    Effect.gen(function*() {
      const results = yield* Testing.dragFeelV1(Moving, { models: STARTS })
      expect(Array.map(results, (result) => result.law)).toEqual([
        "reach",
        "still",
        "small",
        "follow",
        "blend",
        "order",
        "escape"
      ])
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})
