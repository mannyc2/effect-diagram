/**
 * What a match holds, and when it changes, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - CHATTER (law 3, `small`; spec 04 §4.1): `whenFar` over a `closest` that holds the start, as the catalog builds a
 *   type's drag (`whenFar(closest([stay, ...]), stay, { gapIn: 40, gapOut: 48 })`). Fixed: a match does not change
 *   back within the stickiness past where it changed, whichever combinator changed it.
 * - SNAP_TIMING (law 6, `order`): `whenFar` over a `closest` whose two stops are drawn at one point, the renders
 *   landing as asked or held till the stop, as a flowchart's re-layout draws a line's end for two nodes. Fixed: two
 *   states drawn at one place are the first listed's from the pointer's next move, whatever was shown; and the side of
 *   a `whenFar` it does not show lets go of its picks, so a tour past gapOut picks afresh.
 * - COALESCED (law 12, `rateInvariance`; the body's RATE_MATCHES): a 60 Hz move matched at its own point alone.
 *   Fixed in the engine: each point coalesced into a move is matched in turn, then the move's own.
 * - FIRST_NO_HOLD (law 13, `chainRoundTrip`; the body's BODY_ROUND_TRIP, and FIRST_MATCH): the first match held
 *   nothing for the start. Fixed by m2-drag (58c13c5e): the first match holds the start for the stickiness, as a
 *   match it shows.
 * - THIN_BLEND (law 2, `still`; Parcel's EYE_AT_REST): a between's weights followed tremor at rest. Fixed by m2-drag:
 *   within half a screen px of where the pointer last moved, a between is read there.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider, stops } from "./slider.ts"

/** A mark's centre as drawn (every group's map applied), x. */
const centreX = (p: Drag.Preview<Slider>, id: string): number => {
  const b = Scene.boundsOf(p.scene, [id])
  return b.x + b.width / 2
}

describe("CHATTER: a match does not change back within the stickiness past where it changed", () => {
  /**
   * The start at 50 and a stop at 90, 40 px apart, each guessed where its knob is drawn, the start the background
   * too. Pressed on the knob at (50, 50), the pointer goes round the stop at 90, 45 px from it, from (45, 50), 5 px
   * past the start, in steps of 5° and 10°: the start's gap grows as `sqrt(3625 + 3600 cos θ)`, the stop's stays 45,
   * so `whenFar` stays near (the nearer gap is 45 at most, under `gapOut`). At 105° the start is 51.90 px off, 6.90
   * more than the stop, under the 8 px stickiness: the start holds. At 100° it is 54.77 px off, 9.77 more: the stop at
   * 90 takes it, 45 px off. Then 3.5 px straight out from 90, to 48.5 px from it (57.26 from the start): the nearer
   * gap passes `gapOut`, and `whenFar` would go far, back to the start. Law 3 holds a match against changing back
   * within 8 px of where it changed, whichever combinator would change it, so 3.5 px on the stop at 90 still shows,
   * 7.5 px on (52.5 px from it), and back at 4.5 px on; 8.5 px on, 53.5 px from it and 60.98 from the start, `whenFar`
   * goes far, to the start. (Each step goes more than the 2 px of tremor, under which nothing shown gives way either.)
   * `whenFar`'s far/near hysteresis (match.ts `evalWhenFar`, on the nearest gap) is apart from `closest`'s stickiness
   * (`pick`): a switch `closest` made with the nearest gap between `gapIn` and `gapOut` was undone by `whenFar` as
   * little as `gapOut` minus that gap on.
   */
  it.effect(
    "a switch closest made 45 px from the stop holds up to 7.5 px on, past gapOut (48), where whenFar alone would go far, and gives way 8.5 px on: a match does not change back within the 8 px stickiness past where it changed",
    () =>
      Effect.gen(function*() {
        const start = Drag.state<Slider>({ value: 50 }, { guess: knobAt(50) })
        const target = slider({
          spec: () =>
            Drag.closest([start, Drag.state<Slider>({ value: 90 }, { guess: knobAt(90) })]).pipe(
              Drag.whenFar(start, { gapIn: 40, gapOut: 48 })
            )
        })
        const s = yield* Drag.start(target, pressAt(50))
        const round = Array.map([180, 175, 170, 165, 160, 150, 140, 130, 120, 115, 110, 105, 100], (deg) => {
          const t = (deg * Math.PI) / 180
          return { x: 90 + 45 * Math.cos(t), y: 50 + 45 * Math.sin(t) }
        })
        const seen: Array<string> = []
        for (const [i, at] of round.entries()) seen.push((yield* moveTo(s, at.x, at.y, i + 1)).matchId)
        const out = (100 * Math.PI) / 180
        for (const [i, r] of [48.5, 52.5, 49.5, 53.5].entries()) {
          const at = { x: 90 + r * Math.cos(out), y: 50 + r * Math.sin(out) }
          seen.push((yield* moveTo(s, at.x, at.y, round.length + 1 + i)).matchId)
        }
        // The start's own state shows as "", as the press does: twelve samples of it, then 90, held 3.5, 7.5 and 4.5 px
        // on, and the start 8.5 px on.
        expect(seen).toEqual([...Array.replicate("", 12), "value=90", "value=90", "value=90", "value=90", ""])
      })
  )
})

