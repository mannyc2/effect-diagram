/**
 * Parcel's jumps (DESIGN-3 §8): a hop or a flip from where it stands to another place, a fall in from over the frame,
 * and a stomp or a ground pound in place. A jump flies under gravity on one parabola (`Mix.arc`), as long as the arc
 * says: it clears what it jumps by the fitted clearance, or less when the planner gives it less room. It leaves
 * stretched and lands squashed, rocking back on the fitted spring; a contact it lands holds its face a while, and one
 * that lands with force freezes on its frame, the speed worked out from the jump's own arc. Untaped, its flaps trail
 * it (`Flaps`). Every number is `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import * as Mix from "effect-diagram/Mix"
import type * as Move from "effect-diagram/Move"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { PARCEL } from "./Constants.ts"
import { flapping, openFor } from "./Flaps.ts"
import { lerp } from "./internal/lerp.ts"
import {
  at,
  type Curve,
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
import type { State } from "./State.ts"

/** Where a flight's top falls, as a share of its `length`: `Mix.arc`'s `apex`, or the higher end when it names none. */
const topOf = (feet: Mix.Timed<Mix.Point>, a: Mix.Point, b: Mix.Point, length: Duration.Duration): number =>
  Option.getOrElse(
    Option.map(Array.findFirst(feet.moments?.(a, b, length) ?? [], (m) => m.name === "apex"), (m) => m.share),
    () => (a.y <= b.y ? 0 : 1)
  )

/**
 * A hop's flight, from its takeoff to its touchdown: the feet on one parabola under `gravity`, its top clearing the
 * higher end by `clear`, one join as long as `Mix.arc` says, flatter in less room. Through it the body is keyed at the
 * length the planner fits: at its top, stretched and tipped the way it goes, or, for a flip, at its thirds through a
 * whole turn over, each piece on its own ease along the same parabola. It names those moments (`apex`, or `spin-1` and
 * `spin-2`), so the pose's keys land on them.
 */
