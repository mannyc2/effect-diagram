/**
 * The plain half of `Kernel`: resumable runs, their combinators, the limits and the slicer, with no Effect and no
 * Schema (`sliced.ts` drives the slicer in Effect).
 */
import { dual } from "effect/Function"

/** A resumable computation: does at most `budget` units of plain work; returns its output when finished. */
export interface Run<Out> {
  step(budget: number): Out | undefined
  readonly units: number
  /** The best output so far, for progressive drawing. */
  peek?(): Out | undefined
}

/**
 * Limits every run reads once. Untrusted input is capped before layout: every door that takes unknown input
 * (`Diagram.check`, `problems`, `salvage`, `drawUnknown`, `Patch.applyUnknown`) checks `maxParts`, and `Mermaid.read`
 * checks `maxSource` before parsing; past a cap, `too-large`. Effects read `Budget`. The pure functions among them
 * take a `budget` option, since no service reaches a pure call: a program passes its own,
 * `{ budget: yield* Kernel.Budget }`, and absent the option they use the default.
 */
export interface Limits {
  /** A cap on units of work; absent, derived from `maxParts`, so a model within `maxParts` never fails on units. */
  readonly maxUnits?: number | undefined
  readonly sliceMs: number
  readonly maxParts: number
  readonly maxSource: number
}

/** `Kernel.Budget`'s default. */
export const defaults: Limits = { sliceMs: 4, maxParts: 2_000, maxSource: 200_000 }

/**
 * The limits with `maxUnits` filled in. Absent, it is `maxParts * (5_000 + 10 * maxParts)` (50 million at 2,000
 * parts): s0's layered run spent 446 units a node at 20 nodes, 2,921 at 1,000 and 5,786 on a dense graph, more per
 * part as graphs grow, so the cap grows faster than the parts.
 */
export const limits = (budget?: Partial<Limits> | undefined): Limits & { readonly maxUnits: number } => {
  const merged = { ...defaults, ...budget }
  return { ...merged, maxUnits: merged.maxUnits ?? merged.maxParts * (5_000 + 10 * merged.maxParts) }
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
      let left = budget
      do {
        const r = options.step(state, left)
        units += r.units
        left -= Math.max(1, r.units)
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
        budget -= Math.max(1, self.units - before)
        if (budget <= 0) return next.units === 0 ? next.step(1) : undefined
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
  return {
    get units() {
      return self.units
    },
    step(budget) {
      if (out !== undefined) return out.value
      const a = self.step(budget)
      if (a === undefined) return undefined
      out = { value: f(a) }
      return out.value
    },
    peek: () => {
      const a = self.peek?.()
      return a === undefined ? undefined : f(a)
    }
  }
})

/** Steps several runs in turn and keeps the finished output with the lowest score. */
export const best = <Out>(runs: ReadonlyArray<Run<Out>>, score: (out: Out) => number): Run<Out> => {
  const outs: Array<Out> = []
  let winner: Out | undefined
  return {
    get units() {
      return runs.reduce((n, r) => n + r.units, 0)
    },
    step(budget) {
      for (let run = runs[outs.length]; winner === undefined && run !== undefined; run = runs[outs.length]) {
        const before = run.units
        const out = run.step(budget)
        if (out === undefined) return undefined
        outs.push(out)
        budget -= Math.max(1, run.units - before)
        if (budget <= 0 && outs.length < runs.length) return undefined
      }
      if (winner === undefined) {
        let low = Infinity
        for (const out of outs) {
          const s = score(out)
          if (winner === undefined || s < low) [winner, low] = [out, s]
        }
      }
      return winner
    },
    peek: () => winner ?? outs[0] ?? runs[outs.length]?.peek?.()
  }
}

/**
 * Steps a run with `budget` units: its output, or how much it spent (at least 1 a step, so a run that reports no
 * units still reaches the cap).
 */
export const slice = <Out>(run: Run<Out>, budget: number): { readonly value: Out } | number => {
  const before = run.units
  const out = run.step(budget)
  return out !== undefined ? { value: out } : Math.max(1, run.units - before)
}

/** Units spent past the cap. */
export interface Over {
  readonly over: number
  readonly max: number
}

/**
 * Slices of about `sliceMs`: the units per slice adapt to how long the last slice took. Each call steps once and
 * returns the output, `Over` once the work passes `maxUnits`, or undefined to go on.
 */
export const slices = <Out>(run: Run<Out>, budget: Limits) => {
  const { maxUnits, sliceMs } = limits(budget)
  let per = 2_000
  let spent = 0
  return (): { readonly value: Out } | Over | undefined => {
    const t0 = performance.now()
    const r = slice(run, Math.min(per, Math.max(1, maxUnits - spent)))
    if (typeof r !== "number") return r
    spent += r
    if (spent >= maxUnits) return { over: Math.round(spent), max: maxUnits }
    per = Math.max(
      100,
      Math.min(1_000_000, Math.round(per * Math.min(4, sliceMs / Math.max(performance.now() - t0, 0.05))))
    )
    return undefined
  }
}
