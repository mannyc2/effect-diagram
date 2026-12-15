/**
 * Bugs behind the built-in types' and the hand's `it.fails` (`../laws/drag-feel.test.ts`, `../DragClock.test.ts`), and
 * one behind Parcel's box's (`examples/parcel/test/feel-laws.ts`), each found there and cut down to the slider
 * (`slider.ts`): the smallest drag that shows it, its answer worked by hand from the law it breaks. Each is `it.fails`
 * till its fix lands; then it passes here, and the `KNOWN` entries that name it go.
 *
 * - CHATTER (law 3, `small`; spec 04 §4.1): `whenFar` over a `closest` that holds the start, as the catalog builds a
 *   type's drag (`whenFar(closest([stay, ...]), stay, { gapIn: 40, gapOut: 48 })`). Fixed: a match does not change
 *   back within the stickiness past where it changed, whichever combinator changed it.
 * - REBASED_BLEND (law 14, `rebase`): a `between` whose members have no `guess`, as a character's hand is. Fixed: the
 *   kept scene stays till every member is placed and the blend stands for them.
 * - TEXT_SNAPS (law 2, `still`): a label whose words change between two states, as a card's meta does on a Kanban
 *   whose cards are keyed by place. Fixed in morph: `Morph.between` crossfades the two in the box they mix to.
 * - SNAP_TIMING (law 6, `order`): `whenFar` over a `closest` whose two stops are drawn at one point, the renders
 *   landing as asked or held till the stop, as a flowchart's re-layout draws a line's end for two nodes. Fixed: two
 *   states drawn at one place are the first listed's from the pointer's next move, whatever was shown; and the side of
 *   a `whenFar` it does not show lets go of its picks, so a tour past gapOut picks afresh.
 * - PAINT_SNAPS (law 2, `still`): a fill or a stroke one state draws and the other lacks, as Gantt's bars take a
 *   stroke, GitGraph's dots drop a fill and Pie's swatches a stroke, blended by a landing's fade. Fixed in morph: a
 *   paint one state lacks mixes with clear by the weights. `still` failed on the three still, at the fade's first
 *   frame, which draws the stroke at 0.069 where the frame before draws none: the law read a paint one drawing lacks as
 *   a whole change at any alpha (`FAINT_WHOLE`), the measure's. Fixed by m2-drag: both measures read a paint that
 *   draws nothing (none named, or `none`) as clear (`./seen.test.ts`).
 * - INK_SNAPS (law 2, `still`): a text's or an icon's fill one state names and the other lacks, which PAINT_SNAPS's
 *   fix left to the heavier side's turn. Fixed in morph: such a fill mixes by the weights with the ink the mark draws
 *   where it names none (its palette's `text`, an icon's `text2`, black where the palette lacks it), and a fill of
 *   `none` with clear. Both measures read it so (m2-drag, `./seen.test.ts`): a text's or an icon's fill it names none
 *   of as its ink there, not clear, and a fill of `none` as clear.
 * - ALPHA_ROUNDS (law 2, `still`): a blend's alpha written to three places, so a whole fade's frames at 120 Hz step
 *   0.070 and 0.069 by turns for 1/14.4: with PAINT_SNAPS fixed, Mindmap's nodes/X takes its stroke so, 95.83 px in a
 *   frame for 95.80 allowed. The scene's Color writer (`written`), which morph's mixes write through. Fixed: a blend's
 *   alpha is written to four places.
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
 * - EDGE_STUCK (law 4, `follow`; Parcel's BOX_FOLLOW): a vary whose guess holds its numbers within its constraints, as
 *   Parcel's holds each in the kit's range (`Posing.ts` `varied`), solved to their edge. The solvers read each
 *   number's slope a step on from the numbers (services.ts `jacobian`, COBYLA's simplex), past the edge, where the
 *   guess draws the part as at the edge: no slope, and the solve stayed there when the pointer came back. Parcel's
 *   box squashed to its 1.3 stayed so, its front 16.19 px from the pointer where 1.16 draws it 0.84 px off; drawn
 *   under the pointer, before PAST_REACH, the front hid it. Fixed by m2-drag: a slope is read a step back where the
 *   step on leaves the constraints (services.ts `inward`).
 * - LANE_ZONE (no law sees it): a drop zone over a part drawn as a label on a body, as a Kanban column's heading on
 *   its lane. The zone is read off the part's main mark, the heading, so a card let go over the lane below it misses
 *   it, and a part drawn with no main mark (a Cynefin domain, by its region and words) has no zone at all. Found
 *   making the catalog's `into` a drop zone (`../catalog/zones.test.ts`). Fixed: a zone is the box round every mark
 *   that draws its part or shows it (`./zones.test.ts` holds a Cynefin domain's).
 * - NESTED_HOLDS (no law sees it): two drop zones, one inside the other, as a sequence's block inside a block. Inside
 *   both, each zone's gap is 0, so the one shown keeps winning within the stickiness, and the outer, shown first on the
 *   way in, keeps the pointer from the inner. Found as LANE_ZONE was. Fixed: of two zones that hold the pointer, the
 *   smaller takes it; a zone shown holds the pointer over its box, but not over a smaller zone inside it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { levenbergMarquardt } from "../../../drag/src/internal/drag/services.ts"
import { boxOf, continuous, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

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

describe("TEXT_SNAPS: a landing's fade mixes a label whose words change", () => {
  const font = { family: "sans-serif", size: 12 }
  /** The slider with a caption at (20, 80), its words at 150 only: 120 px of them, none at 50. */
  const captioned = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const lines = value === 150 ? ["the far right stop"] : [""]
    const caption: Scene.Mark = {
      _tag: "Text",
      id: "caption",
      role: "label",
      x: 20,
      y: 80,
      lines,
      widths: [value === 150 ? 120 : 0],
      font,
      anchor: "start"
    }
    return { ...scene, marks: [...scene.marks, caption] }
  }
  /**
   * Pressed at 50 and moved onto the stop at 150, whose render is held back till the pointer rests there; then it lands
   * and fades in over `admitMs` (120 ms), 2/15 a 16 ms sample (`fade.test.ts`). Law 2 lets a mark move, at rest, the
   * scene's diagonal per `admitMs`: sqrt(300² + 100²) = 316.23 px, so 316.23 × 16 / 120 + 0.5 = 42.66 px a sample. The
   * caption's right edge goes from 20 to 140: mixed with the fade it moves 16 px a sample (120 × 2/15), well within.
   * The fade mixes the two scenes by `Morph.between` (view.ts `framedOf`), which draws both captions in the box the
   * two mix to (morph text.ts), their opacities crossing. It took the words, widths, font and anchor whole from the
   * heavier side, so the caption stayed empty till the fade passed 0.5, then was 120 px at once.
   */
  it.effect(
    "a landing's fade crossfades a caption whose words change in the box its two mix to: its right edge moves 16 px a sample at rest, within still's 42.66, and ends at 140",
    () =>
      Effect.gen(function*() {
        const gate = yield* Deferred.make<void>()
        const target = slider({
          spec: () =>
            Drag.closest(Array.map([50, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
          render: (state) => Effect.as(state.value === 150 ? Deferred.await(gate) : Effect.void, captioned(state.value))
        })
        const s = yield* Drag.start(target, { ...pressAt(50), scene: captioned(50) })
        yield* s.move(Drag.sample({ x: 150, y: 50 }, 1, 16))
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        const right = (p: Drag.Preview<Slider>) => {
          const b = boxOf(p, "caption")
          return b === undefined ? NaN : b.x + b.width
        }
        const edges = [right(yield* s.latest)]
        for (let seq = 2; seq <= 9; seq++) edges.push(right(yield* moveTo(s, 150, 50, seq)))
        const steps = Array.map(Array.zip(edges, Array.drop(edges, 1)), ([a, b]) => Math.abs(b - a))
        expect(edges[edges.length - 1]).toBe(140)
        // No step past the bound: none of 120 px at once.
        expect(Array.filter(steps, (step) => step > 42.66)).toEqual([])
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

describe("PAINT_SNAPS: a fill or a stroke one state lacks fades in and out by weight", () => {
  /** The slider at `value`, its knob stroked with `stroke` where given, none where not; a palette with one token. */
  const stroked = (value: number, stroke: string | undefined): Scene.Scene => {
    const scene = sceneAt(value)
    return {
      ...scene,
      palette: { accentLine: { light: "#2255cc", dark: "#88aaff" } },
      marks: Array.map(scene.marks, (m) => (stroke === undefined ? m : { ...m, paint: { stroke } }))
    }
  }
  /** The alpha of the knob's stroke blended at `t`, light and dark, to a hundredth; none where it draws none. */
  const alphasAt = (from: Scene.Scene, to: Scene.Scene, t: number) => {
    const blended = Morph.between(from, to, t)
    const stroke = Array.findFirst(blended.marks, (m) => m.id === KNOB).pipe(
      Option.flatMap((m) => Option.fromUndefinedOr(m.paint?.stroke))
    )
    const alpha = (colour: string) =>
      Option.getOrUndefined(Option.map(Color.toOklab(colour), (c) => Number.round(c[3], 2)))
    return Option.getOrUndefined(Option.map(stroke, (v) => {
      const swatch = blended.palette[v]
      return swatch === undefined ? [alpha(v)] : [alpha(swatch.light), alpha(swatch.dark ?? swatch.light)]
    }))
  }
  /**
   * The knob stroked at 50 and not at 150, blended at 0.25, 0.49, 0.51 and 0.75, as a landing's fade mixes the scene on
   * screen with the render landed (`Morph.between`, view.ts). A stroke one state lacks is clear there (the SVG writer
   * draws none), so premultiplied OKLab mixes the stroke with clear: at 1 - t of its alpha, 0.75, 0.51, 0.49 and 0.25,
   * a written colour's and a palette token's alike, light and dark (spec 02 §3.3: no dark fringe mixing with
   * `transparent`). Law 2 counts a whole change of a stroke, opaque to clear, as the scene's diagonal (spec 04 §4.1): a
   * fade of 2/15 a sample moves it 2/15 of that, as it moves the knob's box. The blend took the heavier side's stroke
   * (morph blend.ts paintOf's `colour`: `tokenMix` answers none where a value is absent, and the heavier side's
   * stands): opaque till 0.5, then none, a whole change in one frame, as Gantt, GitGraph and Pie show at rest.
   */
  it.effect(
    "a stroke one state lacks fades with the weights, a written colour's and a token's, light and dark: at 0.25, 0.49, 0.51 and 0.75 its alpha is 0.75, 0.51, 0.49 and 0.25 (morph blend.ts paintOf; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const ts = [0.25, 0.49, 0.51, 0.75]
        const written = Array.map(ts, (t) => alphasAt(stroked(50, "#d03030"), stroked(150, undefined), t))
        const token = Array.map(ts, (t) => alphasAt(stroked(50, "accentLine"), stroked(150, undefined), t))
        expect({ written, token }).toEqual({
          written: [[0.75], [0.51], [0.49], [0.25]],
          token: [[0.75, 0.75], [0.51, 0.51], [0.49, 0.49], [0.25, 0.25]]
        })
      })
  )
})

describe("INK_SNAPS: a text's or an icon's fill one state lacks mixes by weight with the ink it draws there", () => {
  /**
   * A label, an icon and a note on a 200 × 100 board under `palette`, each filled white (`filled`), or else the label
   * and the icon naming no fill and the note `none`.
   */
  const board = (filled: boolean, palette: Scene.Scene["palette"]): Scene.Scene => {
    const fill = filled ? { paint: { fill: "#ffffff" } } : {}
    const font = { family: "Geist", size: 14 }
    return {
      ...Scene.empty(200, 100),
      palette,
      marks: [
        {
          _tag: "Text",
          id: "label",
          role: "label",
          x: 20,
          y: 30,
          lines: ["a"],
          widths: [8],
          font,
          anchor: "start",
          ...fill
        },
        { _tag: "Icon", id: "icon", role: "label", x: 100, y: 20, size: 16, name: "check", ...fill },
        {
          _tag: "Text",
          id: "note",
          role: "label",
          x: 20,
          y: 70,
          lines: ["b"],
          widths: [8],
          font,
          anchor: "start",
          paint: { fill: filled ? "#ffffff" : "none" }
        }
      ]
    }
  }
  /** Each mark's fill blended at `t`: a token's light and dark colours, a written colour itself; the note's alpha. */
  const fillsAt = (palette: Scene.Scene["palette"], t: number) => {
    const blended = Morph.between(board(true, palette), board(false, palette), t)
    const fillOf = (id: string) =>
      Option.getOrUndefined(
        Option.flatMap(Array.findFirst(blended.marks, (m) => m.id === id), (m) => Option.fromUndefinedOr(m.paint?.fill))
      )
    const colours = (v: string | undefined) => {
      const swatch = v === undefined ? undefined : blended.palette[v]
      return swatch === undefined ? [v] : [swatch.light, swatch.dark ?? swatch.light]
    }
    const note = fillOf("note")
    const alpha = note === undefined
      ? undefined
      : Option.getOrUndefined(Option.map(Color.toOklab(note), (c) => Number.round(c[3], 2)))
    return { label: colours(fillOf("label")), icon: colours(fillOf("icon")), alpha }
  }
  /**
   * The three blended from white at 0.25, 0.49, 0.51 and 0.75, as a landing's fade mixes the scene on screen with the
   * render landed (`Morph.between`). A text that names no fill is drawn in its palette's `text`, an icon in its
   * `text2`, and either in black where the palette has no such token (the SVG writer's `attrs`, `describeMark`): so
   * the fill mixes white with that ink by the weights, in OKLab (spec 02 §3.3). Here `text` is black, white in the
   * dark, and `text2` black in both: white at 1 - t and black at t give the lightness 1 - t, which sRGB writes as
   * #aeaeae, #666666, #606060 and #222222 (173.74, 101.92, 96.27 and 33.53 of 255), the label's dark white throughout
   * and the icon's dark as its light. A note that names `none` draws nothing, so it fades with clear, as a stroke one
   * state lacks does (PAINT_SNAPS): at 1 - t of its alpha, 0.75, 0.51, 0.49 and 0.25. With no palette, the label's ink
   * is black written out. The blend took the heavier side's fill (morph blend.ts paintOf's `colour`: `tokenMix`
   * answers none where a value is absent or is `none`, and the heavier side's stands): white till 0.5, then none named
   * or `none`, the ink or nothing in one frame.
   */
  it.effect(
    "a text's fill one state lacks mixes with its palette's text by the weights, an icon's with text2, black where the palette has neither, and a fill of none with clear: at 0.25, 0.49, 0.51 and 0.75 (morph blend.ts paintOf; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const ts = [0.25, 0.49, 0.51, 0.75]
        const palette = { text: { light: "#000000", dark: "#ffffff" }, text2: { light: "#000000", dark: "#000000" } }
        const toned = Array.map(ts, (t) => fillsAt(palette, t))
        const bare = Array.map(ts, (t) => fillsAt({}, t).label)
        expect({
          label: Array.map(toned, (f) => f.label),
          icon: Array.map(toned, (f) => f.icon),
          note: Array.map(toned, (f) => f.alpha),
          bare
        }).toEqual({
          label: [["#aeaeae", "#ffffff"], ["#666666", "#ffffff"], ["#606060", "#ffffff"], ["#222222", "#ffffff"]],
          icon: [["#aeaeae", "#aeaeae"], ["#666666", "#666666"], ["#606060", "#606060"], ["#222222", "#222222"]],
          note: [0.75, 0.51, 0.49, 0.25],
          bare: [["#aeaeae"], ["#666666"], ["#606060"], ["#222222"]]
        })
      })
  )
})

describe("ALPHA_ROUNDS: a fade's alpha is written as finely as its frames step", () => {
  /**
   * A stroke faded in from clear over a whole fade at 120 Hz, as a landing's frames weigh it: 1/14.4 more a frame,
   * 8.33 ms of `admitMs`' 120, mixed with `transparent` as morph mixes a paint one state lacks (`Color.mixMany`). Law 2
   * allows a frame 1/14.4 of the scene's diagonal and half a px; on Mindmap's 1369.03 px diagonal, an alpha step 0.001
   * over is 1.37 px. Written to three places (the scene's Color.ts `written`), the alphas run 0.069, 0.139, 0.208,
   * 0.278, ..., 0.972, stepping 0.070 and 0.069 by turns, 0.00056 off 1/14.4: Mindmap's nodes/X takes its stroke so
   * once PAINT_SNAPS is fixed, 0.070 of 1369.03 px, 95.83 px in a frame for the 95.80 allowed (95.07, half a px and
   * the pointer's 0.23; `still`, case 5). Written to four, they step 0.0695 and 0.0694, 0.000056 off.
   */
  it.effect(
    "a stroke faded in from clear at 120 Hz over admitMs steps its written alpha by 1/14.4 a frame to within 0.0001 (the scene's Color.ts written; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const alphas = Array.makeBy(14, (k) => {
          const w = (k + 1) / 14.4
          const mixed = Color.mixMany(["transparent", "#808790"], [1 - w, w])
          return Option.getOrElse(Option.flatMap(mixed, (c) => Option.map(Color.toOklab(c), (lab) => lab[3])), () => 0)
        })
        const off = Array.makeBy(13, (k) => Math.abs((alphas[k + 1] ?? 0) - (alphas[k] ?? 0) - 1 / 14.4))
        expect(Array.reduce(off, 0, (most, d) => Math.max(most, d))).toBeLessThanOrEqual(0.0001)
      })
  )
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
  const copied = Layer.succeed(
    Drag.VarySolver,
    Drag.VarySolver.of({ solve: (problem) => [...levenbergMarquardt.solve(problem)] })
  )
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

