/**
 * One draw's meter (`Kernel.Limits.meter`): the units its layouts spend, held together to `maxUnits`, and when it last
 * yielded, so a draw of many quick layouts yields as one long one does.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"

/** A meter with its clock and its slice's start: what `Kernel.cooperative` and `rested` share. */
export interface Meter {
  units: number
  since: number
  readonly now: () => number
}

/** A meter started now, by the fiber's clock: its monotonic time in ms, as fine as `performance.now`. */
export const meterIn = (fiber: Fiber.Fiber<unknown, unknown>): Meter => {
  const clock = fiber.getRef(Clock.Clock)
  const now = () => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000
  return { units: 0, since: now(), now }
}

/** `self` under the budget around it, every run in it counted on `meter`. */
export const metered = <A, E, R>(self: Effect.Effect<A, E, R>, meter: Meter): Effect.Effect<A, E, R> =>
  Effect.updateService(self, Kernel.Budget, (budget) => ({ ...budget, meter }))

/** A yield once a slice has gone by since the budget's meter last saw one; nothing with no meter or before then. */
export const rested: Effect.Effect<void> = /*#__PURE__*/ Effect.withFiber((fiber) => {
  const budget = fiber.getRef(Kernel.Budget)
  const { meter } = budget
  const now = meter?.now
  if (meter?.since === undefined || now === undefined) return Effect.void
  if (now() - meter.since < Kernel.limits(budget).sliceMs) return Effect.void
  return Effect.map(Effect.yieldNow, () => {
    meter.since = now()
  })
})

/** `value`, its `units` charged to the budget's meter, when it has one: past `maxUnits` it fails with `BudgetExceeded`. */
export const charged = <A>(value: A, units: number): Effect.Effect<A, Kernel.BudgetExceeded> =>
  Effect.withFiber((fiber) => {
    const budget = fiber.getRef(Kernel.Budget)
    const { meter } = budget
    if (meter === undefined) return Effect.succeed(value)
    meter.units += units
    const max = Kernel.limits(budget).maxUnits
    return meter.units > max
      ? Effect.fail(new Kernel.BudgetExceeded({ over: Math.round(meter.units), max }))
      : Effect.succeed(value)
  })
