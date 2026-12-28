/**
 * What a `vary`'s solve shows, asks for and lets go, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - EDGE_STUCK (law 4, `follow`; Parcel's BOX_FOLLOW): a vary whose guess holds its numbers within its constraints, as
 *   Parcel's holds each in the kit's range (`Posing.ts` `varied`), solved to their edge. The solvers read each
 *   number's slope a step on from the numbers (services.ts `jacobian`, COBYLA's simplex), past the edge, where the
 *   guess draws the part as at the edge: no slope, and the solve stayed there when the pointer came back. Parcel's
 *   box squashed to its 1.3 stayed so, its front 16.19 px from the pointer where 1.16 draws it 0.84 px off; drawn
 *   under the pointer, before PAST_REACH, the front hid it. Fixed by m2-drag: a slope is read a step back where the
 *   step on leaves the constraints (services.ts `inward`).
 * - REST_CYCLE (law 4, `follow`, at rest past the anchors; the free layout's): a vary whose render rounds its numbers,
 *   as the free layout's router pins a node to a tenth of a px. A landed render corrects the guess by where it draws
 *   the grabbed point, and each sample at rest solves again under it: numbers a rounding off, a render asked for them,
 *   whose landing corrects the guess again, at every sample, where drag-semantics §7 asks for none. Fixed in M5
 *   (m5-drag-parked): a landing that moves the guess's offset less than a render's rounding, a tenth of a px, corrects
 *   nothing (land.ts `ROUNDING`).
 * - PAST_REACH (law 4, `follow`, at rest past the anchors since m2-feel-laws' second round; found when no law saw it):
 *   a vary's held part past the vary's reach, as the slider's knob past the track's end and the arm's knob past where
 *   its hand reaches (`../feel/arm.ts`). The preview drew it under the pointer whatever the numbers, off the state it
 *   shows, where drag-semantics §7 puts it at the nearest point the constraints allow: a drop landed on that state and
 *   the part jumped back. Fixed by m2-drag: the part is drawn where the numbers shown put it (the arm's knob at its
 *   hand, (578.95, 300)), going there as far as the pointer pays, as a landed target glides, so a solve that moves it
 *   far does not jump it; the scene a landing fades in over follows it there.
 * - FRESH_NUMBERS (law 6, `order`, which hung on it, and fails on it since its landings at a stop are bounded): a
 *   `VarySolver` that answers the numbers a vary has in a new array, as one written with `Array.map` does, asked for a
 *   render at every sample, at rest too. Fixed by m2-drag: a solve's numbers are new where they put the grabbed point a
 *   ten-thousandth of a px from the vary's (`sameNumbers`).
 * - GROUP_SHIFT (law 4, `follow`; Parcel's BOX_FOLLOW): a vary's held part was shifted inside its group by a delta
 *   measured where it is drawn. Fixed by m2-drag: the delta is taken back through the group's map (and the camera's,
 *   and a pose about a fixed point) before it moves the part's own points.
 * - UNASKED (law 6, `order`; Parcel's BOX_ORDER): a vary's numbers solved while its first render is out were never
 *   asked for once it landed. Fixed by m2-drag: a landing of numbers the solve has left asks for the newest, where
 *   nothing else is asked for.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { boxOf, continuous, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

/** A mark's centre as drawn (every group's map applied), x. */
const centreX = (p: Drag.Preview<Slider>, id: string): number => {
  const b = Scene.boundsOf(p.scene, [id])
  return b.x + b.width / 2
}