/** What a drag along `path` of `part` shows at each point, each landed, and what a drop at its end lands on. */
const shownAlong = <M>(
  target: Diagram.DragTarget<M>,
  state: M,
  scene: Scene.Scene,
  part: string,
  spec: Drag.Spec<M, Diagram.Choice>,
  path: ReadonlyArray<Scene.Point>
) =>
  Effect.scoped(Effect.gen(function*() {
    const [from, ...rest] = path
    const pointer = Drag.sample(from ?? { x: 0, y: 0 }, 0, 0)
    const s = yield* Drag.start(target, { state, scene, part, pointer, spec })
    const shown: Array<string> = []
    for (const [k, at] of rest.entries()) {
      yield* s.move(Drag.sample(at, k + 1, 16 * (k + 1)))
      yield* s.awaitSettled
      shown.push((yield* s.latest).matchId)
    }
    return [shown, Option.getOrElse(Option.map(yield* s.drop, (c) => c.key), () => "none")]
  }))

/** The `n + 1` points of `n` even steps from `from` to `to`. */
const stepsTo = (from: Scene.Point, to: Scene.Point, n: number): ReadonlyArray<Scene.Point> =>
  Array.makeBy(n + 1, (k) => ({ x: from.x + ((to.x - from.x) * k) / n, y: from.y + ((to.y - from.y) * k) / n }))

