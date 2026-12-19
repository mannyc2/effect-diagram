/**
 * The plain half of `Kernel`: resumable runs, their combinators, the limits and the slicer, with no Effect and no
 * Schema (`Kernel.sliced` drives the slicer in Effect). Given a sink (`Observe.Sink`), the slicer tells each slice
 * (`KernelSlice`) and `best` each candidate it finished (`EngineRound`); with none, they make nothing more.
 */
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import { KERNEL, type Link, type Sink, SOLVER } from "../observe/types.ts"

/** A resumable computation: does at most `budget` units of plain work; returns its output when finished. */
export interface Run<Out> {
  step(budget: number): Out | undefined
  readonly units: number
  /** The best output so far, for progressive drawing. */
  peek?(): Out | undefined
}

/**
 * Limits every run reads once. Untrusted input is capped before layout: past a cap, `too-large`. Effects read
 * `Budget`; pure functions take `{ budget }` and otherwise use `defaults`.
 */
export interface Limits {
  /** A cap on units of work; absent, derived from `maxParts`, so a model within `maxParts` never fails on units. */
  readonly maxUnits?: number | undefined
  readonly sliceMs: number
  readonly maxParts: number
  readonly maxSource: number
  /**
   * What the runs under this budget share (`Kernel.cooperative`): the units they have spent, held together to
   * `maxUnits`, and when they last yielded (`since`, by the clock `now` they started with). A draw gives its budget
   * one, so however many layouts it runs, they keep one cap and yield as one; absent, each run has its own.
   */
  readonly meter?: { units: number; now?: (() => number) | undefined; since?: number | undefined } | undefined
}

/** `Kernel.Budget`'s default. */
export const defaults: Limits = { sliceMs: 4, maxParts: 2_000, maxSource: 200_000 }

const safeUnits = (u: number): number => (globalThis.Number.isFinite(u) && u > 0 ? u : 0)
const bound = (v: number | undefined, fallback: number, min: number): number =>
  v !== undefined && globalThis.Number.isFinite(v) ? Math.max(min, v) : fallback

/**
 * The limits with `maxUnits` filled in and sanitized to finite non-negative numbers (`maxUnits` rounded to an int).
 * Absent, `maxUnits` is `maxParts * (5_000 + 10 * maxParts)` (50 million at 2,000 parts).
 */
export const limits = (budget?: Partial<Limits>): Limits & { readonly maxUnits: number } => {
  const maxParts = Math.round(bound(budget?.maxParts, defaults.maxParts, 0))
  const maxSource = Math.round(bound(budget?.maxSource, defaults.maxSource, 0))
  const sliceMs = bound(budget?.sliceMs, defaults.sliceMs, 0.05)
  const derived = Math.round(maxParts * (5_000 + 10 * maxParts))
  const maxUnits = Math.round(bound(budget?.maxUnits, derived, 0))
  return { sliceMs, maxParts, maxSource, maxUnits }
}

/** A finished run. */
export const done = <Out>(value: Out): Run<Out> => ({ step: () => value, units: 0, peek: () => value })

/** A run from a step function over state (helper for engine authors). */
export const make = <S, Out>(options: {
  readonly init: () => S
  readonly step: (state: S, budget: number) => { readonly units: number; readonly done?: Out | undefined }
  readonly peek?: ((state: S) => Out | undefined) | undefined
}): Run<Out> => {
  let state: S | undefined
  let out: Out | undefined
  let units = 0
  return {
    get units() {
      return units
    },
    step(budget) {
      if (out !== undefined) return out
      state ??= options.init()
      let left = globalThis.Number.isFinite(budget) ? budget : budget === Infinity ? Infinity : 0
      do {
        const r = options.step(state, left)
        const u = safeUnits(r.units)
        units += u
        left -= Math.max(1, u)
        if (r.done !== undefined) return (out = r.done)
      } while (left > 0)
      return undefined
    },
    peek: () => out ?? (state === undefined ? undefined : options.peek?.(state))
  }
}

/** Runs `self`, then feeds its output to `f` (fitting chains form attempts this way). */
export const flatMap: {
  <A, B>(f: (a: A) => Run<B>): (self: Run<A>) => Run<B>
  <A, B>(self: Run<A>, f: (a: A) => Run<B>): Run<B>
} = /*#__PURE__*/ dual(2, <A, B>(self: Run<A>, f: (a: A) => Run<B>): Run<B> => {
  let next: Run<B> | undefined
  return {
    get units() {
      return self.units + (next?.units ?? 0)
    },
    step(budget) {
      if (next === undefined) {
        const before = self.units
        const a = self.step(budget)
        if (a === undefined) return undefined
        next = f(a)
        budget -= Math.max(1, safeUnits(self.units - before))
        if (budget <= 0) return undefined
      }
      return next.step(budget)
    },
    peek: () => next?.peek?.()
  }
})

export const map: {
  <A, B>(f: (a: A) => B): (self: Run<A>) => Run<B>
  <A, B>(self: Run<A>, f: (a: A) => B): Run<B>
} = /*#__PURE__*/ dual(2, <A, B>(self: Run<A>, f: (a: A) => B): Run<B> => {
  let out: { readonly value: B } | undefined
  let peeked: { readonly input: A; readonly value: B } | undefined
  return {
    get units() {
      return self.units
    },
    step(budget) {
      if (out !== undefined) return out.value
      const a = self.step(budget)
      return a === undefined ? undefined : (out = { value: f(a) }).value
    },
    peek: () => {
      if (out !== undefined) return out.value
      const a = self.peek?.()
      if (a === undefined) return undefined
      if (peeked === undefined || !Object.is(peeked.input, a)) peeked = { input: a, value: f(a) }
      return peeked.value
    }
  }
})

