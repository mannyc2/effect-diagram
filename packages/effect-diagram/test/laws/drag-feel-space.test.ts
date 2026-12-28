/**
 * A mark's box as the feel laws read it (`drawnOf` in `feel/space.ts`): where the scene draws it, its own transform, its
 * pose and its groups' maps applied once, for a mark of the scene (every law's measure) and for the copy
 * `Drag.mainMarks` gives a press, already placed. A placed flap of Parcel's read with its map applied twice lay 172 to
 * 189 px off it, so the feel pressed beside the flap (m2-drag, 4792ba2b).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Moving } from "../../../../examples/parcel/src/Motion.ts"
import { offstage, type State } from "../../../../examples/parcel/src/State.ts"
import { drawnOf } from "../../../drag/src/internal/drag/feel/space.ts"

/**
 * A 40 × 20 flap at the origin, moved 30 right and 10 down by its own transform, and a 10 × 10 lid at (5, 5) with none,
 * both in a group moved to (200, 350): the flap drawn at (230, 360), the lid at (205, 355).
 */
const placed: Scene.Scene = Scene.modify(Scene.empty(600, 500), () => ({
  groups: [{ id: "parcel", transform: [1, 0, 0, 1, 200, 350] }],
  marks: [
    {
      _tag: "Rect",
      id: "flap",
      role: "node",
      part: "flap",
      group: "parcel",
      transform: [1, 0, 0, 1, 30, 10],
      ...Scene.box(0, 0, 40, 20)
    },
    { _tag: "Rect", id: "lid", role: "node", part: "lid", group: "parcel", ...Scene.box(5, 5, 10, 10) }
  ]
}))

const FLAP = Scene.box(230, 360, 40, 20)
const LID = Scene.box(205, 355, 10, 10)

describe("a mark's box as the laws read it: its whole map applied once", () => {
  it("a mark of the scene, its own transform and its group's", () => {
    const drawn = drawnOf(placed)
    expect(drawn.get("flap")?.box).toEqual(FLAP)
    expect(drawn.get("lid")?.box).toEqual(LID)
  })

  it("the copy Drag.mainMarks gives a press, placed already", () => {
    const main = Drag.mainMarks(placed)
    expect(Option.map(Option.fromUndefinedOr(main.get("flap")), (m) => Scene.bounds([m]))).toEqual(Option.some(FLAP))
    expect(Option.map(Option.fromUndefinedOr(main.get("lid")), (m) => Scene.bounds([m]))).toEqual(Option.some(LID))
  })

  // Parcel placed off the middle and leaning, as its feel laws start it: its box's group drawn at 0.85 and turned 8°.
  it.effect("each of Parcel's flaps placed off the middle and leaning, as the engine grabs it", () =>
    Effect.gen(function*() {
      const state: State = {
        ...offstage(1, { mittens: true }),
        on: "page",
        place: { x: 420, y: 300, scale: 0.85, rotate: 8 }
      }
      const { scene } = yield* Diagram.drawTotal(Moving, state)
      const main = Drag.mainMarks(scene)
      for (const part of ["flaps/left", "flaps/right"]) {
        const mark = main.get(part)
        expect(mark, part).toBeDefined()
        if (mark !== undefined) expect(drawnOf(scene).get(mark.id)?.box, part).toEqual(Scene.bounds([mark]))
      }
    }).pipe(Effect.provide(Testing.fixedText())))
})