describe("EDGE_STUCK: a vary solved to its constraints' edge follows the pointer back", () => {
  /** The slider's vary of its value, kept on the track (0 to 300), its guess holding the value there too. */
  const held = (from: Slider): Drag.Spec<Slider> =>
    Drag.vary<Slider>({
      params: [from.value],
      action: ([value = 0]) => ({ value }),
      guess: ([value = 0]) => knobAt(Number.clamp(value, { minimum: 0, maximum: 300 })),
      constraints: [([value = 0]) => -value, ([value = 0]) => value - 300]
    })
  /** Pressed on the knob at 250, walked to 350 and back, 4 px a sample, settling at each: the value, the knob's box. */
  const walked = (solver: Layer.Layer<Drag.VarySolver>) =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: (state) => held(state) }), pressAt(250))
      let p = yield* s.latest
      for (let k = 1; k <= 25; k++) p = yield* moveTo(s, 250 + 4 * k, 50, k)
      for (let k = 26; k <= 50; k++) p = yield* moveTo(s, 450 - 4 * k, 50, k)
      const value = Option.getOrUndefined(Option.map(p.shown, (v) => Number.round(v.value, 2)))
      const knob = boxOf(p, KNOB)
      return { value, knob: knob === undefined ? undefined : Number.round(knob.x, 2) }
    }).pipe(Effect.provide(solver))

  /**
   * Past 300 the constraint `value - 300` stops the solve at the track's end, to its tolerance: 300 and a millionth at
   * most (dragTypes.ts `tolerance`). The knob is drawn there, its box from 295 (PAST_REACH), and stays while the
   * pointer comes back to 300. Read back from the edge where the step on leaves the constraints, as the engine reads a
   * guess-less vary's slope (memory.ts `reading`), the value's slope is 1 there, and the solve follows the pointer
   * back: value 250, the knob's box from 245, under the pointer. Back on the track, at 298, Levenberg-Marquardt read it
   * a step on, 0.3 (a thousandth of the value), at 300.3, where the guess draws the knob at 300 as at the edge: the
   * slope was 0, and so was the step, so the value stayed at 300 and the knob's box at 295 while the pointer went on to
   * 250. COBYLA read it the same way, its step as far on as the pointer was from the knob.
   */
  it.effect(
    "the slider walked past the track's end to 350 and back to 250 shows value 250, its knob under the pointer, with either solver: the slope read back from the edge (services.ts inward; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const lm = yield* walked(Drag.layerLevenbergMarquardt)
        const cobyla = yield* walked(Drag.layerCobyla)
        expect({ lm, cobyla }).toEqual({ lm: { value: 250, knob: 245 }, cobyla: { value: 250, knob: 245 } })
      })
  )
})

