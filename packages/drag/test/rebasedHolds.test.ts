/**
 * What an edit from elsewhere leaves in the hand, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - REBASED_BLEND (law 14, `rebase`): a `between` whose members have no `guess`, as a character's hand is. Fixed: the
 *   kept scene stays till every member is placed and the blend stands for them.
 * - JOINED_REBASE (law 14, `rebase`; the face's BLEND_REBASE): a `between` mixed by a `join`, its members guessed,
 *   rebased while the pointer is still. Fixed by m2-drag: after a rebase the kept scene stays till every member has
 *   faded in, with a join as without one.
 * - REGRABBED (law 14, `rebase`; the body's BODY_REBASE): a regenerating rebase asked the target for its spec at the
 *   pointer, not at the drag's grab. Fixed in the engine: it asks at the grab, as a chained state's spec is asked.
 * - EDIT_MOVES_HELD (law 14, `rebase`; the body's BODY_REBASE, behind REGRABBED): a rebase whose edit moves the held
 *   part, the start shown after it, drew the part where the edit puts it, off the pointer. Fixed by m2-drag: the drag
 *   keeps the held part where the edit found it on screen while the pointer rests, and it glides home as the pointer
 *   pays once it moves.
 * - REBASED_REACH (no law sees it): a zone shown by its reach, as the catalog's `into` is past its container's box,
 *   under an edit from elsewhere. A rebase keeps each state it keeps where the drag last saw it: a state's target, a
 *   zone's box (`rebase.ts:91`), but not a zone's reach. Off its box, the zone is nowhere till its render lands, and
 *   then owes the admission, as a state first drawn does. Fixed in M5 (m5-drag-parked): the rebase keeps a zone's
 *   reach beside its box (`rebase.ts`).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  along,
  boxOf,
  keyOf,
  KNOB,
  knobAt,
  moveTo,
  pressAt,
  sceneAt,
  type Slider,
  slider,
  stops,
  TAG,
  type Tagged,
  taggedAt
} from "./slider.ts"

describe("REBASED_BLEND: a rebase keeps the scene on screen till a between's members are placed", () => {
  /**
   * A `between` of the slider at 50 and at 150, neither guessed (a hand's `fixed` choices are not), pressed on the knob
   * at 50 and held there till both renders land. An edit from elsewhere puts the slider at 150. Regenerated there, the
   * between is matched at the pointer, still on 50's knob: the blend is all of 50, the knob's box at 45 (centred on the
   * pointer at 50), and law 14 keeps the grab under the pointer every frame after the rebase. A member with no guess is
   * unplaced till its fresh render lands (50's is asked from the new scene), so the scene on screen stays till then: it
   * was let go at once, the blend all of 150, the start, which `whole` drew as the new epoch's own (view.ts `sceneOf`),
   * the knob drawn at 145, 100 px from the pointer, easing back to 45 over `admitMs` as 50's weight faded in.
   */
  it.effect(
    "a between without guesses, rebased, keeps the scene on screen till its members' fresh renders land: the knob stays under the pointer every frame, not drawn at the edit's state",
    () =>
      Effect.gen(function*() {
        const target = slider({
          spec: () => Drag.between([Drag.state<Slider>({ value: 50 }), Drag.state<Slider>({ value: 150 })])
        })
        const s = yield* Drag.start(target, pressAt(50))
        for (let seq = 1; seq <= 4; seq++) yield* moveTo(s, 50, 50, seq)
        yield* s.rebase({ value: 150 }, sceneAt(150))
        const knobs = [boxOf(yield* s.latest, KNOB)?.x]
        for (let seq = 5; seq <= 20; seq++) knobs.push(boxOf(yield* moveTo(s, 50, 50, seq), KNOB)?.x)
        expect(knobs).toEqual(Array.replicate(45, 17))
      })
  )
})

