/**
 * Bugs behind the docs character's and Parcel's `it.fails` (`apps/docs/test/posing.test.ts`,
 * `examples/parcel/test/feel-laws.ts`), each found on the rig and cut down to the slider (`slider.ts`) or to a blend of
 * two scenes: the smallest case that shows it, its answer worked by hand from the law it breaks. Each is `it.fails`
 * till its fix lands; then it passes here, and the `KNOWN` entries that name it go.
 *
 * - JOINED_REBASE (law 14, `rebase`; the face's BLEND_REBASE): a `between` mixed by a `join`, its members guessed,
 *   rebased while the pointer is still. Fixed by m2-drag: after a rebase the kept scene stays till every member has
 *   faded in, with a join as without one.
 * - REGRABBED (law 14, `rebase`; the body's BODY_REBASE): a regenerating rebase asked the target for its spec at the
 *   pointer, not at the drag's grab. Fixed in the engine: it asks at the grab, as a chained state's spec is asked.
 * - EDIT_MOVES_HELD (law 14, `rebase`; the body's BODY_REBASE, behind REGRABBED): a rebase whose edit moves the held
 *   part, the start shown after it, drew the part where the edit puts it, off the pointer. Fixed by m2-drag: the drag
 *   keeps the held part where the edit found it on screen while the pointer rests, and it glides home as the pointer
 *   pays once it moves.
 * - COALESCED (law 12, `rateInvariance`; the body's RATE_MATCHES): a 60 Hz move matched at its own point alone.
 *   Fixed in the engine: each point coalesced into a move is matched in turn, then the move's own.
 * - FIRST_NO_HOLD (law 13, `chainRoundTrip`; the body's BODY_ROUND_TRIP, and FIRST_MATCH): the first match held
 *   nothing for the start. Fixed by m2-drag (58c13c5e): the first match holds the start for the stickiness, as a
 *   match it shows.
 * - THIN_BLEND (law 2, `still`; Parcel's EYE_AT_REST): a between's weights followed tremor at rest. Fixed by m2-drag:
 *   within half a screen px of where the pointer last moved, a between is read there.
 * - GROUP_SHIFT (law 4, `follow`; Parcel's BOX_FOLLOW): a vary's held part was shifted inside its group by a delta
 *   measured where it is drawn. Fixed by m2-drag: the delta is taken back through the group's map (and the camera's,
 *   and a pose about a fixed point) before it moves the part's own points.
 * - OPEN_INTO_CLOSED (law 3, `small`, and law 11, `jitter`: the face's mouth under a landing's fade, behind
 *   MOUTH_OUTRUNS and TREMOR_FIRST): an open line blended into a closed outline pulled its far corner in. Fixed in
 *   morph: the line is retraced, out and back, and fitted closed to closed, its ends on the outline's corners.
 * - GROUP_SNAPS (law 2, `still`; Parcel's HANDS_JUMP, BOX_SMALL and FINGER_AT_REST): a landing's fade took each
 *   group whole from the heavier side, so a mark its group places jumped at 0.5. Fixed in morph: a blend mixes each
 *   group's transform and opacity by weight.
 * - UNASKED (law 6, `order`; Parcel's BOX_ORDER): a vary's numbers solved while its first render is out were never
 *   asked for once it landed. Fixed by m2-drag: a landing of numbers the solve has left asks for the newest, where
 *   nothing else is asked for.
 * - FACE_FOLLOW (law 4, `follow`; Parcel's FACE_FOLLOW): two stops under a px apart, twins the pointer cannot tell
 *   apart, whose renders differ more than the stops a px apart allow for that. Glides lets a step that passes both
 *   change each mark as much as they change it (feel/rate.ts `Twins`); the engine counted nothing for them (view.ts
 *   `landingFade`), so the step faded in, and `follow` read the fade's first frame. Fixed by m2-drag: a landing may
 *   change each mark as much more as the twins the pointer passed since the render drawn last changed change it.
 * - FOLD_JUMPS (law 5, `blend`'s states, and law 3, `small`; Parcel's LID_JUMPS and LID_SHUTS): a vary's miss with
 *   two minima, the pointer off its reach; the solve keeps the one it is in till a move ends it, then shows the other
 *   at once, however far. Fixed by m2-drag: the numbers a vary shows are paced to what the pointer explains, the
 *   grabbed point moving along their way to the solve's no farther than twice the pointer's travel a sample (solve.ts
 *   `solveShown`), so they glide to the other minimum; a switch's first solve starts from the numbers nearest the
 *   pointer (`./diagnosed-varies.test.ts`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import type { Starter } from "./p4.ts"
import {
  boxOf,
  continuous,
  keyOf,
  KNOB,
  knobAt,
  moveTo,
  pressAt,
  sceneAt,
  type Slider,
  slider,
  stops
} from "./slider.ts"

/** A mark's centre as drawn (every group's map applied), x. */
const centreX = (p: Drag.Preview<Slider>, id: string): number => {
  const b = Scene.boundsOf(p.scene, [id])
  return b.x + b.width / 2
}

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
const regeneratedKnobs = (start: Starter, target: Drag.Target<Slider>) =>
  Effect.scoped(Effect.gen(function*() {
    const s = yield* start(target, pressAt(100))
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
   * the spec at the pointer (actor.ts `Regenerate`: `specAt(state, scene, part, m.pointer)`, where a respec asks at
   * the grab's point, engine.ts `respec`), and on the knob at 104 the pointer is at u = 0.1: 104 was guessed at
   * (100, 50), under the pointer, and 100 at (96, 50). The match took 104, the edit's own state, drawn as the new
   * scene, where the drag's grab, the knob's centre, is 4 px from the pointer: its box at 99, every frame, as tremor
   * holds what shows. Now it asks as a respec does, and 100 is matched; a kernel asking at the pointer (`regrab: false`)
   * shows the start, 104, again, the knob kept where the edit found it on screen, at 95 (EDIT_MOVES_HELD's fix, below;
   * before it, at 99). With the feel's stickiness the first match after the edit holds 104, the new start, 4 px off: that is
   * EDIT_MOVES_HELD's, below.
   */
  it.effect(
    "a target guessing by the grab at `at`, regenerated while the pointer is still, is guessed for the drag's grab: the state pressed keeps the match, the knob at 95 (actor.ts Regenerate asks as engine.ts respec does)",
    () =>
      Effect.gen(function*() {
        expect(yield* regeneratedKnobs(Drag.start, byGrab(0))).toEqual(Array.replicate(["value=100", 95], 17))
        const atPointer = makeEngine({ ...defaultKernel, regrab: false })
        expect(yield* regeneratedKnobs(atPointer, byGrab(0))).toEqual(Array.replicate(["", 95], 17))
      })
  )
})

describe("EDIT_MOVES_HELD: a rebase whose edit moves the held part keeps it where it was on screen, under the pointer", () => {
  /**
   * The slider between stops at 100 and 150, pressed on the knob's centre at 100 and held there, the start shown with
   * its box at 95; an edit from elsewhere puts the slider at 104, and the rebase keeps no choice (each writes the
   * knob's value, which the edit wrote). The start, now 104, shows. Law 14(a) holds the held part's grab within 0.5
   * screen px of the pointer through an edit: the knob's box at 95, every frame. The engine draws the start as the
   * edit's scene draws it: once the start showed, the scene kept on screen went at once (actor.ts `reflowIn`), and the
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
    "an edit that moves the held part, rebased keeping no choice while the pointer is still, leaves the start's knob under the pointer (actor.ts reflowIn, Memory.hold)",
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
    "an edit that moves the held part, regenerated while the pointer is still, leaves the knob under the pointer though the edit's state is within the stickiness (actor.ts reflowIn, Memory.hold)",
    () =>
      Effect.map(
        regeneratedKnobs(Drag.start, byGrab()),
        (frames) => expect(frames).toEqual(Array.replicate(["", 95], 17))
      )
  )
})

describe("COALESCED: a 60 Hz move matches at each point coalesced into it, then at its own, as at 120 Hz", () => {
  /**
   * The slider between stops at 100 and 113, each guessed where its knob is drawn, pressed on the knob at 100, and a
   * path out and back at 120 Hz: 103, 106, 111, 108, 105, 102. The start holds 103 and 106 (100 is nearer); at 111, 113
   * is 9 px nearer than 100, past the 8 px stickiness, and takes it; 108 and 105 hold it (100 is 3 px nearer at most);
   * at 102, 100 is 9 px nearer and takes it back: "", value=113, "". Law 12 sends the same path at 60 Hz, every other
   * point coalesced into the next sample (103 into 106, 111 into 108, 105 into 102), and asks for the same deduplicated
   * matches. The engine matched a move at its `at` alone (kernel.ts `defaultKernel.matched`; actor.ts runs `step` on
   * each point it gives), the coalesced points feeding the velocity only, so 111 was never matched and the start held
   * at 106, 108 and 102: "". Now it matches each coalesced point in turn, then the move's own: the 120 Hz matches, and
   * the docs body's `rateInvariance` holds. A kernel matching a move at its `at` alone gives "" at 60 Hz again.
   */
  it.effect(
    "a path out and back, sent at 60 Hz with every other point coalesced, matches the stop it crossed at a coalesced point, as at 120 Hz (kernel.ts defaultKernel.matched)",
    () =>
      Effect.gen(function*() {
        const path = [103, 106, 111, 108, 105, 102]
        const target = slider({ spec: () => stops([100, 113]) })
        const matches = (start: Starter) =>
          Effect.scoped(Effect.gen(function*() {
            const fast = yield* start(target, pressAt(100))
            const at120 = [(yield* fast.latest).matchId]
            for (const [i, x] of path.entries()) at120.push((yield* moveTo(fast, x, 50, i + 1)).matchId)
            const slow = yield* start(target, pressAt(100))
            const at60 = [(yield* slow.latest).matchId]
            for (let i = 1; i < path.length; i += 2) {
              const [merged = 0, x = 0] = [path[i - 1], path[i]]
              const seq = i + 1
              const coalesced = [{ at: { x: merged, y: 50 }, t: 16 * i }]
              yield* slow.move({ ...Drag.sample({ x, y: 50 }, seq, 16 * seq), coalesced })
              yield* Stream.runHead(Stream.filter(slow.previews, (p) => p.pointerSeq >= seq))
              yield* slow.awaitSettled
              at60.push((yield* slow.latest).matchId)
            }
            return { at120: Array.dedupeAdjacent(at120), at60: Array.dedupeAdjacent(at60) }
          }))
        expect(yield* matches(Drag.start)).toEqual({ at120: ["", "value=113", ""], at60: ["", "value=113", ""] })
        const atItsOwn = makeEngine({ ...defaultKernel, matched: (s) => [{ at: s.at, t: s.t }] })
        expect(yield* matches(atItsOwn)).toEqual({ at120: ["", "value=113", ""], at60: [""] })
      })
  )
})

describe("FIRST_NO_HOLD: the first match holds the start, so a stop nearer than the stickiness never takes it", () => {
  /**
   * The slider between stops at 100 and 106, each guessed where its knob is drawn, 6 px apart, under the 8 px
   * stickiness. Pressed on the knob at 100, out to 106 in one sample and back. Law 3 changes the match only across a
   * boundary by the stickiness: 106 is never 8 px nearer than 100 (two gaps differ by 6 px at most, anywhere), so the
   * start holds out and back, and law 13 finds it at the press: "", the knob's box at 95, and the drop lands nothing.
   * The first match had no winner to hold (match.ts `pick`: `was` undefined), so the nearest, 106, took it as the
   * pointer left the tremor radius, and the start, 6 px nearer back at the press, never took it back: value=106, the
   * knob at 101, and the drop landed 106. At the first match the start is now the winner it holds (`startAmong`).
   */
  it.effect(
    "out to a stop 6 px from the press and back, the start holds the first match and the drop lands nothing",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(slider({ spec: () => stops([100, 106]) }), pressAt(100))
        yield* moveTo(s, 106, 50, 1)
        const back = yield* moveTo(s, 100, 50, 2)
        const dropped = yield* s.drop
        expect({ matchId: back.matchId, knob: boxOf(back, KNOB)?.x, dropped: Option.getOrUndefined(dropped) }).toEqual({
          matchId: "",
          knob: 95,
          dropped: undefined
        })
      })
  )
})

