/**
 * Parcel's jumps (DESIGN-3 §8): a hop or a flip from where it stands to another place, a fall in from over the frame,
 * and a stomp or a ground pound in place. A jump flies under gravity on one parabola (`Mix.arc`), clears what it jumps
 * by the fitted clearance, leaves stretched and lands squashed, rocking back on the fitted spring; a contact it lands
 * holds its face a while, and one that lands with force freezes on its frame, the speed worked out from the jump's
 * own arc. Untaped, its flaps trail it (`Flaps`). Every number is `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import * as Mix from "effect-diagram/Mix"
import * as Motion from "effect-diagram/Motion"
import type * as Move from "effect-diagram/Move"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { PARCEL } from "./Constants.ts"
import { flapping, openFor } from "./Flaps.ts"
import {
  at,
  eased,
  flight,
  freezeAt,
  give,
  IN,
  lidded,
  linear,
  type Moment,
  OUT,
  places,
  ROCK,
  through,
  wearing
} from "./Keys.ts"
import * as Poses from "./Poses.ts"
import type { Place, State } from "./State.ts"

/** The time in the air of a jump from `a` to `b` under `gravity` whose top clears the higher end by `clear`. */
const airtime = (a: Place, b: Place, gravity: number, clear: number): number => {
  const top = Math.min(a.y, b.y) - clear
  return (Math.sqrt(2 * (a.y - top)) + Math.sqrt(2 * (b.y - top))) / Math.sqrt(gravity)
}

/**
 * The arc of a jump from `a` to `b` under `gravity`: the time up to its top, the whole time in the air, where it is
 * when, and how fast it comes down: across and down as it lands, px/s. Its top clears the higher end by the fitted
 * clearance for the distance, or lower, as low as it must to land within `within` seconds when the room is short: a
 * hop that comes too soon flies flatter. None without a gravity.
 */
const arc = (a: Place, b: Place, gravity: number, within: number) => {
  const fitted = PARCEL.clear.base * a.scale + PARCEL.clear.perPx * Math.hypot(b.x - a.x, b.y - a.y)
  const fits = (clear: number) => airtime(a, b, gravity, clear) <= within
  // The time in the air grows with the clearance, so halving finds the highest that fits.
  const clear = fits(fitted)
    ? fitted
    : !fits(0)
    ? 0
    : Array.reduce(Array.range(1, 40), { lo: 0, hi: fitted }, ({ hi, lo }) => {
      const mid = (lo + hi) / 2
      return fits(mid) ? { lo: mid, hi } : { lo, hi: mid }
    }).lo
  const top = Math.min(a.y, b.y) - clear
  const up = Math.sqrt((2 * (a.y - top)) / gravity)
  const air = airtime(a, b, gravity, clear)
  return Number.isFinite(air) && air > 0
    ? Effect.succeed({
      up,
      air,
      at: (t: number) => ({ x: Motion.lerp(a.x, b.x, t / air), y: top + (gravity / 2) * (t - up) ** 2 }),
      lands: { across: (b.x - a.x) / air, down: gravity * (air - up) }
    })
    : Effect.fail(new Script.InvalidState({ reason: `no flight at scale ${a.scale}` }))
}

/**
 * Landing at `to`: the instant the feet touch, squashed and sheared the way it came (and, from a fall, the lids
 * squeezed shut); then rocking back to rest on the fitted spring as the lids open. Named `land`, or `contact` when
 * it presses what it lands on, its feet the point that touches; a contact holds its landed face through the first
 * part of the rock, and freezes `freeze` frames.
 */
const landing = (
  to: State,
  way: number,
  options: {
    readonly contact: boolean
    readonly freeze?: number | undefined
    readonly settle?: number | undefined
    readonly squeeze?: boolean | undefined
  }
): ReadonlyArray<Moment> => {
  const settle = options.settle ?? PARCEL.rock.natural
  const opening = settle * PARCEL.squeeze.share
  const squashed = at(to, {}, { squash: PARCEL.land.squash, rack: way * PARCEL.land.shear })
  const landed = options.squeeze === true ? lidded(squashed, PARCEL.squeeze.lid) : squashed
  const held: ReadonlyArray<Moment> = options.contact
    ? [{ name: "held", state: landed, length: opening, only: "pose" }]
    : []
  return [
    {
      name: options.contact ? "contact" : "land",
      state: landed,
      length: 0,
      point: "feet",
      freeze: options.freeze ?? 0
    },
    ...held,
    // The lids open over a part of the rock; the body rocks on through it, from rest, on one spring.
    { name: "opened", state: to, length: opening, only: "pose" },
    {
      name: "settled",
      state: to,
      length: give(settle, (settle * PARCEL.rock.min) / PARCEL.rock.natural),
      join: ROCK,
      only: "body"
    },
    { name: "settled", state: to, length: settle - opening * (1 + held.length), only: "pose" }
  ]
}

