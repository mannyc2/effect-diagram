/**
 * Heavy work (layout engines, fitting several forms) done in time slices: plain code written as a step function, which
 * `cooperative` runs as an Effect that yields between slices, so a stale layout is interrupted within one slice and
 * its best output so far can be shown meanwhile (`Provisional`), all under the limits of `Budget`. Inner loops stay
 * plain: Effect.fn costs 0.6-2.1 us a call.
 *
 * @since 1.0.0
 */
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as Tracer from "effect/Tracer"
import { isSpan, linkOf } from "./internal/observe/current.ts"
import { monotonicOf } from "./internal/observe/ring.ts"
import * as Observe from "./Observe.ts"

/**
 * Limits every run reads once. Untrusted input is capped before layout: past a cap, `too-large`. Effects read
 * `Budget`; pure functions take `{ budget }` and otherwise use its default.
 */
export interface Limits {
  /** A cap on units of work; absent, derived from `maxParts`, so a model within `maxParts` never fails on units. */
  readonly maxUnits?: number | undefined
  readonly sliceMs: number
  readonly maxParts: number
  readonly maxSource: number
  /**
   * What the runs under this budget share (`cooperative`): the units they have spent, held together to `maxUnits`,
   * and when they last yielded (`since`, by the clock `now` they started with). A draw gives its budget one, so
   * however many layouts it runs, they keep one cap and yield as one; absent, each run has its own.
   */
  readonly meter?: { units: number; now?: (() => number) | undefined; since?: number | undefined } | undefined
}

/** `Budget`'s default. */
const defaults: Limits = { sliceMs: 4, maxParts: 2_000, maxSource: 200_000 }

export class Budget extends /*#__PURE__*/ Context.Reference<Limits>("effect-diagram/Kernel/Budget", {
  defaultValue: () => defaults
}) {}

const bound = (v: number | undefined, fallback: number, min: number): number =>
  v !== undefined && globalThis.Number.isFinite(v) ? Math.max(min, v) : fallback

/**
 * A budget with every limit filled in and made finite and non-negative, `maxUnits` a whole number: absent, it is
 * `maxParts * (5_000 + 10 * maxParts)` (50 million at 2,000 parts), so a model within `maxParts` never runs out of
 * units.
 */
export const limits = (budget?: Partial<Limits>): Limits & { readonly maxUnits: number } => {
  const maxParts = Math.round(bound(budget?.maxParts, defaults.maxParts, 0))
  const maxSource = Math.round(bound(budget?.maxSource, defaults.maxSource, 0))
  const sliceMs = bound(budget?.sliceMs, defaults.sliceMs, 0.05)
  const derived = Math.round(maxParts * (5_000 + 10 * maxParts))
  const maxUnits = Math.round(bound(budget?.maxUnits, derived, 0))
  return { sliceMs, maxParts, maxSource, maxUnits }
}

/** Work that went over the budget's `maxUnits`: the units it had spent when it stopped (`over`), and the cap (`max`). */
export class BudgetExceeded extends /*#__PURE__*/ Schema.TaggedError<
  BudgetExceeded,
  { readonly "~effect-diagram/doc/BudgetExceeded": unique symbol }
>()("BudgetExceeded", {
  // oxlint-disable-next-line effecttsgo/schema-number -- part of the approved 3.0.0 contract; `limits` makes both finite
  over: Schema.Number,
  // oxlint-disable-next-line effecttsgo/schema-number -- as above
  max: Schema.Number
}) {
  override get message(): string {
    return `${this.over} units of work, past the budget of ${this.max}`
  }
}

/**
 * Where work under way shows its best output so far: what `cooperative` hands each new value its `peek` gives. Unset,
 * nothing is shown. Whoever sets it knows what its work peeks: a layout engine a placement, a drawing a scene.
 */
export class Provisional extends /*#__PURE__*/ Context.Reference<((value: unknown) => void) | undefined>(
  "effect-diagram/Kernel/Provisional",
  { defaultValue: () => undefined }
) {}

/** What a batch of steps did: the units it reports, those it is charged (at least 1 a step), and its output if done. */
interface Batch<Out> {
  readonly units: number
  readonly charged: number
  readonly done: Out | undefined
}

/** Steps until `budget` units are charged or the work is done; a step that finishes is charged only what it did. */
const batchOf = <S, Out>(
  step: (state: S, budget: number) => { readonly units: number; readonly done?: Out | undefined },
  state: S,
  budget: number
): Batch<Out> => {
  let units = 0
  let charged = 0
  while (charged < budget) {
    const r = step(state, budget - charged)
    const did = globalThis.Number.isFinite(r.units) && r.units > 0 ? r.units : 0
    units += did
    charged += r.done === undefined ? Math.max(1, did) : did
    if (r.done !== undefined) return { units, charged, done: r.done }
  }
  return { units, charged, done: undefined }
}

