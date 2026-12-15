/**
 * Bugs behind the built-in types' and the hand's `it.fails` (`../laws/drag-feel.test.ts`, `../DragClock.test.ts`),
 * each found on the type and cut down to the slider (`slider.ts`): the smallest drag that shows it, its answer worked
 * by hand from the law it breaks. Each is `it.fails` till its fix lands; then it passes here, and the `KNOWN` entries
 * that name it go.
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
 *   paint one state lacks mixes with clear by the weights. `still` fails on the three still, at the fade's first frame,
 *   which draws the stroke at 0.069 where the frame before draws none: the law reads a paint one drawing lacks as a
 *   whole change at any alpha (`FAINT_WHOLE` in `../laws/drag-feel.test.ts`), the measure's.
 * - ALPHA_ROUNDS (law 2, `still`): a blend's alpha written to three places, so a whole fade's frames at 120 Hz step
 *   0.070 and 0.069 by turns for 1/14.4: with PAINT_SNAPS fixed, Mindmap's nodes/X takes its stroke so, 95.83 px in a
 *   frame for 95.80 allowed. The scene's Color writer (`written`), which morph's mixes write through. Fixed: a blend's
 *   alpha is written to four places.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Drag from "effect-diagram/Drag"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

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