/**
 * A hop from where it stands to `to`'s place: a crouch, then off stretched, through the air on one parabola under
 * gravity, tipped the way it goes (or a whole turn over, for a flip, keyed at its thirds), its arms thrown up on a long
 * flight, and a landing. Its flight's length is the arc's and gives no further; the crouch and the rock may.
 */
export const hop = /*#__PURE__*/ Effect.fnUntraced(function*(
  from: State,
  to: State,
  options: { readonly flip: boolean; readonly contact: boolean },
  room: Duration.Duration
) {
  const [a, b, s] = [from.place, to.place, from.place.scale]
  const gravity = PARCEL.gravity * s
  const flightOf = yield* arc(a, b, gravity, Duration.toSeconds(room) - PARCEL.crouch.min / 1000)
  const way = Math.sign(b.x - a.x)
  const spin = way === 0 ? 1 : way
  const tilt = (PARCEL.tilt * (b.x - a.x)) / flightOf.air / s
  const armsUp = options.flip || flightOf.air * 1000 >= PARCEL.flight.armsUp
  const airborne = wearing(
    to,
    Poses.wearing(to.numbers, {
      eyes: "eyes-wide",
      ...(armsUp ? { hands: "hooray" } : {}),
      ...(options.flip ? { mouth: "laugh" } : {})
    })
  )
  const ms = (seconds: number) => seconds * 1000
  const air: ReadonlyArray<Moment> = options.flip
    ? Array.map([1, 2, 3] as const, (third) => {
      const t = (flightOf.air * third) / 3
      const p = third / 3
      return {
        name: third === 3 ? "touchdown" : `spin-${third}`,
        state: at(
          airborne,
          third === 3
            ? { x: b.x, y: b.y, rotate: 0 }
            : { ...flightOf.at(t), rotate: spin * 360 * (3 * p * p - 2 * p * p * p) },
          {
            squash: third === 3
              ? PARCEL.stretch.fall
              : p < 0.5
              ? Motion.lerp(PARCEL.stretch.takeoff, PARCEL.stretch.apex, 2 * p)
              : Motion.lerp(PARCEL.stretch.apex, PARCEL.stretch.fall, 2 * p - 1)
          }
        ),
        length: ms(flightOf.air / 3),
        join: flight(gravity, third === 1 ? IN : third === 2 ? "linear" : OUT)
      }
    })
    : [
      {
        name: "apex",
        state: at(airborne, {
          ...flightOf.at(flightOf.up),
          rotate: tilt * Math.sin((Math.PI * flightOf.up) / flightOf.air)
        }, {
          squash: PARCEL.stretch.apex
        }),
        length: ms(flightOf.up),
        join: flight(gravity, OUT)
      },
      {
        name: "touchdown",
        state: at(airborne, { x: b.x, y: b.y, rotate: 0 }, {
          squash: PARCEL.stretch.fall,
          rack: (way * PARCEL.land.shear) / 2
        }),
        length: ms(flightOf.air - flightOf.up),
        join: flight(gravity, IN)
      }
    ]
  const crouch: Moment = {
    name: "crouch",
    state: at(to, { x: a.x, y: a.y, rotate: 0 }, { squash: PARCEL.crouch.squash, bulge: PARCEL.crouch.bulge }),
    length: give(PARCEL.crouch.natural, PARCEL.crouch.min)
  }
  const takeoff: Moment = {
    name: "takeoff",
    state: at(airborne, { x: a.x, y: a.y, rotate: 0 }, { squash: PARCEL.stretch.takeoff }),
    length: 0
  }
  // A contact freezes when the feet come down on it with force: across and down off the arc as it lands.
  const speed = Math.hypot(flightOf.lands.across, flightOf.lands.down)
  const freeze = options.contact ? freezeAt(speed, s) : 0
  const moments: Array.NonEmptyReadonlyArray<Moment> = [
    crouch,
    takeoff,
    ...air,
    ...landing(to, way, { contact: options.contact, freeze })
  ]
  return flapping(through(from, moments), to, moments, openFor(flightOf.lands.down, s))
})

/** Falling in from over the frame onto `to`: in the air from the start, arms up and leaning back, then a landing. */
export const enter = (from: State, to: State) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const s = to.place.scale
    const gravity = PARCEL.gravity * s
    const top = snapshot.view.y - PARCEL.enter.above * s
    const falling = wearing(
      to,
      Poses.wearing(to.numbers, { body: "lean-back", eyes: "eyes-wide", mouth: "oh", hands: "hooray" })
    )
    return through(from, [
      { name: "appear", state: at(falling, { y: top }, { squash: PARCEL.stretch.fall }), length: 0 },
      {
        name: "touchdown",
        state: at(falling, {}, { squash: PARCEL.stretch.fall }),
        length: 1000 * Math.sqrt((2 * Math.max(0, to.place.y - top)) / gravity),
        join: flight(gravity, "linear")
      },
      ...landing(to, 0, { contact: false, settle: PARCEL.enter.settle, squeeze: true })
    ])
  })