describe("THIN_BLEND: a between's weights hold at rest, tremor or not", () => {
  /** Where each state draws the knob's centre (the start, 0, at (95, 50)), and the tag's: at 20, but at 280 for 3. */
  const KNOBS: Readonly<Record<number, Scene.Point>> = {
    0: { x: 95, y: 50 },
    1: { x: 100, y: 50 },
    2: { x: 90, y: 50 },
    3: { x: 95, y: 51 }
  }
  const drawn = (value: number): Scene.Scene => {
    const k = KNOBS[value] ?? { x: 0, y: 0 }
    return {
      ...Scene.empty(300, 100),
      marks: [
        { _tag: "Rect", id: KNOB, role: "node", part: KNOB, x: k.x - 5, y: k.y - 5, width: 10, height: 10 },
        { _tag: "Rect", id: "tag", role: "node", x: (value === 3 ? 280 : 20) - 5, y: 15, width: 10, height: 10 }
      ]
    }
  }
  /**
   * A `between` of three states whose knobs, where the pointer finds each (its target: the grabbed point in its render,
   * guessed there too), are at (100, 50), (90, 50) and (95, 51): the third a px off the line through the others, as the
   * face's poses put the grabbed brow within 1.66 px of a line on Parcel. The third draws a tag at 280, the others at
   * 20. Pressed on the start's knob at (95, 50) and rested there, on that line, after a move off it, the blend is half
   * the first and half the second: the tag at 20. Tremor of a quarter px to (95, 50.25), within `jitterPx` (2), is a
   * quarter of the third target's height off the line: barycentric weights 0.375, 0.375 and 0.25, the tag at
   * 20 + 0.25 × 260 = 85, 65 px on. Law 2 lets a mark move at rest the scene's diagonal per `admitMs` plus the
   * pointer's move: sqrt(300² + 100²) × 16 / 120 + 0.25 + 0.5 = 42.91 px a sample.
   *
   * The tremor is 0.25 px from where the pointer last moved, (95, 50), within the half px law 2 counts as rest: the
   * between is read there (match.ts `restingAt`), the weights stay a half and a half, and the tag at 20. Read at the
   * trembling pointer, the tag jumped the 65 px.
   */
  it.effect(
    "a quarter px of tremor moves no weight of a between at rest, even onto a target a px off the line through the others: the tag that member draws elsewhere stays at 20",
    () =>
      Effect.gen(function*() {
        const target = slider({
          spec: () =>
            Drag.between(Array.map([1, 2, 3], (value) => Drag.state<Slider>({ value }, { guess: KNOBS[value] }))),
          render: (state) => Effect.succeed(drawn(state.value))
        })
        const s = yield* Drag.start(target, { ...pressAt(0, { at: { x: 95, y: 50 } }), scene: drawn(0) })
        yield* moveTo(s, 95, 45, 1)
        let rest = yield* moveTo(s, 95, 50, 2)
        for (let seq = 3; seq <= 12; seq++) rest = yield* moveTo(s, 95, 50, seq)
        const trembled = yield* moveTo(s, 95, 50.25, 13)
        expect(centreX(rest, "tag")).toBeCloseTo(20, 6)
        expect(Math.abs(centreX(trembled, "tag") - centreX(rest, "tag"))).toBeLessThanOrEqual(42.91)
        expect(centreX(trembled, "tag")).toBeCloseTo(20, 6)
      })
  )
})

