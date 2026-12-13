/**
 * A live timeline's one-dimensional spring, on `@effect-diagram/morph/Spring`: a step in closed form (the same at any
 * frame rate, so a dropped frame never changes its path), and, apart from it, whether it has settled within `rest`,
 * when the live timeline commits it to its target.
 */
import * as Springs from "@effect-diagram/morph/Spring"

/** A damped spring: its value and velocity, the target it pulls toward, its frequency (Hz) and damping ratio. */
export interface Spring {
  readonly value: number
  readonly velocity: number
  readonly target: number
  readonly frequency: number
  readonly damping: number
}

/** The spring `dt` ms on, committed to its target once within `rest` of it and slower than `rest` a second. */
export const spring = (s: Spring, dt: number, rest = 0.01): Spring & { readonly settled: boolean } => {
  const moved = Springs.step(
    Springs.channel({
      key: "live",
      unit: "px",
      config: { frequency: s.frequency, damping: s.damping },
      value: [s.value],
      velocity: [s.velocity],
      target: [Number.isFinite(s.target) ? s.target : 0]
    }),
    dt
  )
  const eps = Number.isFinite(rest) ? Math.max(0, rest) : 0.01
  const [x, v] = [(moved.value[0] ?? 0) - (moved.target[0] ?? 0), moved.velocity[0] ?? 0]
  const settled = Math.abs(x) < eps && Math.abs(v) < eps
  const done = settled ? Springs.snap(moved) : moved
  return { ...s, target: done.target[0] ?? 0, value: done.value[0] ?? 0, velocity: done.velocity[0] ?? 0, settled }
}