/** A jump in place's numbers: its crouch, its rise, a hang at the top or none, its fall, its hit and its settle. */
interface InPlace {
  readonly crouch: { readonly squash: number; readonly natural: number; readonly min: number }
  readonly rise: {
    readonly height: number
    readonly stretch: number
    readonly end: number
    readonly natural: number
    readonly min: number
  }
  readonly hang: Option.Option<
    { readonly height: number; readonly squash: number; readonly natural: number; readonly min: number }
  >
  readonly fall: { readonly stretch: number; readonly natural: number; readonly min: number }
  readonly hit: number
  readonly settle: number
}

/**
 * A jump in place, up and driven down: what a stomp and a ground pound share, each with its own numbers and face. Its
 * fall eases in, so its feet hit at twice the fall's mean speed: force, at every scale, as both are fitted.
 */
const inPlace = (
  from: State,
  to: State,
  numbers: InPlace,
  faces: {
    readonly up: Partial<Readonly<Record<Poses.Layer, string>>>
    readonly hit: Partial<Readonly<Record<Poses.Layer, string>>>
  }
): Move.Move<State> => {
  const s = from.place.scale
  const { y } = to.place
  const up = wearing(to, Poses.wearing(to.numbers, faces.up))
  const hit = wearing(to, Poses.wearing(to.numbers, faces.hit))
  const top = y - numbers.rise.height * s
  const highest = top - Option.match(numbers.hang, { onNone: () => 0, onSome: (h) => h.height * s })
  const hang: ReadonlyArray<Moment> = Option.match(numbers.hang, {
    onNone: () => [],
    onSome: (h) => [{
      name: "hang",
      state: at(up, { y: highest }, { squash: h.squash }),
      length: give(h.natural, h.min)
    }]
  })
  const speed = (2 * (y - highest)) / (numbers.fall.natural / 1000)
  const moments: Array.NonEmptyReadonlyArray<Moment> = [
    {
      name: "crouch",
      state: at(up, { rotate: 0 }, { squash: numbers.crouch.squash }),
      length: give(numbers.crouch.natural, numbers.crouch.min)
    },
    { name: "takeoff", state: at(up, {}, { squash: numbers.rise.stretch }), length: 0 },
    {
      name: "top",
      state: at(up, { y: top }, { squash: numbers.rise.end }),
      length: give(numbers.rise.natural, numbers.rise.min),
      join: Mix.struct(linear, { place: Mix.join(places, OUT) })
    },
    ...hang,
    {
      name: "fall",
      state: at(up, { y }, { squash: numbers.fall.stretch }),
      length: give(numbers.fall.natural, numbers.fall.min),
      join: eased(IN)
    },
    {
      name: "contact",
      state: at(hit, {}, { squash: numbers.hit }),
      length: 0,
      point: "feet",
      freeze: freezeAt(speed, s)
    },
    { name: "settled", state: to, length: give(numbers.settle, numbers.settle * 0.8), join: ROCK, only: "body" },
    // The face of the hit holds through most of the rock, then goes back to the pose it holds.
    { name: "held", state: at(hit, {}), length: numbers.settle * 0.8, only: "pose" },
    { name: "settled", state: to, length: numbers.settle * 0.2, only: "pose" }
  ]
  return flapping(through(from, moments), to, moments, openFor(speed, s))
}

/** A stomp in place: up a little, then driven down, grinning, arms up. */
export const stomp = (from: State, to: State): Move.Move<State> =>
  inPlace(from, to, {
    crouch: PARCEL.stomp.crouch,
    rise: { ...PARCEL.stomp.rise, end: PARCEL.stomp.rise.stretch },
    hang: Option.none(),
    fall: { ...PARCEL.stomp.fall, stretch: PARCEL.stomp.rise.stretch },
    hit: PARCEL.stomp.hit.squash,
    settle: PARCEL.stomp.settle
  }, { up: { eyes: "eyes-wide", mouth: "grin", hands: "hooray" }, hit: {} })

/** A ground pound: crouched deep, up high, a hang at the top, and slammed down, laughing on the hit. */
export const pound = (from: State, to: State): Move.Move<State> =>
  inPlace(from, to, {
    crouch: PARCEL.pound.crouch,
    rise: PARCEL.pound.rise,
    hang: Option.some(PARCEL.pound.hang),
    fall: PARCEL.pound.slam,
    hit: PARCEL.pound.hit.squash,
    settle: PARCEL.pound.settle
  }, {
    up: { eyes: "eyes-cross", mouth: "grin", hands: "hooray" },
    hit: { eyes: "eyes-shut", mouth: "laugh", hands: "hands-rest" }
  })