describe("GROUP_SHIFT: a vary puts its held part under the pointer by a shift taken back through its group's map", () => {
  /** The slider drawn twice as large by a group: the knob's own box as `sceneAt` draws it, doubled by the group. */
  const grouped = (value: number): Scene.Scene => ({
    ...Scene.empty(600, 200),
    groups: [{ id: "track", transform: [2, 0, 0, 2, 0, 0] }],
    marks: Array.map(sceneAt(value).marks, (m) => ({ ...m, group: "track" }))
  })
  /**
   * The knob's centre on the preview answering a move to (500, 100) after a press on it at 150, drawn by `draw`: only
   * the start's value is ever drawn, so the preview draws its render with the knob moved.
   */
  const drag = (draw: (value: number) => Scene.Scene) =>
    Effect.gen(function*() {
      const target = slider({
        spec: (state) => continuous(state, 2),
        render: (state) => (state.value === 150 ? Effect.succeed(draw(state.value)) : Effect.never)
      })
      const s = yield* Drag.start(target, { ...pressAt(150, { scale: 2 }), scene: draw(150) })
      yield* s.awaitSettled
      yield* s.move(Drag.sample({ x: 500, y: 100 }, 1, 16))
      const p = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      return Option.getOrUndefined(Option.map(p, (p) => centreX(p, KNOB)))
    })

  /**
   * The vary of the value, guessed exactly (`knobAt(value, 2)`), pressed on the knob's centre at 150, (300, 100), and
   * led to (500, 100): the solve puts the value at 250, whose render never lands, and a vary's held part is drawn with
   * its grabbed point where the numbers put it, under the pointer (view.ts `placedOf`): the start's render, its knob
   * centred on 300, moved 200 px, centred on 500. Drawn at scale 2 by `sceneAt(value, 2)` it is. Drawn by a group that
   * doubles it, the 200 px are taken back through the group's map, 100 of the knob's own px, which the group doubles:
   * centred on 500 too. Added to the knob's own points as drawn, they were doubled with them: centred on 700, 200 px
   * past the pointer. (Led past the track's end, as this rig was at first, the knob now stays where the value 300 puts
   * it, the render there landed, and nothing is moved: PAST_REACH, `./diagnosed.test.ts`.)
   */
  it.effect(
    "a vary's held part inside a group that scales it lands under the pointer, as the same drawing without the group does",
    () =>
      Effect.gen(function*() {
        const plain = yield* drag((value) => sceneAt(value, 2))
        const inGroup = yield* drag(grouped)
        expect([plain, inGroup]).toEqual([500, 500])
      })
  )
})