/** The units the next batch is given: as many as `sliceMs` had room for at the last one's pace, within bounds. */
const paced = (per: number, sliceMs: number, ms: number): number =>
  Number.clamp(Math.round(per * Math.min(4, sliceMs / Math.max(ms, 0.05))), { minimum: 100, maximum: 1_000_000 })

/**
 * Tells each batch of a run started in `fiber` (`KernelSlice`, numbered from 0) to the sink in effect, filed under the
 * span the fiber is in; none when no sink takes `Observe.KERNEL`.
 */
const tellerIn = (fiber: Fiber.Fiber<unknown, unknown>, name: string | undefined, sliceMs: number) => {
  const sink = fiber.getRef(Observe.Current)
  if (sink === undefined || (sink.mask & Observe.KERNEL) === 0) return undefined
  const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan)
  const link = linkOf(span)
  const run = name ?? (isSpan(span) ? span.name : "kernel/sliced")
  let slice = 0
  return (units: number, ms: number, per: number, done: boolean): void =>
    sink.emit({
      _tag: "KernelSlice",
      run,
      slice: slice++,
      units: Math.round(units),
      ms,
      budgetMs: sliceMs,
      per,
      overrun: ms > sliceMs,
      done
    }, link)
}

/**
 * Plain work done cooperatively: `init` makes its state, and `step` does about `budget` units of it at a time, saying
 * how many it did and, once finished, its output. The steps run in batches whose size follows how long the last one
 * took (2,000 units first, then 100 to 1,000,000), and the fiber yields, at `priority` (lower runs first, 0 unless
 * given, among the fibers that share a dispatcher), only once `sliceMs` has gone by since it last did: work quicker
 * than a slice never yields, longer work can be interrupted at the next yield, and under `Effect.runSync` all of it
 * runs to its end. Every run starts afresh from `init`.
 *
 * What it needs is read once, where it starts: `Budget`, the fiber's `Clock`, `Provisional`, handed each new value
 * `peek` gives after a batch that leaves the work unfinished, and the sink in effect (`Observe.Current`), told each
 * batch (`KernelSlice`) when it takes `Observe.KERNEL`, filed under the span the fiber is in, as the run `name`
 * (absent, the span's name, else `kernel/sliced`). Past `maxUnits` it fails with `BudgetExceeded`; the runs of a
 * budget with a `meter` share that cap, and the slice they yield after.
 */
export const cooperative = <S, Out>(options: {
  readonly init: () => S
  readonly step: (state: S, budget: number) => { readonly units: number; readonly done?: Out | undefined }
  readonly peek?: ((state: S) => Out | undefined) | undefined
  readonly priority?: number | undefined
  readonly name?: string | undefined
}): Effect.Effect<Out, BudgetExceeded> =>
  Effect.withFiber((fiber) => {
    const budget = fiber.getRef(Budget)
    const { maxUnits, sliceMs } = limits(budget)
    const meter = budget.meter ?? { units: 0 }
    const now = meter.now ??= monotonicOf(fiber.getRef(Clock.Clock))
    const tell = tellerIn(fiber, options.name, sliceMs)
    const provisional = options.peek === undefined ? undefined : fiber.getRef(Provisional)
    const state = options.init()
    let at = now()
    meter.since ??= at
    let per = 2_000
    let last: Out | undefined
    const slice = (): Effect.Effect<Out, BudgetExceeded> => {
      while (true) {
        const { charged, done, units } = batchOf(
          options.step,
          state,
          Number.clamp(maxUnits - meter.units, { minimum: 1, maximum: per })
        )
        meter.units += charged
        const over = done === undefined ? meter.units >= maxUnits : meter.units > maxUnits
        if (done !== undefined || over) {
          tell?.(units, now() - at, per, !over)
          return done === undefined || over
            ? Effect.fail(new BudgetExceeded({ over: Math.round(meter.units), max: maxUnits }))
            : Effect.succeed(done)
        }
        const end = now()
        per = paced(per, sliceMs, end - at)
        tell?.(units, end - at, per, false)
        const peeked = provisional === undefined ? undefined : options.peek?.(state)
        if (provisional !== undefined && peeked !== undefined && peeked !== last) {
          last = peeked
          provisional(peeked)
        }
        at = end
        if (end - (meter.since ?? end) >= sliceMs) {
          return Effect.andThen(Effect.yieldNowWith(options.priority ?? 0), next)
        }
      }
    }
    const next = Effect.suspend(() => {
      at = now()
      meter.since = at
      return slice()
    })
    return slice()
  })
