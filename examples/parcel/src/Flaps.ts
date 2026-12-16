/**
 * Parcel's top flaps as secondary motion (DESIGN-3 §8, the box-native Parcel): untaped, they trail a jump on a track
 * of their own, laid over whatever its pose has them at, so at rest the track leaves them as the pose has them. Shut
 * on the way up, they swing open as it falls, widest just after it lands, and slam shut on their own spring,
 * bouncing. Taped, as hero-v3's Parcel is, the tape holds them down and there is no track, so its film is as it was.
 *
 * @since 0.1.0
 */
import * as Move from "effect-diagram/Move"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Option from "effect/Option"
import { PARCEL } from "./Constants.ts"
import { eased, IN, settle, smooth, timesOf } from "./Keys.ts"
import type { State } from "./State.ts"

/** Whether its top is taped shut: its build's postage says. */
export const taped = (state: State): boolean => state.build.postage.tape > 0

/** `state` with its flaps at `open` degrees: on the flaps' track, how far past the pose's they are. */
const past = (state: State, open: number): State => ({
  ...state,
  numbers: { ...state.numbers, flaps: { left: { open }, right: { open } } }
})

/** The flaps' own track: what it holds is added to the pose's flaps, so at rest (0) it leaves them as the pose has them. */
export const FLAPS: Move.Focus<State> = {
  name: "flaps",
  take: (from, into) => {
    const by = from.numbers.flaps
    const at = into.numbers.flaps
    const flaps = { left: { open: at.left.open + by.left.open }, right: { open: at.right.open + by.right.open } }
    return { ...into, numbers: { ...into.numbers, flaps } }
  }
}

/** How far past the pose's the flaps swing open on a jump that lands at `fall` px/s, at `scale`. */
export const openFor = (fall: number, scale: number): number =>
  Math.min(PARCEL.flaps.most, (PARCEL.flaps.perSpeed * fall) / scale)

/**
 * The flaps' move over a jump: a layer keyed like the body's moments, so it lands on their times however the planner
 * fits them. Shut to the jump's top, `top` (a moment of its body, or one its flight names inside it); opening, faster
 * and faster, to `open` degrees past the pose's, widest `lag` ms after the landing; and shut again on their own spring
 * by the body's last moment, so the layer ends with the body. None for a move with no takeoff and landing.
 */
export const trailing = (
  to: State,
  move: Move.Move<State>,
  top: string,
  open: number
): Option.Option<Move.Layer<State>> => {
  const body = move.keys
  const times = Array.scan(body, 0, (t, k) => t + Duration.toMillis(k.length.natural)).slice(1)
  const highest = timesOf(move.from, body).get(top)
  const takeoff = Array.findFirstIndex(body, (k) => Option.contains(k.name, "takeoff"))
  const land = Array.findFirstIndex(body, (k) => Option.contains(k.point, "feet"))
  return Option.flatMap(Option.all([takeoff, land]), ([up, down]) => {
    const last = body.length - 1
    const name = (i: number) => Option.getOrElse(Option.flatMap(Array.get(body, i), (k) => k.name), () => "")
    const lifted = times[up] ?? 0
    const landed = times[down] ?? 0
    const end = times[last] ?? 0
    // Its top, if it comes after the takeoff: a jump whose top is where it leaves opens its flaps from there.
    const peak = highest !== undefined && highest > lifted && highest <= landed ? Option.some(highest) : Option.none()
    const widest = Math.min(landed + PARCEL.flaps.lag, (landed + end) / 2)
    if (down <= up || last <= down) return Option.none()
    const keys: Array.NonEmptyReadonlyArray<Move.Key<State>> = [
      Move.key(past(to, 0), { name: name(up), length: lifted, join: smooth }),
      ...Option.match(peak, {
        onNone: () => [],
        onSome: (t) => [Move.key(past(to, 0), { name: top, length: t - lifted, join: smooth })]
      }),
      Move.key(past(to, open), { length: widest - Option.getOrElse(peak, () => lifted), join: eased(IN) }),
      Move.key(past(to, 0), {
        name: name(last),
        length: end - widest,
        join: settle(PARCEL.flaps.frequency, PARCEL.flaps.damping)
      })
    ]
    return Option.some(Move.layer(FLAPS, keys))
  })
}

/**
 * A jump's move with its flaps trailing it, shut to its `top` and `open` degrees at their widest, unless they are
 * taped or the jump has too little fall to open them (it lands at the top of its flight).
 */
export const flapping = (
  move: Move.Move<State>,
  to: State,
  top: string,
  open: number
): Move.Move<State> =>
  taped(to) || open < PARCEL.flaps.least
    ? move
    : Option.match(trailing(to, move, top, open), {
      onNone: () => move,
      onSome: (flaps) => Move.alongside(move, flaps)
    })