/**
 * A score as a finite number for an event: itself, or for `Infinity` (a `NaN` score's too) the largest finite number,
 * signed. A candidate that scored no number is still told, as the worst there is.
 */
const finiteScore = (s: number): number =>
  globalThis.Number.isFinite(s) ? s : s < 0 ? -globalThis.Number.MAX_VALUE : globalThis.Number.MAX_VALUE

/**
 * Steps several runs in turn and keeps the finished output with the lowest score (`NaN` normalized to `Infinity`).
 * Given a sink that takes `SOLVER`, each candidate it finishes is an `EngineRound` of `kernel/best`: its place in
 * `runs` and its score (`finiteScore`: `Infinity` as `Number.MAX_VALUE`).
 */
export const best = <Out>(runs: ReadonlyArray<Run<Out>>, score: (out: Out) => number, sink?: Sink): Run<Out> => {
  if (runs.length === 0) {
    let spent = 0
    return {
      get units() {
        return spent
      },
      step: (b) => {
        spent += Math.max(1, safeUnits(b))
        return undefined
      },
      peek: () => undefined
    }
  }
  let i = 0
  let low = Infinity
  let has = false
  let winner: Out | undefined
  return {
    get units() {
      return Number.sumAll(Array.map(runs, (r) => r.units))
    },
    step(budget) {
      while (i < runs.length) {
        const run = runs[i]
        if (run === undefined) break
        const before = run.units
        const out = run.step(budget)
        if (out === undefined) return undefined
        const raw = score(out)
        const s = globalThis.Number.isNaN(raw) ? Infinity : raw
        if (sink !== undefined && (sink.mask & SOLVER) !== 0) {
          sink.emit({ _tag: "EngineRound", engine: "kernel/best", phase: "candidate", round: i, value: finiteScore(s) })
        }
        if (!has || s < low) {
          winner = out
          low = s
          has = true
        }
        i++
        budget -= Math.max(1, safeUnits(run.units - before))
        if (budget <= 0 && i < runs.length) return undefined
      }
      return winner
    },
    peek: () => (has ? winner : runs[0]?.peek?.())
  }
}

/** Units spent past the cap. */
export interface Over {
  /** The units spent when the run stopped. */
  readonly over: number
  /** The cap, `maxUnits`. */
  readonly max: number
}

/**
 * One slice told as a `KernelSlice`, filed under `link`: the units it did, its time by the slicer's clock against
 * `sliceMs`, the units the next slice is given (`per`), and whether the run finished with it.
 */
const tell = (
  sink: Sink,
  link: Link | undefined,
  run: string,
  slice: number,
  units: number,
  ms: number,
  sliceMs: number,
  per: number,
  done: boolean
): void =>
  sink.emit({
    _tag: "KernelSlice",
    run,
    slice,
    units: Math.round(units),
    ms,
    budgetMs: sliceMs,
    per,
    overrun: ms > sliceMs,
    done
  }, link)

/**
 * Slices of about `sliceMs`: the units per slice adapt to how long the last slice took by `now`, the time in
 * milliseconds from any origin, finer than a millisecond (a slice's time is floored at 0.05 ms). Each call steps once
 * and returns the output, `Over` once the work passes `maxUnits`, or undefined to go on. Given a sink that takes
 * `KERNEL`, each slice is a `KernelSlice` of the run `name`, numbered from 0, filed under `link` (the span the loop
 * runs in); the last is `done` when the run finished within `maxUnits`, not when it went over.
 */
export const slices = <Out>(
  run: Run<Out>,
  budget: Limits,
  now: () => number,
  sink?: Sink,
  name = "kernel/sliced",
  link?: Link
) => {
  const { maxUnits, sliceMs } = limits(budget)
  let per = 2_000
  let spent = 0
  let slice = 0
  return (): { readonly value: Out } | Over | undefined => {
    const t0 = now()
    const before = run.units
    // pattern-exception: PAT-04 — once a slice, for every run a draw makes (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
    // oxlint-disable-next-line effecttsgo/prefer-effect-number
    const out = run.step(Math.min(per, Math.max(1, maxUnits - spent)))
    const delta = safeUnits(run.units - before)
    if (out !== undefined) {
      const total = spent + delta
      if (sink !== undefined && (sink.mask & KERNEL) !== 0) {
        tell(sink, link, name, slice++, delta, now() - t0, sliceMs, per, total <= maxUnits)
      }
      return total > maxUnits ? { over: Math.round(total), max: maxUnits } : { value: out }
    }
    // At least 1 a step, so a run that reports no units still reaches the cap.
    spent += Math.max(1, delta)
    if (spent >= maxUnits) {
      if (sink !== undefined && (sink.mask & KERNEL) !== 0) {
        tell(sink, link, name, slice++, delta, now() - t0, sliceMs, per, false)
      }
      return { over: Math.round(spent), max: maxUnits }
    }
    const ms = now() - t0
    per = Number.clamp(Math.round(per * Math.min(4, sliceMs / Math.max(ms, 0.05))), {
      minimum: 100,
      maximum: 1000000
    })
    if (sink !== undefined && (sink.mask & KERNEL) !== 0) {
      tell(sink, link, name, slice++, delta, ms, sliceMs, per, false)
    }
    return undefined
  }
}
