/**
 * Engine bugs behind the built-in types' and the hand's `it.fails` (`../laws/drag-feel.test.ts`,
 * `../DragClock.test.ts`), each found on the type and cut down to the slider (`slider.ts`): the smallest drag that
 * shows it, its answer worked by hand from the law it breaks. Each is `it.fails` till m2-drag's fix; when it lands,
 * the test states the behaviour, and the `KNOWN` entry it names goes.
 *
 * - CHATTER (law 3, `small`; spec 04 §4.1): `whenFar` over a `closest` that holds the start, as the catalog builds a
 *   type's drag (`whenFar(closest([stay, ...]), stay, { gapIn: 40, gapOut: 48 })`). Fixed: a match does not change
 *   back within the stickiness past where it changed, whichever combinator changed it.
 * - REBASED_BLEND (law 14, `rebase`): a `between` whose members have no `guess`, as a character's hand is. Fixed: the
 *   kept scene stays till every member is placed and the blend stands for them.
 * - TEXT_SNAPS (law 2, `still`): a label whose words change between two states, as a card's meta does on a Kanban
 *   whose cards are keyed by place.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { KNOB, knobAt, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

/** The preview answering the `seq`-th sample, at (x, y) screen px, 16 ms a sample. */
const moveTo = (s: Drag.Session<Slider, Slider>, x: number, y: number, seq: number) =>
  Effect.gen(function*() {
    yield* s.move(Drag.sample({ x, y }, seq, 16 * seq))
    yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
    yield* s.awaitSettled
    return yield* s.latest
  })

/** A mark's box on a preview, by id. */
const boxOf = (p: Drag.Preview<Slider>, id: string): Scene.Box | undefined =>
  Option.getOrUndefined(Option.map(Array.findFirst(p.scene.marks, (m) => m.id === id), (m) => Scene.bounds([m])))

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

describe("TEXT_SNAPS: a landing's fade mixes a label's words whole at its middle", () => {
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
   * The fade mixes the two scenes by `Morph.between` (view.ts `framedOf`), whose Text mix (morph marks.ts `mixMarks`)
   * averages x and y only and takes the lines, widths, font and anchor whole from the heavier side: the caption stays
   * empty till the fade passes 0.5, then is 120 px at once.
   */
  it.effect.fails(
    "a landing's fade mixes a label by Morph, which takes its words, widths, font and anchor whole from the heavier side: a caption whose words change widens 120 px in one sample at rest, past still's 42.66 (view.ts framedOf, morph marks.ts mixMarks; m2-drag, M2)",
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
