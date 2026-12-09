/**
 * What every runner measure shares: the spec measure.ts wrote, the fixtures and the corpus read plainly, the timing
 * loops of today's bench, and r5's allocation reading. Plain, as lib/runner.ts is: it runs inside the process the
 * measures time and weigh.
 */
// pattern-exception: PAT-04 — the runner's spec, readers and timing loops, inside the process it measures (bench: measure.ts layout, drag, typeDraw, elements, heap, hot and motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-json, effecttsgo/async-function, effecttsgo/new-promise, effecttsgo/global-timers, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-number, effecttsgo/prefer-effect-string */
import * as fs from "node:fs"
import * as path from "node:path"
import type { Context, Corpus, Graph, HotOp } from "../../probe.ts"
import type { RunSpec } from "../context.ts"

export interface Spec {
  readonly measure: "layout" | "drag" | "heap" | "elements" | "typeDraw" | "hot" | "motion"
  readonly probe: string
  readonly run: RunSpec
  readonly fixtures: string
  readonly quick: boolean
  readonly out: string
  /** hot: which of r5's paths. */
  readonly op?: HotName
  /** hot and layout: also the bytes one op allocates (node with --expose-gc). */
  readonly alloc?: boolean
  /** typeDraw: only these types (today's names); absent, all 33. */
  readonly types?: ReadonlyArray<string>
  /** typeDraw: run the warm rule (2,000 calls after 200); default true unless quick. */
  readonly warm?: boolean
}

export type HotName = "check" | "draw" | "paint" | "textWraps" | "boardFirstHtml" | "parse"

/** One runner process: its spec, the probe's Context, and the fixture files it reads. */
export interface Run {
  readonly spec: Spec
  readonly ctx: Context
  /** A fixture file of the spec's folder, parsed. */
  readonly fixture: (name: string) => any
}

/** An Error a probe throws when the modules a measure needs do not exist yet. */
export const isUnsupported = (error: unknown): error is Error => error instanceof Error && error.name === "Unsupported"
export const why = (error: unknown): string => String((error as Error)?.message ?? error).slice(0, 500)

/** The spec measure.ts wrote to `file`. */
export const readSpec = (file: string): Spec => JSON.parse(fs.readFileSync(file, "utf8"))

/** The fixture files of `dir`, read when a measure asks for one. */
export const fixturesIn = (dir: string) => (name: string): any =>
  JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"))

/** One JSON result, written where the spec says. */
export const write = (out: string, result: unknown): void =>
  fs.writeFileSync(out, `${JSON.stringify(result, null, 1)}\n`)

/** The worktree root of the bench itself: the corpus is the bench's, read from its own checkout. */
const ROOT = path.resolve(import.meta.dirname, "../../..")

/**
 * The documented Mermaid corpus, `packages/effect-diagram/test/corpus/*-docs.json` by name, read plainly
 * (lib/corpus.ts reads it with Effect, which this process must not load).
 */
export const loadCorpus = (dir = path.join(ROOT, "packages/effect-diagram/test/corpus")): Corpus => {
  const files: Record<string, ReadonlyArray<string>> = {}
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith("-docs.json")).sort()) {
    files[file] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as ReadonlyArray<string>
  }
  return { files }
}

/** A random graph of graphs.json: the layout measure's sizes. */
export type RandomGraph = { readonly nodes: number; readonly groups: number; readonly diagram: Graph }

/** bench/run.ts `inTurn` for one function: warm min(10, runs) calls, then `runs` timed calls. */
export const inTurn = (runs: number, fn: () => unknown): Array<number> => {
  for (let warm = 0; warm < Math.min(10, runs); warm++) fn()
  const times: Array<number> = []
  for (let run = 0; run < runs; run++) {
    const started = performance.now()
    fn()
    times.push(performance.now() - started)
  }
  return times
}

/** bench/run.ts `inTurn` on fresh inputs: each call (warm ones too) gets its own thunk, prepared before timing. */
export const inTurnFresh = (runs: number, prepare: () => () => unknown): Array<number> => {
  const warm = Math.min(10, runs)
  const thunks = Array.from({ length: warm + runs }, prepare)
  for (let at = 0; at < warm; at++) thunks[at]!()
  const times: Array<number> = []
  for (let at = warm; at < warm + runs; at++) {
    const started = performance.now()
    thunks[at]!()
    times.push(performance.now() - started)
  }
  return times
}

export const timedLoad = async <A>(load: () => Promise<A>): Promise<{ value: A; ms: number }> => {
  const started = performance.now()
  const value = await load()
  return { value, ms: performance.now() - started }
}

/** r5's allocation reading: heapUsed across a window of ops in which no GC ran (node, --expose-gc). */
export const allocated = async (op: HotOp, fresh: boolean): Promise<{ bytesPerOp: number; ops: number } | string> => {
  const gc = (globalThis as { gc?: () => void }).gc
  if (gc === undefined || typeof (globalThis as { Bun?: unknown }).Bun !== "undefined") return "needs node --expose-gc"
  const { PerformanceObserver } = await import("node:perf_hooks")
  const seen: Array<{ startTime: number }> = []
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) seen.push(entry)
  })
  observer.observe({ entryTypes: ["gc"] })
  let ops = 32
  for (let attempt = 0; attempt < 8; attempt++) {
    const inputs = Array.from({ length: ops }, () => (fresh ? op.input() : undefined))
    const same = fresh ? undefined : op.input()
    gc()
    gc()
    await new Promise((resolve) => setTimeout(resolve, 20))
    seen.length = 0
    const startedAt = performance.now()
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < ops; i++) op.run(fresh ? inputs[i] : same)
    const after = process.memoryUsage().heapUsed
    const endedAt = performance.now()
    await new Promise((resolve) => setTimeout(resolve, 50))
    const gcs = seen.filter((entry) => entry.startTime >= startedAt && entry.startTime <= endedAt).length
    if (gcs === 0 && after > before) {
      observer.disconnect()
      return { bytesPerOp: Math.round((after - before) / ops), ops }
    }
    ops = Math.max(1, Math.floor(ops / 4))
  }
  observer.disconnect()
  return "a GC ran in every window"
}