/** A choice `Diagram.moves` offers the part `id` of `collection`, by its key. */
const moveOf = <M>(
  type: Diagram.Diagram<M, unknown>,
  state: M,
  scene: Scene.Scene,
  [collection, id]: readonly [string, string],
  key: string
) => Option.getOrThrow(Array.findFirst(Diagram.moves(type, state, scene, { collection, id }), (c) => c.key === key))

const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

describe("LANE_ZONE: a drop zone over a part is where the part is drawn, its body too", () => {
  /** The page's Kanban, as `../catalog/zones.test.ts` drags it. */
  const release = {
    columns: [{ id: "todo", name: "Backlog" }, { id: "doing", name: "In progress" }, { id: "done", name: "Done" }],
    cards: [
      { id: "share", name: "Share link", column: "todo" },
      { id: "export", name: "Export PNG", column: "todo" },
      { id: "dark", name: "Dark mode", column: "doing" },
      { id: "keys", name: "Keyboard drag", column: "doing" },
      { id: "import", name: "Mermaid import", column: "done" }
    ]
  } as KanbanModel
  /**
   * Drawn at width 640, Done's lane runs from (436, 28) to (636, 160), its heading from (452, 39.3) to (480, 56.1).
   * Share link is pressed at (77, 94), inside its words (its main mark), so the pointer is the held point. Its drag, as
   * the catalog builds one: the start, guessed there, and a zone over Done, in the start's drawing, that moves the card
   * into Done, the nearer winning; and the start again past 48 px of both (`whenFar`, back inside 40). The move draws
   * the card at (485, 94), and a zone takes the pointer there too, by its distance. Carried to (536, 94) in six steps of
   * 76.5 px: 153.5, 230, 306.5 and 383 are outside Done's lane, the nearer state 76.5, 153, 178.5 and 102 px off, so
   * the start shows; 459.5 and 536 are inside it, under the heading, so the move into Done shows, and a drop there
   * lands it. The zone is every mark the column draws, its lane (`columns/done/lane`) with its heading, the mark named
   * as the part and so its main mark. Read off the main mark alone, it held the pointer over "Done" alone: at 536 the
   * move is 51 px off, past 48, and the card was put back. Naming the lane as the column instead would move each column
   * ahead of every card in the keys' walk, which reads the parts in the order their main marks are drawn, lanes first.
   */
  it.effect(
    "a zone over Done takes the card let go anywhere over Done's lane, not over its heading alone (press.ts, land.ts; m2-diagnose, M2)",
    () =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.drawTotal(Kanban, release, { width: 640 })
        const into = moveOf(Kanban, release, scene, ["cards", "share"], "into:column:columns/done")
        const stay = Drag.fixed<KanbanModel, Diagram.Choice>(STAY, { guess: { x: 77, y: 94 } })
        const zone = Drag.dropTarget<KanbanModel, Diagram.Choice>("columns/done", into, { in: "start" })
        const spec = Drag.whenFar(Drag.closest([stay, zone]), stay, { gapIn: 40, gapOut: 48 })
        const path = stepsTo({ x: 77, y: 94 }, { x: 536, y: 94 }, 6)
        expect(yield* shownAlong(Diagram.dragTarget(Kanban), release, scene, "cards/share", spec, path)).toEqual([
          ["", "", "", "", into.key, into.key],
          into.key
        ])
      }).pipe(Effect.provide(Testing.fixedText()))
  )
})