const aloft = (
  gravity: number,
  clear: number,
  options: { readonly flip: boolean; readonly scale: number }
): Mix.Join<State> => {
  const feet = Mix.arc({ gravity, clear })
  // Its keys at a fitted length: each where it falls, the state there, and the curve into it.
  const keyed = (from: State, to: State, length: Duration.Duration) =>
    Effect.gen(function*() {
      const a = from.place
      const b = to.place
      const seconds = Duration.toSeconds(length)
      const on = (share: number) => feet.at(a, b, { share, length, velocity: { x: 0, y: 0 } })
      if (options.flip) {
        const spin = Math.sign(b.x - a.x) === 0 ? 1 : Math.sign(b.x - a.x)
        const third = Effect.fnUntraced(function*(n: 1 | 2) {
          const p = n / 3
          const squash = p < 0.5
            ? lerp(PARCEL.stretch.takeoff, PARCEL.stretch.apex, 2 * p)
            : lerp(PARCEL.stretch.apex, PARCEL.stretch.fall, 2 * p - 1)
          const rotate = spin * 360 * (3 * p * p - 2 * p * p * p)
          return { share: p, state: at(to, { ...(yield* on(p)), rotate }, { squash }) }
        })
        const one = yield* third(1)
        const two = yield* third(2)
        return [
          { share: 0, state: from, curve: IN },
          { ...one, curve: IN },
          { ...two, curve: "linear" as const },
          { share: 1, state: to, curve: OUT }
        ]
      }
      const up = topOf(feet, a, b, length)
      const tilt = (PARCEL.tilt * (b.x - a.x)) / seconds / options.scale
      const top = at(to, { ...(yield* on(up)), rotate: tilt * Math.sin(Math.PI * up) }, { squash: PARCEL.stretch.apex })
      return [
        { share: 0, state: from, curve: OUT },
        { share: up, state: top, curve: OUT },
        { share: 1, state: to, curve: IN }
      ]
    })
  return {
    carries: false,
    length: (from, to) => feet.length(from.place, to.place),
    moments: options.flip
      ? () => [{ name: "spin-1", share: 1 / 3 }, { name: "spin-2", share: 2 / 3 }]
      : (from, to, length) => feet.moments?.(from.place, to.place, length) ?? [],
    at: (from, to, p) =>
      Effect.gen(function*() {
        if (p.share <= 0) return from
        if (p.share >= 1) return to
        const keys: ReadonlyArray<{ readonly share: number; readonly state: State; readonly curve: Curve }> =
          yield* keyed(from, to, p.length)
        const i = Math.max(1, Array.findFirstIndex(keys, (k) => k.share >= p.share).pipe(Option.getOrElse(() => 1)))
        const before = keys[i - 1] ?? keys[0]
        const key = keys[i] ?? keys[1]
        if (before === undefined || key === undefined) return to
        const piece = Duration.toMillis(p.length) * (key.share - before.share)
        return yield* flight(Mix.arc(gravity), key.curve).at(before.state, key.state, {
          share: piece > 0 ? (p.share - before.share) / (key.share - before.share) : 1,
          length: Duration.millis(piece),
          velocity: p.velocity
        })
      })
  }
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
 * flight, and a landing. Its flight takes as long as its arc says, and flies flatter when the planner gives it less
 * room; the crouch and the rock give too.
 */
export const hop = /*#__PURE__*/ Effect.fnUntraced(function*(
  from: State,
  to: State,
  options: { readonly flip: boolean; readonly contact: boolean }
) {
  const a = from.place
  const b = to.place
  const s = from.place.scale
  const gravity = PARCEL.gravity * s
  const clear = PARCEL.clear.base * a.scale + PARCEL.clear.perPx * Math.hypot(b.x - a.x, b.y - a.y)
  // The flight as it would fly with all the room it likes: what the arms, the hit-stop and the flaps go by.
  const feet = Mix.arc({ gravity, clear })
  const natural = feet.length(a, b).natural
  const air = Duration.toSeconds(natural)
  if (!(air > 0)) return yield* new Script.InvalidState({ reason: `no flight at scale ${a.scale}` })
  const up = topOf(feet, a, b, natural)
  const lands = { across: (b.x - a.x) / air, down: gravity * air * (1 - up) }
  const way = Math.sign(b.x - a.x)
  const armsUp = options.flip || air * 1000 >= PARCEL.flight.armsUp
  const airborne = wearing(
    to,
    Poses.wearing(to.numbers, {
      eyes: "eyes-wide",
      ...(armsUp ? { hands: "hooray" } : {}),
      ...(options.flip ? { mouth: "laugh" } : {})
    })
  )
  const inside: ReadonlyArray<string> = options.flip ? ["spin-1", "spin-2"] : ["apex"]
  const flying: ReadonlyArray<Moment> = [
    ...Array.map(inside, (name): Moment => ({ name, state: airborne, only: "pose" })),
    {
      name: "touchdown",
      state: at(
        airborne,
        { x: b.x, y: b.y, rotate: 0 },
        options.flip
          ? { squash: PARCEL.stretch.fall }
          : { squash: PARCEL.stretch.fall, rack: (way * PARCEL.land.shear) / 2 }
      ),
      join: aloft(gravity, clear, { flip: options.flip, scale: s })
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
  const freeze = options.contact ? freezeAt(Math.hypot(lands.across, lands.down), s) : 0
  const moments: Array.NonEmptyReadonlyArray<Moment> = [
    crouch,
    takeoff,
    ...flying,
    ...landing(to, way, { contact: options.contact, freeze })
  ]
  // The flaps stay shut to its top: a flip's higher third.
  const top = options.flip ? (up < 0.5 ? "spin-1" : "spin-2") : "apex"
  return flapping(through(from, moments), to, top, openFor(lands.down, s))
})

/** Falling in from over the frame onto `to`: in the air from the start, arms up and leaning back, then a landing. */
export const enter = (from: State, to: State) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page.Page).now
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
        join: flight(Mix.arc({ gravity, clear: 0 }), "linear")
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
  return flapping(through(from, moments), to, Option.isSome(numbers.hang) ? "hang" : "top", openFor(speed, s))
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
