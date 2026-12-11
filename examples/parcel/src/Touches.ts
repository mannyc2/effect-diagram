/**
 * Parcel's touches of a part beside it (DESIGN-3 §8): leant out over it, the hover, then a mitten's poke while the
 * mittens are worn, or, with none on, a nudge: the box tipped over the edge of its foot until a top corner is on the
 * part, as the reference's boxes press things. The reach is solved, not written (`Reach`). Each holds after its
 * contact, and one that strikes with force freezes on its frame, the speed worked out from the strike itself. Every
 * number is `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import * as Motion from "effect-diagram/Motion"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import { PARCEL } from "./Constants.ts"
import { at, eased, freezeAt, give, IN, mixer, OUT, settle, through, wearing } from "./Keys.ts"
import * as Poses from "./Poses.ts"
import * as Reach from "./Reach.ts"
import type { State } from "./State.ts"

/** Where a part is on the stage: its box, its middle, and how far from the middle a touch is still on the part. */
const partOf = (part: string) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const { box } = yield* Effect.fromOption(HashMap.get(snapshot.parts, part)).pipe(
      Effect.mapError(() => new Script.UnknownPart({ part }))
    )
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    return { box, at: middle, within: Math.min(box.width, box.height) / 2 }
  })

/**
 * How fast the named point strikes at the end of a join from `before` to `struck` eased in over `length` ms, px/s:
 * the drawing's point a hair before the end, the way per share, times the ease's slope there (t²'s, 2).
 */
const strike = (before: State, struck: State, length: number, point: string): number => {
  const hair = 1e-4
  const way = Option.zipWith(
    Reach.pointOf(struck, point),
    Reach.pointOf(mixer.mix(before, struck, 1 - hair), point),
    (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / hair
  )
  return (2 * Option.getOrElse(way, () => 0)) / (length / 1000)
}

/**
 * Leant out over a part, its mitten or a corner over it: the hover. It turns to the part first; the mitten, or with
 * none on the tip over its edge, goes with the lean.
 */
export const lean = (from: State, to: State) =>
  through(from, [
    {
      name: "aimed",
      state: wearing(to, {
        ...to.numbers,
        hands: from.numbers.hands,
        body: to.touch.by === "corner" ? { ...to.numbers.body, tip: from.numbers.body.tip } : to.numbers.body
      }),
      length: PARCEL.poke.aim,
      only: "pose"
    },
    { name: "over", state: to, length: give(PARCEL.poke.lean.natural, PARCEL.poke.lean.min), only: "body" },
    // Named like the body's, so the pose lands with it: the turn leads the lean by its own length.
    { name: "over", state: to, length: PARCEL.poke.lean.natural - PARCEL.poke.aim, only: "pose" }
  ])

/**
 * A mitten's poke from leaning over the part: pulled back, then jabbed in so its tip lands on the part's middle (the
 * reach solved, as a drag's is), eyes shut and grinning on the hit, held, and upright again as the mitten comes home.
 */
export const poke = (from: State, to: State) =>
  Effect.gen(function*() {
    const part = yield* partOf(to.touch.part)
    const side = Reach.sideOf(from, part.at)
    const way = side === "right" ? 1 : -1
    const hit = yield* Reach.leaning(from, part.at, PARCEL.poke.jab.tip, 1, part.within)
    const home = to.numbers.hands[side]
    const reached = hit.numbers.hands[side]
    const pulled = wearing(hit, {
      ...hit.numbers,
      hands: {
        ...hit.numbers.hands,
        [side]: { ...reached, x: Motion.lerp(home.x, reached.x, 0.62), y: Motion.lerp(home.y, reached.y, 0.62) }
      }
    })
    const struck = wearing(hit, Poses.wearing(hit.numbers, { eyes: "eyes-shut", mouth: "grin" }))
    const [back, jab] = [
      at(pulled, { rotate: way * PARCEL.poke.pull.tip }),
      at(hit, { rotate: way * PARCEL.poke.jab.tip })
    ]
    const tip = `hands.${side}/tip`
    return through(from, [
      { name: "pull", state: back, length: give(PARCEL.poke.pull.natural, PARCEL.poke.pull.min) },
      {
        name: "contact",
        state: jab,
        length: give(PARCEL.poke.jab.natural, PARCEL.poke.jab.min),
        join: eased(IN),
        pose: eased(IN),
        point: tip,
        freeze: freezeAt(strike(back, jab, PARCEL.poke.jab.natural, tip), from.place.scale)
      },
      { name: "struck", state: at(struck, { rotate: way * PARCEL.poke.jab.tip }), length: 0 },
      { name: "held", state: at(struck, { rotate: way * PARCEL.poke.jab.tip }), length: PARCEL.poke.hold },
      {
        name: "upright",
        state: to,
        length: give(PARCEL.poke.ring.natural, PARCEL.poke.upright),
        join: settle(PARCEL.poke.ring.frequency, PARCEL.poke.ring.damping)
      }
    ])
  })

/**
 * A nudge, with no mittens on: rocked back off the part (or, tipped over it already, lifted off it), tipped over the
 * edge of its foot until a top corner is over the part, then struck down so the corner is on it (the tip solved on
 * the drawing's corners), eyes shut and grinning on the hit, held, and righted on a spring that rocks it over its far
 * edge and back onto its foot.
 */
export const nudge = (from: State, to: State) =>
  Effect.gen(function*() {
    const part = yield* partOf(to.touch.part)
    const on = yield* Reach.cornerOn(to, part.box)
    const { back, hold, over, strike: jab, upright } = PARCEL.nudge
    const aimed = Reach.intent(to)
    const struck = wearing(to, Poses.wearing(to.numbers, { eyes: "eyes-shut", mouth: "grin" }))
    const short = Math.max(0, on.tip - over.short)
    const [above, onIt] = [Reach.tipped(aimed, on.side, short), Reach.tipped(aimed, on.side, on.tip)]
    const lift = Math.min(Reach.tippedToward(from, on.side), short) - back.tip
    const righting = settle(upright.frequency, upright.damping)
    return through(from, [
      { name: "tip", state: Reach.tipped(aimed, on.side, lift), length: give(back.natural, back.min) },
      { name: "over", state: above, length: give(over.natural, over.min), pose: eased(OUT) },
      {
        name: "contact",
        state: onIt,
        length: give(jab.natural, jab.min),
        join: eased(IN),
        pose: eased(IN),
        point: on.corner,
        freeze: freezeAt(strike(above, onIt, jab.natural, on.corner), from.place.scale)
      },
      { name: "struck", state: Reach.tipped(struck, on.side, on.tip), length: 0 },
      { name: "held", state: Reach.tipped(struck, on.side, on.tip), length: hold },
      { name: "upright", state: to, length: give(upright.natural, upright.min), join: righting, pose: righting }
    ])
  })