describe("SNAP_TIMING: two stops drawn at one point settle alike however their renders land", () => {
  /** Where 250 is guessed and where its render draws its knob; 150 is guessed and drawn at 150. */
  interface Stop250 {
    readonly guess: number
    readonly drawn: number
  }

  /**
   * The type's drag for a line's end, `whenFar(closest([stay, ...]), stay, 40 to 48 px)`, over the start at 50 and two
   * stops, 250 and 150, 150 guessed and drawn at 150 and 250 as `stop250` says. Drawn at 150, 250 is where 150 is, as
   * a flowchart's re-layout draws a line's end at one point for two nodes. Pressed on the knob at 50, the pointer walks
   * to 150 along the track, 10 px a sample, its renders landing as asked or held till it is there; then it goes
   * `depth` px down and back, 10 px a sample, and rests at 150 for 16 samples (2 `admitMs`), as law 6 rests. The
   * session, its last sample's `seq`, and its settled preview.
   */
  const arrive = (held: boolean, stop250: Stop250, depth: number) =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      if (!held) yield* Deferred.succeed(gate, undefined)
      const start = Drag.state<Slider>({ value: 50 }, { guess: knobAt(50) })
      const target = slider({
        spec: () =>
          Drag.closest([
            start,
            Drag.state<Slider>({ value: 250 }, { guess: knobAt(stop250.guess) }),
            Drag.state<Slider>({ value: 150 }, { guess: knobAt(150) })
          ]).pipe(Drag.whenFar(start, { gapIn: 40, gapOut: 48 })),
        render: (state) => Effect.as(Deferred.await(gate), sceneAt(state.value === 250 ? stop250.drawn : state.value))
      })
      const s = yield* Drag.start(target, pressAt(50))
      let seq = 0
      // A held render is not waited for: each sample waits for its answer alone.
      for (const x of Array.makeBy(10, (i) => 60 + 10 * i)) {
        seq += 1
        yield* s.move(Drag.sample({ x, y: 50 }, seq, 16 * seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
      }
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      const steps = depth / 10
      const tour = [...Array.makeBy(steps, (i) => 60 + 10 * i), ...Array.makeBy(steps, (i) => 40 + depth - 10 * i)]
      for (const y of tour) yield* moveTo(s, 150, y, ++seq)
      let end = yield* moveTo(s, 150, 50, ++seq)
      for (let i = 0; i < 16; i++) end = yield* moveTo(s, 150, 50, ++seq)
      return { s, seq, end }
    })

  /** The settled `matchId` of `arrive`. */
  const settledOn = (held: boolean, stop250: Stop250, depth: number) =>
    Effect.map(arrive(held, stop250, depth), ({ end }) => end.matchId)

  /** The settled `matchId` of `arrive`, and the one after a move 3 px down from 150, past the 2 px of tremor. */
  const settledThenMoved = (held: boolean, stop250: Stop250, depth: number) =>
    Effect.gen(function*() {
      const { end, s, seq } = yield* arrive(held, stop250, depth)
      const moved = yield* moveTo(s, 150, 53, seq + 1)
      return [end.matchId, moved.matchId]
    })

  /**
   * Along the track the start's gap is x - 50, and 150's is 150 - x, at its guess and at its render alike. At 100 both
   * are 50, past gapOut: whenFar goes far and shows the start. At 110 the start is 60 px off and the nearest stop 40,
   * 20 px nearer, past the 8 px stickiness: closest leaves the start, and 40 is inside gapIn, so whenFar shows it.
   *
   * - As asked, both renders have landed and been adopted by the first sample (adopting them changes nothing shown),
   *   so 250 and 150 are both at 150 from then on. At 110 they tie at 40, and `pick` gives a tie to the first: 250.
   * - Held, 250 is still at its guess, 140 px off at 110: closest shows 150. At 150 both renders land, and 250's
   *   target glides from its guess at the pointer's pace, 10 px a sample of the tour: adopting it would change what is
   *   shown, a tie going to the first.
   *
   * The tour goes 80 px down from 150. At y 100 the stops are 50 px off, past gapOut: whenFar goes far and shows the
   * start whatever closest picks, so adopting 250's target changes nothing shown, and it is adopted (glide.ts
   * `adoptPending`). From y 110 on, 250 and 150 tie at every point, and a move gives the tie to the first, 250, though
   * 150 was shown. Back at y 90 they are 40 px off, inside gapIn: whenFar shows closest's pick again, 250. Both
   * arrivals settle on value=250, as law 6 asks.
   *
   * Held, the drag settled on value=150: the one shown held the tie, and `pick` read `winners`, which `evalClosest`
   * commits on every match, under whenFar's far as well, so 150 held through the tour.
   */
  it.effect(
    "with 250 and 150 drawn alike at 150, a tour past gapOut and back settles on the first listed, 250, renders landing as asked or held till the stop",
    () =>
      Effect.gen(function*() {
        const drawnAt150 = { guess: 250, drawn: 150 }
        expect([yield* settledOn(false, drawnAt150, 80), yield* settledOn(true, drawnAt150, 80)]).toEqual([
          "value=250",
          "value=250"
        ])
      })
  )

  /**
   * The same two stops drawn at 150, and a tour of 30 px, never past gapOut: the stops are 30 px off at its end, and the
   * start 104.40. As asked, 250 and 150 tie from the first sample and the first, 250, is shown, held through the tour
   * and after it.
   *
   * Held, 150 is shown before 250's render lands. Once it lands, 250's target glides from its guess, 100 px off, at the
   * pointer's pace: 10 px a sample of the tour, 60 px in all, so it is at 190 as the pointer comes to rest. At rest it
   * glides by time, 64 × 16 / 120 = 8.53 px a 16 ms sample, and reaches 150 on the fifth: 250 and 150 tie only at
   * rest, where the match holds whatever lands (law 2), so the drag settles on 150. Two states the pointer cannot tell
   * apart, at one gap and of one size, have no boundary between them for a hold to keep, and a tie goes to the first:
   * the pointer's next move, 3 px on, past the 2 px of tremor, shows 250, as the arrival as asked does (law 6).
   *
   * The one shown held the tie (match.ts `pick`): value=150 after the move too.
   */
  it.effect("two stops drawn at one point are the first listed's from the pointer's next move, however their renders land, with no tour past gapOut", () =>
    Effect.gen(function*() {
      const drawnAt150 = { guess: 250, drawn: 150 }
      expect({
        asAsked: yield* settledThenMoved(false, drawnAt150, 30),
        held: yield* settledThenMoved(true, drawnAt150, 30)
      }).toEqual({ asAsked: ["value=250", "value=250"], held: ["value=150", "value=250"] })
    }))

  /**
   * 250 guessed 3 px short of 150, at 147, and drawn 3 px past it, at 153: never at 150's place, so whichever of the
   * two is shown holds the other off within the 8 px stickiness.
   *
   * - As asked, both renders land by the first sample. At 100 the stops are 50 and 53 px off, past gapOut, and whenFar
   *   shows the start; at 110 they are 40 and 43, inside gapIn, and the nearer, 150, is shown, then held to 150.
   * - Held, 250 is at its guess on the way. At 100 it is 47 px off, inside gapOut, and the start, 3 px farther, holds;
   *   at 110 it is 37, 23 px nearer than the start, and is shown, then held to 150 (3 px off, where 150 is 0), where
   *   its render lands 3 px off as well.
   *
   * The tour goes 80 px down. At y 100 the stops are 50 and 50.09 px off, past gapOut: whenFar shows the start. Back at
   * y 90 they are 40 and 40.11, inside gapIn. closest holds the one shown, and while far that is the start, 107.70 px
   * off at y 90: it picks afresh, the nearer, 150, in both arrivals, as law 6 asks.
   *
   * Held, the drag settled on 250: `pick` read `winners`, which `evalClosest` committed under whenFar's far as well,
   * where the start was shown and closest's pick was not, so 250 held through the tour. Now the side whenFar does not
   * show lets go of its picks (match.ts `letGo`).
   */
  it.effect("a tour past gapOut, where whenFar shows the start, ends closest's hold: both arrivals settle on the nearer stop", () =>
    Effect.gen(function*() {
      const besideIt = { guess: 147, drawn: 153 }
      expect([yield* settledOn(false, besideIt, 80), yield* settledOn(true, besideIt, 80)]).toEqual([
        "value=150",
        "value=150"
      ])
    }))
})

