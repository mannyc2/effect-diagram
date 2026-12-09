/**
 * typeDraw: per type, the first call, the early calls (the quick probe's 7 after 2 warm), the baseline's 30 after 5
 * warm, and the warm rule (2,000 after 200). Plain: the first call is fresh only in a process that ran nothing else.
 */
// pattern-exception: PAT-04 — the typeDraw measure's first and timed calls, inside the runner's measured process (bench: measure.ts typeDraw; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string */
import { probeOf } from "../context.ts"
import { median, spread } from "../stats.ts"
import { isUnsupported, type Run, timedLoad, why } from "./run.ts"

const TYPE_RUNS = { warm: 5, runs: 30 }
const QUICK_TYPE_RUNS = { warm: 2, runs: 7 }

export const measureTypeDraw = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  if (probe.typeDraw === undefined) return { status: "unsupported" }
  const types = fixture("types.json")
  const plan = spec.quick ? QUICK_TYPE_RUNS : TYPE_RUNS
  const warmRule = spec.warm ?? !spec.quick
  const { value: make, ms: loadMs } = await timedLoad(() => probe.typeDraw!(ctx))
  const wanted = (types.types as ReadonlyArray<any>).filter((type) =>
    spec.types === undefined || spec.types.includes(type.name)
  )
  const rows = wanted.map((type) => {
    const row = {
      type: type.name,
      module: type.module,
      fixture: `${type.fixture.file}#${type.fixture.index}`,
      lines: type.fixture.lines
    }
    try {
      const fn = make(type.name, type.fixture.mermaid)
      const first0 = performance.now()
      const svg = fn()
      const firstMs = performance.now() - first0
      if (typeof svg !== "string" || !svg.trimStart().startsWith("<svg")) {
        throw new Error("the draw returned no SVG string")
      }
      // Calls 2 to 36, each timed: the quick probe's early calls are 4 to 10 (2 warm, 7 timed after the first),
      // the baseline's median is 7 to 36 (5 warm, 30 timed after the first). Quick runs stop after the early calls.
      const calls: Array<number> = []
      const last = spec.quick ? 1 + QUICK_TYPE_RUNS.warm + QUICK_TYPE_RUNS.runs : 1 + TYPE_RUNS.warm + TYPE_RUNS.runs
      for (let call = 2; call <= last; call++) {
        const started = performance.now()
        fn()
        calls.push(performance.now() - started)
      }
      const early = calls.slice(QUICK_TYPE_RUNS.warm, QUICK_TYPE_RUNS.warm + QUICK_TYPE_RUNS.runs)
      const times = spec.quick ? early : calls.slice(TYPE_RUNS.warm, TYPE_RUNS.warm + TYPE_RUNS.runs)
      let warmMs: number | null = null
      if (warmRule) {
        for (let w = 0; w < 200; w++) fn()
        const warm: Array<number> = []
        for (let run = 0; run < 2000; run++) {
          const started = performance.now()
          fn()
          warm.push(performance.now() - started)
        }
        warmMs = median(warm)
      }
      return {
        ...row,
        status: "ok",
        svgBytes: Buffer.byteLength(svg),
        firstMs,
        earlyMs: median(early),
        runs: plan.runs,
        medianMs: median(times),
        spreadMs: spread(times),
        warmMs
      }
    } catch (error) {
      return { ...row, status: isUnsupported(error) ? "unsupported" : "failed", error: why(error) }
    }
  })
  return {
    status: rows.length > 0 && rows.every((r: any) => r.status === "unsupported") ? "unsupported" : "ok",
    loadMs,
    warm: plan.warm,
    warmRule: warmRule ? "median of 2,000 calls after 200 warm" : null,
    rows,
    note: probe.notes?.typeDraw
  }
}
