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
 * - REBASED_REACH (no law sees it): a zone shown by its reach, as the catalog's `into` is past its container's box,
 *   under an edit from elsewhere. A rebase keeps each state it keeps where the drag last saw it: a state's target, a
 *   zone's box (`rebase.ts:91`), but not a zone's reach. Off its box, the zone is nowhere till its render lands, and
 *   then owes the admission, as a state first drawn does. m2-drag's. Suggested, in the zone's branch at
 *   `rebase.ts:91`, beside `g.effBox = was.effBox ?? g.effBox`: `g.reach = was.reach ?? g.reach`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  along,
  keyOf,
  KNOB,
  knobAt,
  moveTo,
  pressAt,
  sceneAt,
  slider,
  stops,
  TAG,
  type Tagged,
  taggedAt
} from "./slider.ts"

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

describe("REBASED_REACH: a rebase keeps a zone's reach, as it keeps a state's target", () => {
  /**
   * On the slider with a tag (`./slider.ts`), the knob's move to 150 is a zone over the tag at 100 (its box 95 to 105
   * by 15 to 25), the other move a state at 200. Pressed at 50 and carried along the track to 160, 20 px a sample and
   * 10 the last: the zone's render lands at the press, its reach (150, 50) owing the 64 px admission, which the 110 px
   * the pointer travels pays. At 160 the zone shows by its reach, 10 px off; 200 is 40 px off. An edit moves the tag to
   * 120, and the rebase keeps both moves, their renders held back. Kept as the drag last saw it, the zone is 10 px off
   * still and keeps the pointer. Its render lands owing nothing, as a kept state's does (its target kept), so it still
   * shows, and a drop lands it. Today the rebase keeps a zone's box, not its reach: off its box the zone is nowhere at
   * once, so 200 shows; and its render lands owing the admission, 74 px against 200's 40. Suggested, in the zone's
   * branch at `rebase.ts:91`, beside `g.effBox = was.effBox ?? g.effBox`: `g.reach = was.reach ?? g.reach`.
   */
  it.effect.fails(
    "a zone shown by its reach keeps the pointer across an edit, and owes no new admission (REBASED_REACH: m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        let held = false
        const gate = yield* Deferred.make<void>()
        const target = Drag.target<Tagged>({
          render: (
            state
          ) => (held ? Effect.as(Deferred.await(gate), taggedAt(state)) : Effect.succeed(taggedAt(state))),
          specAt: (state) =>
            Drag.closest([
              Drag.dropTarget<Tagged>(TAG, { ...state, value: 150 }, { in: "start" }),
              Drag.state<Tagged>({ ...state, value: 200 }, { guess: knobAt(200) })
            ]),
          keyOf
        })
        const start: Tagged = { value: 50, tag: 100 }
        const pointer = Drag.sample(knobAt(50), 0, 0)
        const s = yield* Drag.start(target, { state: start, scene: taggedAt(start), part: KNOB, pointer })
        yield* along(s, [70, 90, 110, 130, 150, 160], 1)
        const read = (p: Drag.Preview<Tagged>) => [p.epoch, p.matchId]
        const before = read(yield* s.latest)
        held = true
        const edited: Tagged = { value: 50, tag: 120 }
        yield* s.rebase(edited, taggedAt(edited), { decide: () => ({ _tag: "Rebase", keep: [0, 1] }) })
        const rebased = read(yield* s.latest)
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        expect({ before, rebased, landed: read(yield* s.latest), drop: yield* s.drop }).toEqual({
          before: [0, "value=150"],
          rebased: [1, "value=150"],
          landed: [1, "value=150"],
          drop: Option.some({ value: 150, tag: 100 })
        })
      })
  )
})