describe("COALESCED: a 60 Hz move matches at each point coalesced into it, then at its own, as at 120 Hz", () => {
  /**
   * The slider between stops at 100 and 113, each guessed where its knob is drawn, pressed on the knob at 100, and a
   * path out and back at 120 Hz: 103, 106, 111, 108, 105, 102. The start holds 103 and 106 (100 is nearer); at 111, 113
   * is 9 px nearer than 100, past the 8 px stickiness, and takes it; 108 and 105 hold it (100 is 3 px nearer at most);
   * at 102, 100 is 9 px nearer and takes it back: "", value=113, "". Law 12 sends the same path at 60 Hz, every other
   * point coalesced into the next sample (103 into 106, 111 into 108, 105 into 102), and asks for the same deduplicated
   * matches. The engine matched a move at its `at` alone (engine.ts now runs `step` on
   * each), the coalesced points feeding the velocity only, so 111 was never matched and the start held
   * at 106, 108 and 102: "". Now it matches each coalesced point in turn, then the move's own: the 120 Hz matches, and
   * the docs body's `rateInvariance` holds. A drag matching a move at its `at` alone gives "" at 60 Hz again.
   */
  it.effect(
    "a path out and back, sent at 60 Hz with every other point coalesced, matches the stop it crossed at a coalesced point, as at 120 Hz",
    () =>
      Effect.gen(function*() {
        const path = [103, 106, 111, 108, 105, 102]
        const target = slider({ spec: () => stops([100, 113]) })
        const own = (target: Drag.Target<Slider>, options: Drag.StartOptions<Slider>) => Drag.start(target, options)
        const matches = (start: typeof own) =>
          Effect.scoped(Effect.gen(function*() {
            const fast = yield* start(target, pressAt(100))
            const at120 = [(yield* fast.latest).matchId]
            for (const [i, x] of path.entries()) at120.push((yield* moveTo(fast, x, 50, i + 1)).matchId)
            const slow = yield* start(target, pressAt(100))
            const at60 = [(yield* slow.latest).matchId]
            for (let i = 1; i < path.length; i += 2) {
              const merged = path[i - 1] ?? 0
              const x = path[i] ?? 0
              const seq = i + 1
              const coalesced = [{ at: { x: merged, y: 50 }, t: 16 * i }]
              yield* slow.move({ ...Drag.sample({ x, y: 50 }, seq, 16 * seq), coalesced })
              yield* Stream.runHead(Stream.filter(slow.previews, (p) => p.pointerSeq >= seq))
              yield* slow.awaitSettled
              at60.push((yield* slow.latest).matchId)
            }
            return { at120: Array.dedupeAdjacent(at120), at60: Array.dedupeAdjacent(at60) }
          }))
        expect(yield* matches(own)).toEqual({ at120: ["", "value=113", ""], at60: ["", "value=113", ""] })
        const atItsOwn: typeof own = (target, options) =>
          Effect.map(own(target, options), (s) => ({
            ...s,
            move: (sample) => s.move({ ...sample, coalesced: undefined })
          }))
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