describe("OPEN_INTO_CLOSED: an open line blended into a closed outline is retraced, its ends on the outline's corners", () => {
  /** A polygon as the docs rig draws one (Shapes.ts `polygon`): a straight cubic a side, open or closed. */
  const outline = (pts: ReadonlyArray<readonly [number, number]>, closed: boolean): Scene.Outline => {
    const out: Array<number> = [pts[0]?.[0] ?? 0, pts[0]?.[1] ?? 0]
    for (let i = 1; i <= (closed ? pts.length : pts.length - 1); i++) {
      const [a = [0, 0], b = [0, 0]] = [pts[i - 1], pts[i % pts.length]]
      out.push(a[0], a[1], b[0], b[1], b[0], b[1])
    }
    return Scene.cubicOutline([{ points: out, closed }])
  }
  /** A scene of one lip. */
  const lip = (o: Scene.Outline): Scene.Scene => ({
    ...Scene.empty(40, 20),
    marks: [{ _tag: "Path", id: "lip", role: "decoration", outline: o }]
  })

  /**
   * A shut mouth, an open line from (0, 10) through (10, 10) to (20, 10), blended into the same mouth opened 2 px: the
   * upper lip again, then the lower lip back at 0.8 of its width, closed, as the docs face draws its mouth once it
   * opens past 0.4 px (Shapes.ts `faceMarks`: 7 points open, 14 closed). Both span x from 0 to 20, each with a corner
   * at (20, 10), so every blend spans 0 to 20 too, only the lower lip growing in. Morph ran a closed outline met by an
   * open one as an open chain from its start round to its end, the start again, so the line's far end went toward
   * (0, 10): the right edge at 18 a tenth of the way in, 15.49 at a quarter, 15.52 half way (on the docs face, a
   * landing's fade of the shut mouth into one 5% open pulled its right corner 12 px in). Now it retraces the line.
   */
  it(
    "an open line blended into a closed outline of its extent keeps its extent: its far corner stays on the outline's (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const rights = Array.map([0.1, 0.25, 0.5, 0.75, 0.9], (t) => {
        const b = Scene.boundsOf(Morph.between(open, shut, t), ["lip"])
        return Number.round(b.x + b.width, 2)
      })
      expect(rights).toEqual([20, 20, 20, 20, 20])
    }
  )

  /** A blend or a transition's frame, `t` of the way, as its lip's box: x, y, width and height, to hundredths. */
  const boxAt = (scene: Scene.Scene): ReadonlyArray<number> => {
    const b = Scene.boundsOf(scene, ["lip"])
    return Array.map([b.x, b.y, b.width, b.height], (v) => Number.round(v, 2))
  }
  const film = (from: Scene.Scene, to: Scene.Scene) => (t: number) =>
    Transition.between(from, to, { curve: "linear" }).at(t * 200)
  const AT = [0.1, 0.25, 0.5, 0.75, 0.9]

  /**
   * Retraced, the line runs out along the upper lip and back along the lower, its ends on the outline's corners at
   * (0, 10) and (20, 10): out along two sides of 10 px, back along four (4.47, 6, 6 and 4.47 px), each way cut in ten.
   * The way back is 2 px a piece across, and so is the lower lip (its sides cut 2, 3, 3 and 2), so each point of the
   * lower lip meets the line straight above it: the lip grows down from the line, the box 20 wide from x 0 and 2t deep
   * from y 10 at t, the closed mouth's weight. Closing or opening, by a blend or a transition, alike.
   */
  it(
    "an open line and a closed outline blend either way, and by a transition, within the extent they share, the lower lip growing down from the line (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const opening = Array.map(AT, (t) => [0, 10, 20, Number.round(2 * t, 2)])
      const closing = Array.map(AT, (t) => [0, 10, 20, Number.round(2 * (1 - t), 2)])
      expect(Array.map(AT, (t) => boxAt(Morph.between(open, shut, t)))).toEqual(opening)
      expect(Array.map(AT, (t) => boxAt(Morph.between(shut, open, t)))).toEqual(closing)
      expect(Array.map(AT, (t) => boxAt(film(open, shut)(t)))).toEqual(opening)
      expect(Array.map(AT, (t) => boxAt(film(shut, open)(t)))).toEqual(closing)
    }
  )

  /**
   * A line of two sides into a lens of two curves, (0, 10) over (5, 8) and (15, 8) to (20, 10) and back under (15, 12)
   * and (5, 12), has as many points, so a blend took it point by point as written: the line's end met the lens's start
   * again. Retraced, the line runs out along the upper curve and back along the lower, so the lens grows from the line:
   * the curves' extremes, 8.5 and 11.5 at their middles, are 10 ∓ 1.5t at t, the box from y 10 - 1.5t, 3t deep.
   */
  it(
    "a line blended into a lens of as many points grows the lens from the line within the line's extent, not as written (morph outline.ts fitsAsWritten, retraced)",
    () => {
      const line = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const lens = lip(
        Scene.cubicOutline([{ points: [0, 10, 5, 8, 15, 8, 20, 10, 15, 12, 5, 12, 0, 10], closed: true }])
      )
      const grown = Array.map([0.1, 0.5, 0.9], (t) => [0, Number.round(10 - 1.5 * t, 2), 20, Number.round(3 * t, 2)])
      expect(Array.map([0.1, 0.5, 0.9], (t) => boxAt(Morph.between(line, lens, t)))).toEqual(grown)
      expect(Array.map([0.1, 0.5, 0.9], (t) => boxAt(film(line, lens)(t)))).toEqual(grown)
    }
  )

  /** The lip's contour as a blend leaves it: how many segments, and whether it closes. */
  const shapeOf = (scene: Scene.Scene): string => {
    const m = scene.marks[0]
    const c = m?._tag === "Path" ? m.outline.contours[0] : undefined
    return c === undefined ? "none" : `${(c.points.length - 2) / 6} ${c.closed ? "closed" : "open"}`
  }

  /**
   * A drag's landings begin fades over fades: here the lip shut, then open, then open again, each fade 0.7 of the way
   * to the new, forty times. The shut lip runs 40.94 px round (the upper lip 20, its sides 4.47 each and the lower lip
   * 12) and the line 40 retraced, so at a segment every 2 px each is cut to 20, the line's ends on the lip's corners
   * 10 segments apart each way. Each fade after meets a closed loop of 20 with the line's ends on its corners 0 and
   * 10, so it stays 20, and closed. Run open, the count grew a segment every round or so: 33 after forty.
   */
  it(
    "fades begun over fades of an open lip and a closed one keep its count: 20 segments, closed, every time (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const renders = [shut, open, open]
      const shapes: Array<string> = []
      let shown = open
      for (let k = 0; k < 40; k++) {
        shown = Morph.between(shown, renders[k % 3] ?? open, 0.7)
        shapes.push(shapeOf(shown))
      }
      expect(shapes).toEqual(Array.makeBy(40, () => "20 closed"))
    }
  )
})

