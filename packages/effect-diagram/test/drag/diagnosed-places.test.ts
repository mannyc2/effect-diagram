/**
 * Bugs in where a move puts the part, each found on a type and cut down to the slider (`slider.ts`): the smallest drag
 * that shows it, its answer worked by hand. Each is `it.fails` till its fix lands; then it passes here. Beside the rest
 * (`./diagnosed.test.ts`).
 *
 * - PLACELESS (no law sees it, but `keyboardDragLaw` meets it on Wardley, Treemap and Swimlane: the keys land such a
 *   move, and `Drag.targetOf` finds no place for it, `../interaction/keyboard.test.ts`): a state whose render draws no
 *   held part, as a Wardley link's end moved onto its own other end (the map draws no loop), a treemap's node moved out
 *   of its section with under a pixel of room, or a swimlane's line moved onto an empty lane (no route reaches it). A
 *   state keeps its guess as its target, and a zone holds the pointer over its box with no reach, so a pointer shows
 *   the move and a drop lands it, the part then drawn nowhere. m2-drag's. Suggested, in `land.ts`'s `land`: such a
 *   state refused as it lands, as one whose render fails, and as one the drag would go on from is (`./refuse.test.ts`):
 *   a state's `if (g.target === undefined) return refuse(m, leaf)`, a zone's `if (g.reach === undefined) return
 *   refuse(m, leaf)` after `landZone`. The keys skip a refused state: neither the pointer nor the keys make the move.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { keyOf, KNOB, knobAt, moveTo, pressAt, sceneAt, slider, stops, TAG, type Tagged, taggedAt } from "./slider.ts"

describe("PLACELESS: a state whose render draws no held part is refused, as one whose render fails", () => {
  /** A scene with every mark drawn under another part, `other`: no knob, so no place for the move it draws. */
  const placeless = (scene: Scene.Scene): Scene.Scene => ({
    ...scene,
    marks: Array.map(scene.marks, (mark) => ({ ...mark, id: "other", part: "other" }))
  })

  /**
   * Between the stops 50, 150 and 250, 150 drawn with no knob, pressed at 50 and moved to 155. Refused as its render
   * lands, 150 gives way to the next nearest: 250, 95 px off (the start, 50, is 105, 10 more, past the 8 px
   * stickiness), and a drop lands 250, as `./refuse.test.ts` has it for a render that fails. Today 150 keeps its guess,
   * (150, 50), as its target, 5 px off: it shows, and a drop lands 150.
   */
  it.effect.fails(
    "a state whose render draws no knob gives way to the next nearest, and a drop never lands on it (PLACELESS: m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const target = slider({
          spec: () => stops(),
          render: (state) => Effect.succeed(state.value === 150 ? placeless(sceneAt(150)) : sceneAt(state.value))
        })
        const s = yield* Drag.start(target, pressAt(50))
        const p = yield* moveTo(s, 155, 50, 1)
        expect({ matchId: p.matchId, drop: yield* s.drop }).toEqual({
          matchId: "value=250",
          drop: Option.some({ value: 250 })
        })
      })
  )

  /**
   * The knob's move to 150 is a zone over the tag at 160 (its box 155 to 165 by 15 to 25), drawn with no knob; the
   * other move, a state at 250. Pressed at 50 and moved to (160, 20), over the tag: the zone's gap is 0 there, 250's
   * 94.87 (√(90² + 30²)). Refused as its render lands, the zone gives way to 250, and a drop lands 250. Today its
   * reach is none, and over its box it holds the pointer: it shows, and a drop lands 150.
   */
  it.effect.fails(
    "a zone whose state draws no knob gives way over its box too, and a drop never lands on it (PLACELESS: m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const start: Tagged = { value: 50, tag: 160 }
        const target = Drag.target<Tagged>({
          render: (state) => Effect.succeed(state.value === 150 ? placeless(taggedAt(state)) : taggedAt(state)),
          specAt: (state) =>
            Drag.closest([
              Drag.dropTarget<Tagged>(TAG, { ...state, value: 150 }, { in: "start" }),
              Drag.state<Tagged>({ ...state, value: 250 }, { guess: knobAt(250) })
            ]),
          keyOf
        })
        const pointer = Drag.sample(knobAt(50), 0, 0)
        const s = yield* Drag.start(target, { state: start, scene: taggedAt(start), part: KNOB, pointer })
        const p = yield* moveTo(s, 160, 20, 1)
        expect({ matchId: p.matchId, drop: yield* s.drop }).toEqual({
          matchId: "value=250",
          drop: Option.some({ value: 250, tag: 160 })
        })
      })
  )
})