describe("JOINED_REBASE: a rebase keeps the scene on screen till a between's members have faded in, join or not", () => {
  /**
   * A `between` of the slider at 50 and at 150, each guessed where its knob is drawn, mixed by a join (the value the
   * weights average to), pressed on the knob at 100 and held there. An edit from elsewhere puts the slider at 50.
   * Regenerated there, 50 is the edit's own state (drawn as the new scene, faded in at once) and 150 is guessed at 150.
   * The pointer at 100 lies half way: the weights are 0.5 and 0.5, the join's value 100, the knob's box at 95, and law
   * 14 keeps it there every frame after the rebase. But 150 is yet to fade in (its fade 0, paid by time under tremor,
   * 16/120 a sample): each member weighs its fade times its share (match.ts `weighed`) and the join mixes the shares
   * among those that weigh (memory.ts `joinedChoice`), 50 + 100·f/(1 + f), 61.76 one sample in. 844d6e8b's guard keeps
   * the scene on screen only while no render of the join has landed (view.ts `sceneOf`, `a.blend?.scene ===
   * undefined`), though the blend is not whole: the join's first render was drawn, the knob's box at 56.76, 38.24 px
   * from the pointer, easing back to 95 as 150 faded in. Without the join the guard held: 95 every frame.
   *
   * The kept scene now stays till the members hold the whole blend (view.ts `blendedOf`, `a.held`), with a join as
   * without one: 150 fades in by time, 16/120 a sample, whole on the eighth, where the weights are 0.5 and 0.5 and the
   * join's value 100, whose render draws the knob's box at 95 too. 95 every frame.
   */
  it.effect(
    "a between by a join, its members guessed, rebased while the pointer is still: the kept scene stays till its other member has faded in, and the knob is drawn at 95, under the pointer, every frame",
    () =>
      Effect.gen(function*() {
        const join = (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
          value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
        })
        const target = slider({
          spec: () =>
            Drag.between([
              Drag.state<Slider>({ value: 50 }, { guess: knobAt(50) }),
              Drag.state<Slider>({ value: 150 }, { guess: knobAt(150) })
            ], { join })
        })
        const s = yield* Drag.start(target, pressAt(100))
        for (let seq = 1; seq <= 4; seq++) yield* moveTo(s, 100, 50, seq)
        yield* s.rebase({ value: 50 }, sceneAt(50))
        const knobs = [boxOf(yield* s.latest, KNOB)?.x]
        for (let seq = 5; seq <= 20; seq++) knobs.push(boxOf(yield* moveTo(s, 100, 50, seq), KNOB)?.x)
        expect(knobs).toEqual(Array.replicate(95, 17))
      })
  )
})

/**
 * The slider guessed as a page's target guesses its states: by the grab a press at `at` makes on the scene
 * (`Drag.grabOf`), as core's catalog target does (target.ts `specAtWith`): the state as it is, and 100, the nearer
 * taking the match past `stickiness` (the feel's 8 px unless given).
 */
const byGrab = (stickiness?: number) =>
  Drag.target<Slider>({
    render: (state) => Effect.succeed(sceneAt(state.value)),
    specAt: (state, scene, part, at) => {
      const grab = Drag.grabOf(scene, part, at)
      const values = state.value === 100 ? [100] : [state.value, 100]
      return Drag.closest(
        Array.map(values, (value) =>
          Drag.state<Slider>({ value }, { guess: Drag.grabPoint(sceneAt(value), part, grab) })),
        { stickiness }
      )
    },
    keyOf
  })

/**
 * The match and the knob's box, x, on each frame of a drag of `target` pressed on the knob's centre at 100 and held
 * there, through an edit from elsewhere that puts the slider at 104, rebased as the default decides (regenerated), and
 * sixteen frames on.
 */
const regeneratedKnobs = (target: Drag.Target<Slider>) =>
  Effect.scoped(Effect.gen(function*() {
    const s = yield* Drag.start(target, pressAt(100))
    for (let seq = 1; seq <= 4; seq++) {
      yield* moveTo(s, 100, 50, seq)
    }
    yield* s.rebase({ value: 104 }, sceneAt(104))
    const frame = (p: Drag.Preview<Slider>) => [p.matchId, boxOf(p, KNOB)?.x] as const
    const frames = [frame(yield* s.latest)]
    for (let seq = 5; seq <= 20; seq++) {
      frames.push(frame(yield* moveTo(s, 100, 50, seq)))
    }
    return frames
  }))

describe("REGRABBED: a regenerating rebase asks for the spec at the drag's grab, as a chained state's is asked", () => {
  /**
   * `byGrab` with no stickiness, so the match takes the nearer state outright. Pressed on the knob's centre at 100,
   * the grab is the centre; held there, an edit from elsewhere puts the slider at 104. Regenerated for the drag's grab,
   * 104 is guessed at (104, 50) and 100 at (100, 50), under the pointer: the match takes 100 (gap 0, against 4), and
   * law 14 keeps the knob's box at 95 every frame (the scene on screen till 100's render lands). The engine asked for
   * the spec at the pointer (engine.ts `Regenerate`: `specAt(state, scene, part, m.pointer)`, where a respec asks at
   * the grab's point, engine.ts `respec`), and on the knob at 104 the pointer is at u = 0.1: 104 was guessed at
   * (100, 50), under the pointer, and 100 at (96, 50). The match took 104, the edit's own state, drawn as the new
   * scene, where the drag's grab, the knob's centre, is 4 px from the pointer: its box at 99, every frame, as tremor
   * holds what shows. Now it asks as a respec does, and 100 is matched; a target asked at the pointer
   * shows the start, 104, again, the knob kept where the edit found it on screen, at 95 (EDIT_MOVES_HELD's fix, below;
   * before it, at 99). With the feel's stickiness the first match after the edit holds 104, the new start, 4 px off: that is
   * EDIT_MOVES_HELD's, below.
   */
  it.effect(
    "a target guessing by the grab at `at`, regenerated while the pointer is still, is guessed for the drag's grab: the state pressed keeps the match, the knob at 95 (engine.ts Regenerate asks as engine.ts respec does)",
    () =>
      Effect.gen(function*() {
        expect(yield* regeneratedKnobs(byGrab(0))).toEqual(Array.replicate(["value=100", 95], 17))
        // The pointer never leaves (100, 50): asked there, whatever point the drag asks at.
        const target = byGrab(0)
        const atPointer = Drag.target<Slider>({
          ...target,
          specAt: (state, scene, part) => target.specAt(state, scene, part, { x: 100, y: 50 })
        })
        expect(yield* regeneratedKnobs(atPointer)).toEqual(Array.replicate(["", 95], 17))
      })
  )
})

