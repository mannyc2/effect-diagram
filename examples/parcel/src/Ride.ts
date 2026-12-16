/**
 * Parcel riding what it stands on (DESIGN-3 §8, "a ride: no keys"): while it holds on a ground that moves, it braces
 * against the ground's acceleration, pressed down as the floor speeds up and light as it slows, on a damped spring
 * that rings on once the floor stops; and it sways to keep its balance while the floor moves. Everything is read off
 * the ground over the last moment, at the line's time, so a frame is the same however the film is sought. Its numbers
 * are `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import type * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { PARCEL } from "./Constants.ts"
import type { State } from "./State.ts"

/**
 * How much of an acceleration felt `s` seconds ago is still felt: the impulse response of the brace's damped spring,
 * scaled so a steady acceleration is felt in full.
 */
const felt = (s: number): number => {
  const { frequency, damping } = PARCEL.ride
  const w = 2 * Math.PI * frequency
  const wd = w * Math.sqrt(1 - damping * damping)
  return ((w * w) / wd) * Math.exp(-damping * w * s) * Math.sin(wd * s)
}

/**
 * Parcel's state on a ground that moves under it, at a time of the line: its squash braced against the ground's
 * acceleration felt through the spring, and its body swaying while the ground goes, the more the faster.
 */
export const ride = <R2>(
  state: State,
  ground: Script.Ground<R2>,
  time: Duration.Duration
): Effect.Effect<State, never, R2> =>
  Effect.gen(function*() {
    if (state.on === "") return state
    const { window, step, brace, most, sway } = PARCEL.ride
    const now = Duration.toMillis(time)
    const n = Math.ceil(window / step)
    // The ground's height from now back over the window, a sample a step: one more for the last acceleration.
    const ys = yield* Effect.forEach(
      Array.range(0, n + 1),
      (k) => Effect.map(ground.at(Duration.millis(Math.max(0, now - k * step))), (p) => p.y),
      { concurrency: 1 }
    )
    const first = ys[0] ?? 0
    if (Array.every(ys, (y) => y === first)) return state
    const h = step / 1000
    // The acceleration felt now: each sample's, weighed by how long ago it was. Down the page is positive.
    let accel = 0
    for (let k = 1; k <= n; k++) {
      const before = ys[k - 1] ?? first
      const at = ys[k] ?? first
      const after = ys[k + 1] ?? first
      accel += felt(k * h) * ((before - 2 * at + after) / (h * h)) * h
    }
    // The floor's speed now; it sways the more the faster the floor goes, at its own pace.
    const speed = Math.abs(first - (ys[1] ?? first)) / h
    const swaying = sway.degrees * Math.min(1, speed / sway.full) * Math.sin(2 * Math.PI * sway.hz * (now / 1000))
    // A floor speeding up the page presses it down; one slowing lifts it light.
    const squash = 1 + Number.clamp(brace * accel, { minimum: -most, maximum: most })
    return {
      ...state,
      act: { ...state.act, squash: state.act.squash * squash },
      numbers: { ...state.numbers, body: { ...state.numbers.body, lean: state.numbers.body.lean + swaying } }
    }
  })
