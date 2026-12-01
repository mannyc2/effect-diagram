/**
 * Performance testing and hillclimbing helpers: statistical timing (`measure`), interleaved A/B comparisons on one
 * machine (`compare`), per-phase timing breakdowns (`phases`), empirical complexity scaling (`scaling`), and
 * deterministic random and stress flowcharts (`randomGraph`, `stressGraphs`). Built for repeatable checks and
 * regression guards without hand-rolled timing loops.
 *
 * @since 0.1.0
 */
import type { Diagram, Edge } from "../model/Diagram.ts"

/**
 * Timing options for a benchmark run: how many measured runs to take and how many unmeasured warmups to run first.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type MeasureOptions = Readonly<{
  runs?: number | undefined
  warmup?: number | undefined
}>

/**
 * Summary statistics of a timed function, in milliseconds and operations per second.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Stats = Readonly<{
  runs: number
  medianMs: number
  meanMs: number
  minMs: number
  maxMs: number
  p95Ms: number
  opsPerSec: number
}>

/**
 * An interleaved A/B timing comparison between `before` and `after` run on the same machine: `speedup` is how many
 * times faster `after` ran than `before` (`before.medianMs / after.medianMs`), `ratio` is its inverse, and `deltaMs`
 * is `after.medianMs - before.medianMs`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Comparison = Readonly<{
  before: Stats
  after: Stats
  speedup: number
  ratio: number
  deltaMs: number
}>

/**
 * One timed step of a multi-phase breakdown: its name, its median duration in milliseconds, and its share of the
 * summed phase medians (from 0 to 1).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Phase = Readonly<{
  name: string
  runs: number
  medianMs: number
  share: number
}>

/**
 * A multi-phase timing breakdown across one or more named steps.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Breakdown = Readonly<{
  totalMs: number
  phases: ReadonlyArray<Phase>
}>

/**
 * A named phase to measure inside `phases`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Step = Readonly<{
  name: string
  run: () => unknown
}>

/**
 * Empirical scaling across problem sizes: each size's median time in milliseconds and the log-log growth exponent
 * (ordinary least-squares slope of `log(ms)` over `log(size)`, where ~1 is linear and ~2 is quadratic).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Scaling = Readonly<{
  sizes: ReadonlyArray<readonly [size: number, medianMs: number]>
  exponent: number
}>

/**
 * A named stress flowchart made to exercise a worst-case layout cost.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type StressGraph = Readonly<{
  name: string
  diagram: Diagram
}>

const DEFAULT_RUNS = 20

const summarize = (samples: ReadonlyArray<number>): Stats => {
  const count = samples.length
  if (count === 0) return { runs: 0, medianMs: 0, meanMs: 0, minMs: 0, maxMs: 0, p95Ms: 0, opsPerSec: 0 }
  const sorted = [...samples].sort((a, b) => a - b)
  const middle = Math.floor(count / 2)
  const medianMs = count % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
  let sum = 0
  for (let i = 0; i < count; i++) sum += sorted[i] ?? 0
  const meanMs = sum / count
  const minMs = sorted[0] ?? 0
  const maxMs = sorted[count - 1] ?? 0
  const p95Index = Math.min(count - 1, Math.floor(count * 0.95))
  const p95Ms = sorted[p95Index] ?? maxMs
  const opsPerSec = medianMs > 0 ? 1000 / medianMs : Infinity
  return { runs: count, medianMs, meanMs, minMs, maxMs, p95Ms, opsPerSec }
}

const resolveRuns = (options: MeasureOptions | undefined): Readonly<{ runs: number; warmup: number }> => {
  const runs = Math.max(1, Math.floor(options?.runs ?? DEFAULT_RUNS))
  const warmup = Math.max(0, Math.floor(options?.warmup ?? Math.min(5, runs)))
  return { runs, warmup }
}

/**
 * Measures one synchronous function over `runs` iterations after `warmup` unmeasured calls, returning median, mean,
 * min, max, p95, and throughput.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const measure = (work: () => unknown, options?: MeasureOptions): Stats => {
  const { runs, warmup } = resolveRuns(options)
  for (let i = 0; i < warmup; i++) work()
  const samples: Array<number> = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    work()
    samples.push(performance.now() - start)
  }
  return summarize(samples)
}

/**
 * Compares `before` and `after` in alternating interleaved turns on the same machine, flipping execution order on
 * odd runs to cancel warm-cache bias, and reports speedup and median delta.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const compare = (before: () => unknown, after: () => unknown, options?: MeasureOptions): Comparison => {
  const { runs, warmup } = resolveRuns(options)
  for (let i = 0; i < warmup; i++) {
    before()
    after()
  }
  const beforeSamples: Array<number> = []
  const afterSamples: Array<number> = []
  for (let i = 0; i < runs; i++) {
    if (i % 2 === 0) {
      const t0 = performance.now()
      before()
      const t1 = performance.now()
      after()
      const t2 = performance.now()
      beforeSamples.push(t1 - t0)
      afterSamples.push(t2 - t1)
    } else {
      const t0 = performance.now()
      after()
      const t1 = performance.now()
      before()
      const t2 = performance.now()
      afterSamples.push(t1 - t0)
      beforeSamples.push(t2 - t1)
    }
  }
  const beforeStats = summarize(beforeSamples)
  const afterStats = summarize(afterSamples)
  const ratio = beforeStats.medianMs > 0 ? afterStats.medianMs / beforeStats.medianMs : 1
  const speedup = afterStats.medianMs > 0 ? beforeStats.medianMs / afterStats.medianMs : Infinity
  return {
    before: beforeStats,
    after: afterStats,
    speedup,
    ratio,
    deltaMs: afterStats.medianMs - beforeStats.medianMs
  }
}

/**
 * Measures each named step in sequence across `runs` iterations and reports each phase's median time and share of
 * total time, so hotspots inside a pipeline stand out immediately.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const phases = (steps: ReadonlyArray<Step>, options?: MeasureOptions): Breakdown => {
  const { runs, warmup } = resolveRuns(options)
  for (let i = 0; i < warmup; i++) for (const step of steps) step.run()
  const samples = steps.map((): Array<number> => [])
  for (let i = 0; i < runs; i++) {
    for (let s = 0; s < steps.length; s++) {
      const step = steps[s]
      if (step === undefined) continue
      const t0 = performance.now()
      step.run()
      samples[s]?.push(performance.now() - t0)
    }
  }
  const medians = samples.map((list) => summarize(list).medianMs)
  let totalMs = 0
  for (const value of medians) totalMs += value
  return {
    totalMs,
    phases: steps.map((step, index) => {
      const medianMs = medians[index] ?? 0
      return { name: step.name, runs, medianMs, share: totalMs > 0 ? medianMs / totalMs : 0 }
    })
  }
}

/**
 * Measures `run` across multiple problem sizes `sizes` (interleaved across sizes per iteration) and estimates the
 * empirical log-log scaling exponent to detect accidental quadratic or worse growth.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const scaling = <Input>(
  sizes: ReadonlyArray<number>,
  build: (size: number) => Input,
  run: (input: Input) => unknown,
  options?: MeasureOptions
): Scaling => {
  const { runs, warmup } = resolveRuns(options)
  const built = sizes.map((size) => ({ size, input: build(size) }))
  for (let i = 0; i < warmup; i++) for (const item of built) run(item.input)
  const samples = built.map((): Array<number> => [])
  for (let i = 0; i < runs; i++) {
    for (let k = 0; k < built.length; k++) {
      const item = built[k]
      if (item === undefined) continue
      const t0 = performance.now()
      run(item.input)
      samples[k]?.push(performance.now() - t0)
    }
  }
  const pairs: Array<readonly [number, number]> = built.map((item, index) => [item.size, summarize(samples[index] ?? []).medianMs])
  const positive = pairs.filter(([size, ms]) => size > 0 && ms > 0)
  if (positive.length < 2) return { sizes: pairs, exponent: 0 }
  let meanX = 0
  let meanY = 0
  for (const [size, ms] of positive) {
    meanX += Math.log(size)
    meanY += Math.log(ms)
  }
  meanX /= positive.length
  meanY /= positive.length
  let num = 0
  let den = 0
  for (const [size, ms] of positive) {
    const dx = Math.log(size) - meanX
    const dy = Math.log(ms) - meanY
    num += dx * dy
    den += dx * dx
  }
  return { sizes: pairs, exponent: den > 0 ? num / den : 0 }
}

const seeded = (start: number): (() => number) => {
  let state = start
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
}

/**
 * A deterministic random flowchart of `nodes` nodes and `groups` groups, matching the library's layout benchmark
 * generator (~1.3 edges per node, every fourth labelled, and a third of nodes placed in groups when `groups > 0`).
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const randomGraph = (nodes: number, groups = 0): Diagram => {
  const rand = seeded(7)
  const nodeList = Array.from({ length: nodes }, (_, i) => ({
    id: `n${i}`,
    label: `Node number ${i}`,
    ...(groups > 0 && i % 3 === 0 ? { group: `g${i % groups}` } : {})
  }))
  const edges: Array<Edge> = []
  for (let i = 1; i < nodes; i++) {
    edges.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}`, ...(i % 4 === 0 ? { label: "leads to" } : {}) })
    if (rand() < 0.3) edges.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
  }
  return {
    title: `g${nodes}`,
    nodes: nodeList,
    edges,
    ...(groups > 0 ? { groups: Array.from({ length: groups }, (_, g) => ({ id: `g${g}`, label: `Group ${g}` })) } : {})
  }
}

const makeDiagram = (
  title: string,
  count: number,
  edges: ReadonlyArray<Edge>,
  group?: (i: number) => string | undefined,
  groups?: Diagram["groups"]
): Diagram => ({
  title,
  nodes: Array.from({ length: count }, (_, i) => {
    const home = group?.(i)
    return { id: `n${i}`, label: `Node ${i}`, ...(home === undefined ? {} : { group: home }) }
  }),
  edges,
  ...(groups === undefined ? {} : { groups })
})

/**
 * The five deterministic stress flowcharts designed to hit worst-case layout costs: `dense`, `deep`, `wide`,
 * `nested`, and `labelled`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const stressGraphs = (): ReadonlyArray<StressGraph> => {
  const rand = seeded(11)
  const dense: Array<Edge> = []
  for (let a = 0; a < 40; a++) for (let b = a + 1; b < 40; b++) if (rand() < 0.5) dense.push({ from: `n${a}`, to: `n${b}` })
  const deep: Array<Edge> = []
  for (let i = 1; i < 300; i++) {
    deep.push({ from: `n${i - 1}`, to: `n${i}` })
    if (rand() < 0.4) deep.push({ from: `n${Math.max(0, i - 2 - Math.floor(rand() * 11))}`, to: `n${i}` })
  }
  const wide: Array<Edge> = []
  for (let i = 1; i <= 150; i++) {
    wide.push({ from: "n0", to: `n${i}` }, { from: `n${i}`, to: "n151" })
    if (i > 1 && rand() < 0.3) wide.push({ from: `n${i - 1}`, to: `n${i}` })
  }
  const depth = 12
  const nested: Array<Edge> = []
  const homeOf = (i: number): string | undefined => (i % (depth + 1) === depth ? undefined : `g${i % (depth + 1)}`)
  for (let i = 1; i < 80; i++) {
    nested.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
    if (rand() < 0.5) nested.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
  }
  const labelled: Array<Edge> = []
  for (let i = 1; i < 120; i++) labelled.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}`, label: `step ${i}` })
  return [
    { name: "dense", diagram: makeDiagram("dense", 40, dense) },
    { name: "deep", diagram: makeDiagram("deep", 300, deep) },
    { name: "wide", diagram: makeDiagram("wide", 152, wide) },
    {
      name: "nested",
      diagram: makeDiagram("nested", 80, nested, homeOf, Array.from({ length: depth }, (_, g) => ({
        id: `g${g}`,
        label: `Group ${g}`,
        ...(g === 0 ? {} : { group: `g${g - 1}` })
      })))
    },
    { name: "labelled", diagram: makeDiagram("labelled", 120, labelled) }
  ]
}
