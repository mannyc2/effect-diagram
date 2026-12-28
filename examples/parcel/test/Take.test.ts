/**
 * The take for draft 5 (BENCHMARK criterion 6), planned offline: hero-v3's scene cut to the take's beats and given
 * only its three contacts. The planner refits every move between them; a contact the room before it can't reach is
 * reported and lands as soon as Parcel can make it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Take from "../src/hero/Take.ts"
import page from "./fixtures/hero-page.json" with { type: "json" }

const snapshot: Page.Snapshot = {
  parts: HashMap.fromIterable(Record.toEntries(page.parts)),
  surfaces: page.surfaces,
  view: page.view
}
const onPage = Layer.mergeAll(Testing.fixedText(), Page.layerOf(snapshot))

/** Whether a contact's fact is a press. */
const isPressed = /*#__PURE__*/ Script.ContactFact.isAnyOf(["Pressed"])

describe("the take for draft 5", () => {
  it.effect(
    "is hero-v3's scene cut to three contacts: the poke on its frame, the stomp and the thump late, and said so",
    () =>
      Effect.gen(function*() {
        const { parcel } = yield* Take.lines(Take.draft5)
        const presses = Array.filter(parcel.contacts, (c) => isPressed(c.fact))
        // Asked for frames 77, 96 and 131. A poke's hold and ring, the crouch and the flip's fall leave no stomp
        // before frame 118; the leap onto the ▶ and the pound after it none before 179.
        expect(Array.map(presses, (c) => c.frame)).toEqual([77, 118, 179])
        expect(Array.map(parcel.problems, (p) => p.code)).toEqual(["script/no-room", "script/no-room"])
        // Given room, the same scene lands every contact on its frame and reports nothing.
        const roomy = yield* Take.lines({ poke: 2566, stomp: 4000, thump: 6100 })
        expect(Array.map(Array.filter(roomy.parcel.contacts, (c) => isPressed(c.fact)), (c) => c.frame))
          .toEqual([77, 120, 183])
        expect(roomy.parcel.problems).toEqual([])
      }).pipe(Effect.provide(onPage)),
    { timeout: 60_000 }
  )
})