describe("GROUP_SNAPS: a landing's fade moves a mark its group places as the group moves", () => {
  /** The slider with a tag in group `tags`, a 10 × 10 box about the group's origin, the group moved to (value, 20). */
  const grouped = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const tag: Scene.Mark = {
      _tag: "Rect",
      id: "tag",
      role: "node",
      group: "tags",
      x: -5,
      y: -5,
      width: 10,
      height: 10
    }
    return { ...scene, groups: [{ id: "tags", transform: [1, 0, 0, 1, value, 20] }], marks: [...scene.marks, tag] }
  }
  /** The tag's left edge as drawn, its group's map applied. */
  const left = (p: Drag.Preview<Slider>) => Scene.boundsOf(p.scene, ["tag"]).x

  /**
   * Pressed at 50 and moved onto the stop at 150, whose render is held back till the pointer rests there; then it lands
   * and fades in over `admitMs` (120 ms), 2/15 a 16 ms sample (`fade.test.ts`). Law 2 lets a mark move, at rest, the
   * scene's diagonal per `admitMs`: sqrt(300² + 100²) × 16 / 120 + 0.5 = 42.66 px a sample. The tag's group moves
   * 100 px, the tag itself alike in both, so mixed with the fade the tag moves 100 × 2/15 = 13.33 px a sample and ends
   * at 145. The fade mixes the two scenes by `Morph.between` (view.ts `framedOf`), which took each group whole from the
   * heavier side (morph blend.ts `blendScene`): the tag stayed at 45 while the fade was under 0.5, then jumped 100 px.
   */
  it.effect(
    "a landing's fade moves a mark its group places with the group: 13.33 px a sample at rest, within still's 42.66, to 145",
    () =>
      Effect.gen(function*() {
        const gate = yield* Deferred.make<void>()
        const target = slider({
          spec: () =>
            Drag.closest(Array.map([50, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
          render: (state) => Effect.as(state.value === 150 ? Deferred.await(gate) : Effect.void, grouped(state.value))
        })
        const s = yield* Drag.start(target, { ...pressAt(50), scene: grouped(50) })
        yield* s.move(Drag.sample({ x: 150, y: 50 }, 1, 16))
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        const edges = [left(yield* s.latest)]
        for (let seq = 2; seq <= 9; seq++) edges.push(left(yield* moveTo(s, 150, 50, seq)))
        const steps = Array.map(Array.zip(edges, Array.drop(edges, 1)), ([a, b]) => Math.abs(b - a))
        expect(edges[edges.length - 1]).toBe(145)
        // No step past the bound: none of 100 px at once.
        expect(Array.filter(steps, (step) => step > 42.66)).toEqual([])
      })
  )
})

describe("UNASKED: a vary's numbers solved while its first render is out are asked for once it lands", () => {
  /** The slider with a tag drawn where its value is: a 10 × 10 box centred on (value, 20), which no drag holds. */
  const tagged = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const tag: Scene.Mark = { _tag: "Rect", id: "tag", role: "node", x: value - 5, y: 15, width: 10, height: 10 }
    return { ...scene, marks: [...scene.marks, tag] }
  }
  /**
   * The vary of the value, pressed on the knob at 150 and led to (350, 50), past the track's end, where it rests: the
   * solve holds the value at 300, the track's end. Its tag (`tag`, drawn at the value) and the drop, once settled.
   * `hold` holds the first render, the start's numbers' (150, which calibrates the guess), till the pointer is there.
   */
  const settled = (hold: boolean) =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      if (!hold) yield* Deferred.succeed(gate, undefined)
      const target = slider({
        spec: (state) => continuous(state),
        render: (state) => Effect.as(state.value === 150 ? Deferred.await(gate) : Effect.void, tagged(state.value))
      })
      const s = yield* Drag.start(target, { ...pressAt(150), scene: tagged(150) })
      for (let seq = 1; seq <= 4; seq++) {
        yield* s.move(Drag.sample({ x: 350, y: 50 }, seq, 16 * seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
      }
      yield* Deferred.succeed(gate, undefined)
      let p = yield* moveTo(s, 350, 50, 5)
      for (let seq = 6; seq <= 16; seq++) p = yield* moveTo(s, 350, 50, seq)
      // To hundredths: the solve holds the value at the track's end to its tolerance, 1e-6.
      const round = (x: number | undefined) => (x === undefined ? undefined : Number.round(x, 2))
      return { tag: round(Scene.boundsOf(p.scene, ["tag"]).x), value: round(Option.getOrUndefined(p.choice)?.value) }
    })

  /**
   * Law 6 (`order`) has a continuous state's scene settle alike whenever its renders land. Landing as asked, 300's
   * render lands: the tag is drawn at 300, its box from 295, and the drop is 300. With the first render held, the value
   * is 300 too, and the start's render, of 150, lands after the solve has left it: nothing else is asked for, so its
   * landing asks for the newest numbers, 300 (land.ts `landVary`), whose render lands as well: the tag at 295 again.
   *
   * Nothing asked for 300's render before: match.ts `evalVary` wants a solve's numbers only when the solve moves them,
   * and while the start's render was out it kept wanting that one; once it landed (`landVary` cleared `wanted`) the
   * solve, held at the track's end, gave back the numbers it had, and the drag settled on 150's render, the knob
   * shifted under the pointer and the tag left at 150, from 145, though the drop was 300.
   */
  it.effect(
    "a vary whose first render is out while the solve goes on to the track's end settles on the newest numbers' render: the tag drawn at 300, as the value and the drop are",
    () =>
      Effect.gen(function*() {
        const asAsked = yield* settled(false)
        const held = yield* settled(true)
        expect([asAsked, held]).toEqual([{ tag: 295, value: 300 }, { tag: 295, value: 300 }])
      })
  )
})

describe("FACE_FOLLOW: a step past two stops the pointer cannot tell apart is shown at once", () => {
  /**
   * The slider at `value` with a lamp: a 10 × 10 box in no part, lit, dimmed to 0.4 at 100.51 and lit again from
   * 100.51 ± 0.51, as Parcel's right pupil and glint dim as a face winks.
   */
  const lampAt = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const opacity = 1 - 0.6 * Math.max(0, 1 - Math.abs(value - 100.51) / 0.51)
    const lamp: Scene.Mark = {
      _tag: "Rect",
      id: "lamp",
      role: "node",
      x: 280,
      y: 4,
      width: 10,
      height: 10,
      paint: { opacity }
    }
    return { ...scene, marks: [...scene.marks, lamp] }
  }
  const stop = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })
  const join = (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
    value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
  })
  const lamp = slider({
    spec: () => Drag.between([stop(100), stop(100.51), stop(110)], { join }),
    render: (state) => Effect.succeed(lampAt(state.value))
  })

  /**
   * Pressed on the knob at 100, out to 110 and back to 100 (by 5 px, 3.5 and 1.5, each landed), then 0.51 px on to
   * 100.51: the settled preview's knob centre and lamp opacity, to thousandths.
   */
  const atNear = (start: Starter) =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* start(lamp, { ...pressAt(100), scene: lampAt(100) })
      const moves = [[110, 1], [105, 2], [101.5, 3], [100, 4], [100.51, 5]] as const
      yield* Effect.forEach(moves, ([x, seq]) => moveTo(s, x, 50, seq), { concurrency: 1, discard: true })
      const p = yield* s.latest
      const opacity = Array.findFirst(p.scene.marks, (m) => m.id === "lamp").pipe(
        Option.flatMap((m) => Option.fromUndefinedOr(m.paint?.opacity))
      )
      return [Number.round((boxOf(p, KNOB)?.x ?? NaN) + 5, 3), Number.round(Option.getOrElse(opacity, () => NaN), 3)]
    }))

  /**
   * The three stops' anchors are where they draw the knob, 100, 100.51 and 110. On the 300 × 100 track, 316.23 px
   * across, the lamp's 0.6 is 189.74 px. What a mark changes per px between two stops a px apart or more (glides'
   * rate, feel/rate.ts; the engine's `leverageOf`, view.ts, reads the same off the stops drawn) is at most 189.74 over
   * 100.51 to 110's 9.49 px, 19.99. 100 and 100.51 lie under a px apart, and neither reads a rate off them (their
   * 189.74 px over 0.51 would be 372.03): they are twins, which the pointer cannot tell apart, and glides lets a step
   * that passes both change each mark as much more as they change it (`Twins`): the lamp 189.74 px, the knob 0.51. The
   * step on from 100 to 100.51 passes both, so glides allows the lamp 2 × 19.99 × 0.51 + 0.5 + 189.74 = 210.63 px:
   * 100.51's render, landing, dims it by 189.74, the knob 0.51 px on. Shown at once, as with the kernel's `fadeIn`
   * off, the settled preview draws the knob under the pointer and the lamp at 0.4: [100.51, 0.4]. The engine reads the
   * twins the pointer passed since the render drawn last changed, at 100, as glides does (view.ts `twinsPassed`).
   * Counting nothing for them, it faded in the lamp's 189.74 px, past the 20.89 that the step's 0.51 px of travel
   * explains, and the settled preview was the fade's first frame, 100's render, [100, 1], as Parcel's mouth stepped
   * between laughing and grinning, 0.51 px apart at its grab, the right glint dimmed 0.76 (419.31 px of 551.73)
   * against a spread of 328.63 (FACE_FOLLOW).
   */
  it.effect("the step to 100.51, past the twins 100 and 100.51, is shown at once: the knob at 100.51 and the lamp at 0.4, as with fadeIn off", () =>
    Effect.gen(function*() {
      expect(yield* atNear(Drag.start)).toEqual([100.51, 0.4])
      expect(yield* atNear(makeEngine({ ...defaultKernel, fadeIn: false }))).toEqual([100.51, 0.4])
    }))

  it.effect(
    "at 100.51's anchor, 0.51 px on from 100's, the settled preview draws the knob within half a px of the pointer, as follow asks (view.ts landingFade, twinsPassed; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const [knob] = yield* atNear(Drag.start)
        expect(Math.abs((knob ?? NaN) - 100.51)).toBeLessThanOrEqual(0.5)
      })
  )
})

