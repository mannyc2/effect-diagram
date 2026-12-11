/**
 * What moves while Parcel holds still (DESIGN-3 §7): it breathes, its hands sway, it blinks, and a hello waves. A
 * function of the state and the time into the hold alone. Its rhythms are `Schedule`s stepped over the hold in film
 * time with `Schedule.toStep` (a breath `Schedule.fixed`, the blinks `Schedule.spaced` made uneven by
 * `Schedule.jittered`), and its randomness is the `Random` the line seeds for the hold, so a blink falls at the same
 * time however the film is sought. The deleted kit's idle, its numbers `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Pull from "effect/Pull"
import * as Random from "effect/Random"
import * as Schedule from "effect/Schedule"
import type * as Body from "./Body.ts"
import { PARCEL } from "./Constants.ts"
import type { State } from "./State.ts"

/** The times a rhythm falls on, in ms from the start of the hold, up to `until`. */
const beats = (rhythm: Schedule.Schedule<number>, until: number): Effect.Effect<ReadonlyArray<number>> =>
  Effect.gen(function*() {
    const step = yield* Schedule.toStep(rhythm)
    const out: Array<number> = []
    let now = 0
    while (now <= until) {
      const [, delay] = yield* step(now, undefined)
      const next = now + Math.max(1, Duration.toMillis(delay))
      if (next <= until) out.push(next)
      now = next
    }
    return out
  }).pipe(Pull.catchDone(() => Effect.succeed([])))

/** Smoothstep. */
const smooth = (t: number): number => {
  const u = Number.clamp(t, { minimum: 0, maximum: 1 })
  return u * u * (3 - 2 * u)
}

/** How shut a blink has the lids, `u` of the way through it: down quickly, held shut, up a little slower. */
const lidAt = (u: number): number => {
  const { down, up } = PARCEL.blink
  if (u <= 0 || u >= 1) return 0
  return u < down ? smooth(u / down) : u < up ? 1 : 1 - smooth((u - up) / (1 - up))
}

/** A hand swayed by the breath: across, up and turning, each on its own slow sine, the two hands out of step. */
const swayed = (hand: Body.Hand, t: number, phase: number, own: number): Body.Hand => {
  const { drift, sway, turn } = PARCEL.breath
  const at = (seconds: number, offset: number) => Math.sin((2 * Math.PI * t) / (seconds * 1000) + phase + own * offset)
  return {
    ...hand,
    x: hand.x + drift * at(4.3, 0.4),
    y: hand.y + sway * at(2.9, 1.3),
    turn: hand.turn + turn * at(3.3, 1)
  }
}

/**
 * Parcel at `time` into a hold: breathing (its box stretching and nodding a little on each breath), its hands
 * swaying, its lids coming down on each blink, and its right mitten waving while it holds a hello. Offstage, nothing.
 */
export const idle = (state: State, time: Duration.Duration): Effect.Effect<State> =>
  Effect.gen(function*() {
    if (state.on === "") return state
    const t = Duration.toMillis(time)
    const phase = 2 * Math.PI * (yield* Random.next)
    const breaths = yield* beats(Schedule.fixed(PARCEL.breath.period), t)
    const since = t - Option.getOrElse(Array.last(breaths), () => 0)
    const breath = Math.sin((2 * Math.PI * since) / PARCEL.breath.period + phase)
    const blinks = yield* beats(Schedule.spaced(PARCEL.blink.every).pipe(Schedule.jittered), t)
    const blink = Array.reduce(blinks, 0, (lid, start) => Math.max(lid, lidAt((t - start) / PARCEL.blink.length)))
    const n = state.numbers
    const wave = state.held.name === "hello" ? Math.sin((2 * Math.PI * PARCEL.wave.hz * t) / 1000) : 0
    const right = swayed(n.hands.right, t, phase, 1)
    return {
      ...state,
      numbers: {
        ...n,
        body: {
          ...n.body,
          squash: n.body.squash * (1 + PARCEL.breath.squash * breath),
          nod: n.body.nod + PARCEL.breath.nod * breath
        },
        eyes: { ...n.eyes, lid: Math.max(n.eyes.lid, blink) },
        hands: {
          left: swayed(n.hands.left, t, phase, -1),
          right: { ...right, turn: right.turn + PARCEL.wave.turn * wave, x: right.x + PARCEL.wave.x * wave }
        }
      }
    }
  })
