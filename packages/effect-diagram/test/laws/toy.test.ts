import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { Toy } from "../toy.ts"

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

describe("the toy type", () => {
  it.effect("passes every law, each telling the models it checked but `contrast`, which reads the look alone", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.WIDE, capacity: 100_000 })
      yield* Observe.withSink(Testing.laws(Toy), recorder)
      const told = Array.flatMap(
        recorder.snapshot(),
        ({ event }) => isWideEvent(event) && event.unit === "law/model" ? [event.fields["law"]] : []
      )
      expect(Array.dedupe(told)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