describe("NESTED_HOLDS: of two drop zones that hold the pointer, one inside the other, the smaller takes it", () => {
  /** Hello in no block, then outer holding Pay, inner (holding Check), the else and Done. */
  const nested: SequenceModel = {
    participants: [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, { id: "bank", label: "Bank" }],
    steps: [
      { type: "message", id: "hello", from: "web", to: "api", text: "Hello" },
      { type: "alt", id: "outer", label: "card" },
      { type: "message", from: "web", to: "api", text: "Pay", in: "outer" },
      { type: "alt", id: "inner", label: "3ds", in: "outer" },
      { type: "message", from: "api", to: "bank", text: "Check", in: "inner" },
      { type: "else", id: "otherwise", label: "invoice", in: "outer" },
      { type: "message", from: "api", to: "web", text: "Done", in: "outer" }
    ]
  }
  /**
   * outer's frame runs from (38.5, 135) to (278, 404), inner's from (139.5, 220) to (268, 305). Hello is pressed at its
   * arrow's middle, (113.95, 121), above both. Its drag: the start, guessed there, and a zone over each frame, in the
   * start's drawing, that moves it into that block. Carried to (200, 300) in six steps of (14.34, 29.83): the first
   * three are inside outer's frame alone (y under 220), so outer's zone shows; the last three are inside inner's too,
   * the smaller, which takes the pointer from outer, shown, and a drop there lands Hello in inner. Each zone is its
   * frame with its words. A zone's gap is 0 anywhere inside it, so outer's, shown, was within the stickiness of inner's
   * (0 of 8 px), and `pick` kept it (match.ts: `w.gap - gap < stickiness`): the drag showed outer to the end and the
   * drop landed Hello in outer.
   */
  it.effect(
    "carried through outer's frame into inner's, the drag shows inner and lands there (match.ts pick; m2-diagnose, M2)",
    () =>
      Effect.gen(function*() {
        const target = Diagram.dragTarget(Sequence)
        const { scene } = yield* Diagram.drawTotal(Sequence, nested)
        const outer = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/outer")
        const inner = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/inner")
        const spec = Drag.closest([
          Drag.fixed<SequenceModel, Diagram.Choice>(STAY, { guess: { x: 113.95, y: 121 } }),
          Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/outer", outer, { in: "start" }),
          Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/inner", inner, { in: "start" })
        ])
        const path = stepsTo({ x: 113.95, y: 121 }, { x: 200, y: 300 }, 6)
        expect(yield* shownAlong(target, nested, scene, "steps/hello", spec, path)).toEqual([
          [outer.key, outer.key, outer.key, inner.key, inner.key, inner.key],
          inner.key
        ])
      }).pipe(Effect.provide(Testing.fixedText()))
  )
})