describe("EDIT_MOVES_HELD: a rebase whose edit moves the held part keeps it where it was on screen, under the pointer", () => {
  /**
   * The slider between stops at 100 and 150, pressed on the knob's centre at 100 and held there, the start shown with
   * its box at 95; an edit from elsewhere puts the slider at 104, and the rebase keeps no choice (each writes the
   * knob's value, which the edit wrote). The start, now 104, shows. Law 14(a) holds the held part's grab within 0.5
   * screen px of the pointer through an edit: the knob's box at 95, every frame. The engine draws the start as the
   * edit's scene draws it: once the start showed, the scene kept on screen went at once (engine.ts `reflowIn`), and the
   * reflow eased only the marks the drag does not hold (reflow.ts), so the knob's box was at 99, 4 px off, every frame.
   * Now the drag keeps the held part where the edit found it on screen while the pointer rests (`Memory.hold`): 95.
   */
  const rebasedAt104 = Effect.gen(function*() {
    const s = yield* Drag.start(slider({ spec: () => stops([100, 150]) }), pressAt(100))
    for (let seq = 1; seq <= 4; seq++) {
      yield* moveTo(s, 100, 50, seq)
    }
    yield* s.rebase({ value: 104 }, sceneAt(104), { decide: () => ({ _tag: "Rebase", keep: [] }) })
    return s
  })

  it.effect(
    "an edit that moves the held part, rebased keeping no choice while the pointer is still, leaves the start's knob under the pointer (engine.ts reflowIn, Memory.hold)",
    () =>
      Effect.gen(function*() {
        const s = yield* rebasedAt104
        const knobs = [boxOf(yield* s.latest, KNOB)?.x]
        for (let seq = 5; seq <= 20; seq++) {
          knobs.push(boxOf(yield* moveTo(s, 100, 50, seq), KNOB)?.x)
        }
        expect(knobs).toEqual(Array.replicate(95, 17))
      })
  )

  /**
   * Once the pointer moves past the jitter (2 px), the knob goes home, to where the start's scene draws it, as the
   * pointer pays, as a target glides to its render: 3 px right, to (103, 50), pays 3 px of its 4, its box at 98; 3 px
   * more, the last 1, at 99, its place in 104's scene. No other state is kept, so the start shows throughout.
   */
  it.effect("the knob kept where the edit found it goes home as the pointer pays once it moves: 98, then 99", () =>
    Effect.gen(function*() {
      const s = yield* rebasedAt104
      const knobs = [boxOf(yield* moveTo(s, 100, 50, 5), KNOB)?.x]
      knobs.push(boxOf(yield* moveTo(s, 103, 50, 6), KNOB)?.x)
      knobs.push(boxOf(yield* moveTo(s, 106, 50, 7), KNOB)?.x)
      expect(knobs).toEqual([95, 98, 99])
    }))

  /**
   * REGRABBED's drag with the feel's stickiness: regenerated for the drag's grab, 104 is guessed at (104, 50), 4 px
   * from the pointer, and 100 at (100, 50), under it. The first match holds the start's own state for the stickiness
   * (match.ts `pick`, `startAmong`; m2-drag's 58c13c5e, FIRST_NO_HOLD's fix), and after the edit the start is 104:
   * 4 - 0 is under 8, so 104 shows, drawn as the edit draws it the knob's box was at 99, 4 px off, every frame, where
   * law 14(a) wants 95, under the pointer. Kept where the edit found it on screen, the start, 104, shows with the knob at
   * 95.
   */
  it.effect(
    "an edit that moves the held part, regenerated while the pointer is still, leaves the knob under the pointer though the edit's state is within the stickiness (engine.ts reflowIn, Memory.hold)",
    () =>
      Effect.map(
        regeneratedKnobs(byGrab()),
        (frames) => expect(frames).toEqual(Array.replicate(["", 95], 17))
      )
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
   * shows, and a drop lands it. Before M5 the rebase kept a zone's box, not its reach: off its box the zone was
   * nowhere at once, so 200 showed; and its render landed owing the admission, 74 px against 200's 40.
   */
  it.effect(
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