describe("REST_CYCLE: a vary at rest asks for no render, however its render rounds the numbers it draws", () => {
  /** A value to tenths, as the free layout's router pins a node to a tenth of a px. */
  const tenths = (value: number): number => Number.round(value, 1)
  /** The values the slider's continuous drag asks renders of while the pointer rests at 55.04, drawn to tenths. */
  const askedAtRest = Effect.gen(function*() {
    const asked: Array<number> = []
    const target = slider({
      spec: (state) => continuous(state),
      render: (state) =>
        Effect.sync(() => {
          asked.push(state.value)
          return sceneAt(tenths(state.value))
        })
    })
    const s = yield* Drag.start(target, pressAt(50))
    yield* moveTo(s, 55, 50, 1)
    yield* moveTo(s, 55.04, 50, 2)
    const moved = asked.length
    for (let k = 3; k <= 12; k++) yield* moveTo(s, 55.04, 50, k)
    return Array.map(asked.slice(moved), (value) => Number.round(value, 2))
  })

  /**
   * Pressed on the knob at 50, the pointer moves to 55 and then 0.04 px on, the drag settling at each; then it rests at
   * 55.04 ten samples. The vary's guess puts the knob at its value, and a landed render corrects the guess by where it
   * draws the knob (land.ts `calibrate`: the offset, the render's less the guess's), which here is the value to tenths.
   * 55's render draws it at 55: no correction. 55.04's draws it at 55.0: -0.04, so the first sample at rest solves
   * 55.08, whose render draws it at 55.1: +0.02; then 55.02 (-0.02), 55.06 (+0.04), 55 (0), 55.04 (-0.04), and round
   * again, each 0.02 px or more from the numbers the vary has, past `sameNumbers`' ten-thousandth: a render asked at
   * each of the ten samples at rest, 55.08, 55.02, 55.06, 55, 55.04 twice over, where drag-semantics §7 asks for none.
   * The free layout's pin cycled so at rest past its reach (`../laws/drag-feel.ts`), each landing fading in, so
   * `follow` found its preview off the render of the state shown. A correction under a tenth of a px is within the
   * render's rounding, and corrects nothing (land.ts `ROUNDING`): 55.04's landing leaves the guess as 55's left it, so
   * the samples at rest solve 55.04 again, and nothing new is asked (REST_CYCLE: m2-drag, M2; M5).
   */
  it.effect("ten samples at rest ask for no render, the knob drawn to tenths (REST_CYCLE: m2-drag, M2)", () =>
    Effect.map(askedAtRest, (asked) => expect(asked).toEqual([])))

  /** The values the slider's continuous drag asks renders of, the pointer moving a px a sample from 55.04 to 60.04. */
  const askedMoving = Effect.gen(function*() {
    const asked: Array<number> = []
    const target = slider({
      spec: (state) => continuous(state),
      render: (state) =>
        Effect.sync(() => {
          asked.push(state.value)
          return sceneAt(tenths(state.value))
        })
    })
    const s = yield* Drag.start(target, pressAt(50))
    for (let k = 0; k <= 5; k++) yield* moveTo(s, 55.04 + k, 50, k + 1)
    return Array.map(asked, (value) => Number.round(value, 2))
  })

  /**
   * Pressed on the knob at 50 and moved to 55.04, then a px a sample to 60.04, each landing before the next. The start's
   * numbers, 50, are asked first, to calibrate the guess (drawn at 50.0: no correction). Drawn to tenths, each landing
   * corrects the guess by its rounding (land.ts `calibrate`), and the next solve answers it: 55.04 drawn at 55.0
   * (-0.04), so 56.04 solves 56.08, drawn at 56.1 (+0.02); 57.04 solves 57.02 (-0.02), 58.04 solves 58.06 (+0.04),
   * 59.04 solves 59 (0), 60.04 solves 60.04: asked 50, 55.04, 56.08, 57.02, 58.06, 59, 60.04, the knob drawn against
   * the pointer by the rounding of the render before. A landing's correction smaller than its render's rounding is
   * none: each solve answers the pointer, 55.04, 56.04, 57.04, 58.04, 59.04, 60.04 (REST_CYCLE in motion: m2-drag, M2).
   */
  it.effect("moving a px a sample, the values asked are the pointer's, the knob drawn to tenths (REST_CYCLE: m2-drag)", () =>
    Effect.map(askedMoving, (asked) => expect(asked).toEqual([50, 55.04, 56.04, 57.04, 58.04, 59.04, 60.04])))
})

describe("PAST_REACH: a vary's held part is drawn where its numbers put it, at the nearest point its constraints allow", () => {
  /**
   * The slider's continuous drag, kept on the track (0 to 300), pressed on the knob's centre at 250. The pointer walks
   * along the track to 350, 4 px a sample, the drag settling at each. Past 300 the constraint `value - 300` stops the
   * solve at the track's end: the value shown is 300, whose render draws the knob's box from 295 to 305, and a drop
   * lands on 300 (drag-semantics §7: a pointer past the vary's reach puts the part at the nearest point the
   * constraints allow, in one solve). The preview drew the knob under the pointer whatever the numbers, its box from
   * 345 to 355, 50 px past the end of the track the value shown stops at (view.ts placedOf moves a vary's held part to
   * the pointer less the press's offset, `heldAt`, as it moves a floating part): the knob jumps back 50 px at the drop.
   * The two-link arm (`../feel/arm.ts`) does the same: walked straight out past its reach to (707.70, 300), its hand
   * stops at (578.95, 300), the elbow at its least bend, and its knob is drawn at the pointer, 128.74 px off the hand.
   * Drawn where the numbers shown put it, the knob's box is at 295 on the last preview, and the drop lands on 300,
   * whose render draws it at 295 too: nothing jumps.
   */
  it.effect(
    "past a vary's reach the held part stays where the numbers shown draw it: the slider's knob walked to 350 shows value 300 and its box at 295, not under the pointer at 345, and the drop lands it there (view.ts placedOf)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(slider({ spec: (state) => continuous(state) }), pressAt(250))
        let p = yield* s.latest
        for (let k = 1; k <= 25; k++) p = yield* moveTo(s, 250 + 4 * k, 50, k)
        const value = Option.getOrUndefined(Option.map(p.shown, (v) => Number.round(v.value, 2)))
        const knob = boxOf(p, KNOB)
        const dropped = Option.getOrUndefined(Option.map(yield* s.drop, (v) => Number.round(v.value, 2)))
        expect({ value, knob: knob === undefined ? undefined : Number.round(knob.x, 2), dropped }).toEqual({
          value: 300,
          knob: 295,
          dropped: 300
        })
      })
  )
})