describe("FOLD_JUMPS: a vary shows its solve at once where a move ends the minimum of its miss it was in", () => {
  /** The knob's centre on an L-shaped track: from (100, 50) right to the corner (200, 50) at 100, then down. */
  const trackAt = (t: number): Scene.Point => (t <= 100 ? { x: 100 + t, y: 50 } : { x: 200, y: t - 50 })
  /** The slider on the track: the knob a 10 × 10 box centred on `trackAt(value)`. */
  const onTrack = (value: number): Scene.Scene => {
    const at = trackAt(value)
    return {
      ...Scene.empty(300, 200),
      marks: [{ _tag: "Rect", id: KNOB, role: "node", part: KNOB, x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
    }
  }
  /** A vary of the value along the track, 0 to 200, guessed exactly. */
  const track = slider({
    spec: (state) =>
      Drag.vary<Slider>({
        params: [state.value],
        action: ([value = 0]) => ({ value }),
        guess: ([value = 0]) => trackAt(value),
        constraints: [([value = 0]) => -value, ([value = 0]) => value - 200]
      }),
    render: (state) => Effect.succeed(onTrack(state.value))
  })

  /**
   * Pressed on the knob at 50, (150, 50), and led straight down to (150, 120), where the miss has two minima: the
   * first leg's at 50, 70 px off, and the second's at 170, (200, 120), 50 px off. The solve keeps the one it is in, 50.
   * Led right along y = 120 in 1.5 px steps, it follows the first leg's, x − 100, 70 px off, to 99.5 at x = 199.5,
   * where the corner lies 70.002 px off: a minimum 0.002 px deep. At x = 201 the first leg has no point nearer than
   * its corner, 70.007 px off, and down the second leg the miss falls to 1 px at 170: the solve answers 170, shown at
   * once, and the knob the state shown draws jumps from (199.5, 50) to (200, 120), 70.00 px, as the pointer moves
   * 1.5 px. The knob moves a px a unit along the track and the solve a unit a px of the pointer along it, so law 5
   * lets the state shown move it twice that over the pointer's move, and half a px: 3.5 px.
   * Parcel's lids meet it off their reach. The right lid from standing (LID_JUMPS), blend's walk 33.8 px inside the
   * arc its grabbed point takes: at 87.75° the miss is 33.798 px, a minimum 0.013 px deep where the lid's box passes
   * from the free edge's corner to the hinge's at 89°; 1.49 px on it falls from there to 13.36 px at 150.5°, and the
   * solve shows 150.59°. The left lid placed off the middle and leaning (LID_SHUTS), handed to the vary by `whenFar`
   * 64.79 px from its grabbed point: its start, 0°, is a minimum held by the range's floor (64.793 px there, 64.814 at
   * 4°, the lid opening carrying the point right before up), the lid shown shut, the tape whole; 2.35 px on the miss
   * falls from 0° to 15.62 px at 160.25°, and the solve runs to the range's end, 160.43°. A `VarySolver` that cuts
   * LM's answer to 1.5 px of the grabbed point a solve, blend holds on Parcel's flaps; to 3 px, small does.
   * Paced, the numbers shown go from where they are toward the solve's, the knob at most twice the pointer's move along
   * its way a sample, 3 px for 1.5: on the first leg the knob moves 1.5 px a step, as the pointer; from x = 201 the
   * numbers shown go round the corner and down the second leg toward 170, 3 px of the knob's way a step, measured in
   * 32 straight pieces of it: the first, 99.5 to 101.70, cuts the corner, 1.77 px, so the step reaches 102.93, 2.97 px
   * straight from (199.5, 50), then 3.00 px a step. The solve goes on from 170, the minimum it is in.
   */
  it.effect(
    "on an L-shaped track, led 70 px off its first leg and along it in 1.5 px steps, the knob the state shown draws moves at most the 3.5 px law 5 allows a step: past the corner the numbers shown glide toward 170, 3 px of the track a step (m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(track, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
        let seq = 0
        const shownAt = (x: number, y: number) =>
          Effect.map(moveTo(s, x, y, ++seq), (p) => trackAt(Option.getOrUndefined(p.shown)?.value ?? NaN))
        for (let y = 55; y < 120; y += 5) yield* shownAt(150, y)
        const knobs = [yield* shownAt(150, 120)]
        for (let k = 1; k <= 40; k++) knobs.push(yield* shownAt(150 + 1.5 * k, 120))
        const step = (a: Scene.Point, b: Scene.Point) => Math.hypot(b.x - a.x, b.y - a.y)
        const steps = Array.zipWith(Array.dropRight(knobs, 1), Array.drop(knobs, 1), step)
        const most = Array.reduce(steps, 0, (m, d) => Number.max(m, d))
        expect(most).toBeLessThanOrEqual(3.5)
      })
  )

  /**
   * Led as above to x = 201, the numbers shown are on their way round the corner, at 102.93, toward 170; there the
   * pointer stops, a sample every 16 ms at (201, 120). At rest the pointer pays by time, as it pays a landing's fade:
   * 64 px over 120 ms, 8.53 px a sample (glide.ts `step`), and law 2 lets the state shown move a mark that much. So the
   * numbers go on along the second leg 8.53 px of the knob's way a sample: 111.46, 119.99, 128.53, 137.06, 145.59,
   * 154.13, 162.66, and at the eighth sample 170, the knob at (200, 120), a px from the pointer. Paced by the pointer's
   * travel alone, twice none at rest, they stay at 102.93 till the pointer moves: stopped past a fold, the vary shows
   * numbers its solve has left, the knob 67.07 px off the pointer, and dropped there it drops them (m2-drag, M2).
   */
  it.effect(
    "stopped past the corner, the numbers shown go on to 170 by time, 8.53 px of the knob's way a 16 ms sample: they do not stay where the pointer stopped them (m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(track, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
        let seq = 0
        const shownAt = (x: number, y: number) =>
          Effect.map(moveTo(s, x, y, ++seq), (p) => Number.round(Option.getOrUndefined(p.shown)?.value ?? NaN, 2))
        for (let y = 55; y <= 120; y += 5) yield* shownAt(150, y)
        for (let k = 1; k < 34; k++) yield* shownAt(150 + 1.5 * k, 120)
        const shown = [yield* shownAt(201, 120)]
        for (let k = 1; k <= 8; k++) shown.push(yield* shownAt(201, 120))
        expect(shown).toEqual([102.93, 111.46, 119.99, 128.53, 137.06, 145.59, 154.13, 162.66, 170])
      })
  )

  /**
   * The same L, with no constraints of its own, its values below 0 refused by the check (`apply`), as a slice's below
   * its Schema's floor are, and drawn on a third leg, from (150, 50) straight down: value -t at (150, 50 + t). Pressed
   * on the knob at 50, (150, 50), and moved at once to (150, 120): the solve from 50 stays in its minimum, 70 px off, so
   * the switch's first solve scans for the numbers nearest the pointer, 8 at a step each way (solve.ts
   * `nearestNumbers`). Down, 50 less 15 steps is -70, drawn on the pointer, but the check refuses it; up, 50 and 15
   * steps is 170, (200, 120), 50 px off. Scanning only what the check keeps, the solve goes on from 170, stays there,
   * and shows it at once, 20 px nearer than 50. Scanning the refused -70 too, its solve was refused as it is kept to
   * the check (`kept`), and the vary showed 50 still, 70 px off, missing the nearer minimum that the check keeps.
   */
  it.effect("a switch's first solve scans only numbers the check keeps: it shows 170, not 50 where -70 is refused (M5)", () =>
    Effect.gen(function*() {
      const legAt = (t: number): Scene.Point => (t < 0 ? { x: 150, y: 50 - t } : trackAt(t))
      const legs = slider({
        spec: (state) =>
          Drag.vary<Slider>({
            params: [state.value],
            action: ([value = 0]) => ({ value }),
            guess: ([value = 0]) => legAt(value)
          }),
        render: (state) => {
          const at = legAt(state.value)
          return Effect.succeed({
            ...Scene.empty(300, 200),
            marks: [{
              _tag: "Rect",
              id: KNOB,
              role: "node",
              part: KNOB,
              x: at.x - 5,
              y: at.y - 5,
              width: 10,
              height: 10
            }]
          })
        },
        apply: (_, action) => (action.value < 0 ? Option.none() : Option.some(action))
      })
      const s = yield* Drag.start(legs, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
      const p = yield* moveTo(s, 150, 120, 1)
      expect(Number.round(Option.getOrUndefined(p.shown)?.value ?? NaN, 2)).toBe(170)
    }))
})