describe("FRESH_NUMBERS: a solve that finds the numbers a vary has asks for no render, in whatever array it answers", () => {
  /** Levenberg-Marquardt's numbers in a new array each time, as a solver written with `Array.map` answers them. */
  const copied = Layer.effect(
    Drag.VarySolver,
    Effect.map(Drag.VarySolver, (own) => Drag.VarySolver.of({ solve: (problem) => [...own.solve(problem)] }))
  ).pipe(Layer.provide(Drag.layerLevenbergMarquardt))
  /** The renders the slider's continuous drag asks for while the pointer rests at 100, walked there from 50. */
  const askedAtRest = (solver: Layer.Layer<Drag.VarySolver>) =>
    Effect.gen(function*() {
      let asked = 0
      const target = slider({
        spec: (state) => continuous(state),
        render: (state) =>
          Effect.sync(() => {
            asked += 1
            return sceneAt(state.value)
          })
      })
      const s = yield* Drag.start(target, pressAt(50))
      for (let k = 1; k <= 10; k++) yield* moveTo(s, 50 + 5 * k, 50, k)
      const walked = asked
      for (let k = 11; k <= 20; k++) yield* moveTo(s, 100, 50, k)
      return asked - walked
    }).pipe(Effect.provide(solver))
  /**
   * Pressed on the knob at 50, the pointer walks to 100, 5 px a sample, then rests there ten samples, the drag settling
   * at each. At rest the knob is under the pointer and each solve finds the numbers the vary has, value 100: the miss
   * is under a millionth of a px, so Levenberg-Marquardt's loop never runs and it answers the array it was given. No
   * render is asked for at rest (drag-semantics §7: a sample where the last one was finds the numbers it already has
   * and asks for no render). The same numbers in a new array asked for one at every sample, ten of ten: match.ts
   * evalVary read a solve's numbers as new by reference (`q !== v.params`), where view.ts reads a render's by
   * `sameNumbers`, to a ten-thousandth of a px. A `VarySolver` is swappable (PAT-20), and nothing asks it to answer the
   * array it was given. Law 6 (`order`) fails on it: at a stop it lets a held render land and moves to the same point
   * again while one is held, and each move asked for another, `settleFrames` times in a row (before its landings
   * there were bounded, it hung). Read by `sameNumbers` too, neither asks for one.
   */
  it.effect(
    "ten samples at rest ask for no render, the solver's numbers the vary's in the array it was given or in a new one (match.ts evalVary; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const own = yield* askedAtRest(Drag.layerLevenbergMarquardt)
        const fresh = yield* askedAtRest(copied)
        expect({ own, fresh }).toEqual({ own: 0, fresh: 0 })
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
   * it, the render there landed, and nothing is moved: PAST_REACH.)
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

  it.effect("a vary's held part that turns about a point of the page lands under the pointer, the point with it", () =>
    Effect.gen(function*() {
      // Half a turn about its own centre at the start draws the knob where it was; moved without the point, it would
      // be drawn as far to the other side, centred on 100.
      const turned = (value: number): Scene.Scene => {
        const drawn = sceneAt(value, 2)
        const pose: Scene.Pose = { rotate: 180, origin: { x: 300, y: 100 } }
        return { ...drawn, marks: Array.map(drawn.marks, (m) => (m.part === KNOB ? { ...m, pose } : m)) }
      }
      expect(yield* drag(turned)).toBe(500)
    }))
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
