/**
 * hot: r5's prof/hot.ts, one path a process (median of `runs` after `warm`, fresh inputs made before timing where r5
 * says so), and with `alloc` (node) the bytes one op allocates. Plain: it runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the hot measure's warm and timed ops, inside the runner's measured process (bench: measure.ts hot; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array */
import type { Graph, HotOp, Wraps } from "../../probe.ts"
import { probeOf } from "../context.ts"
import { spread, upperMedian } from "../stats.ts"
import { allocated, type HotName, loadCorpus, type Run, timedLoad } from "./run.ts"

/** r5's runs and warm per path, and whether each op reads a fresh input (BUDGETS `hot.*.probe`). */
const HOT: Readonly<
  Record<HotName, { readonly runs: number; readonly warm: number; readonly fresh: boolean; readonly r5: string }>
> = {
  check: { runs: 15, warm: 3, fresh: true, r5: "check --fresh" },
  draw: { runs: 12, warm: 3, fresh: true, r5: "draw --fresh" },
  paint: { runs: 15, warm: 3, fresh: false, r5: "paint" },
  textWraps: { runs: 30, warm: 5, fresh: false, r5: "label-cold" },
  boardFirstHtml: { runs: 20, warm: 5, fresh: true, r5: "ssr-200 --fresh" },
  parse: { runs: 15, warm: 3, fresh: false, r5: "parse" }
}

export const measureHot = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  const name = spec.op
  if (name === undefined || !(name in HOT)) return { status: "failed", error: `no hot path named ${String(name)}` }
  if (probe.hot === undefined) return { status: "unsupported" }
  const plan = HOT[name]
  const { value: hot, ms: loadMs } = await timedLoad(() => probe.hot!(ctx))
  const make = hot[name] as ((input: any) => HotOp | Promise<HotOp>) | undefined
  if (make === undefined) return { status: "unsupported", reason: `the probe has no hot.${name}` }
  const setup0 = performance.now()
  const input = name === "boardFirstHtml"
    ? (fixture("graphs.json").random as ReadonlyArray<{ nodes: number; diagram: Graph }>).find((g) => g.nodes === 200)!
      .diagram
    : name === "textWraps"
    ? (fixture("wraps.json") as Wraps)
    : loadCorpus()
  const op = await make(input)
  const runs = spec.quick ? Math.max(3, Math.ceil(plan.runs / 3)) : plan.runs
  const total = plan.warm + runs
  const same = op.input()
  const inputs = plan.fresh ? Array.from({ length: total }, () => op.input()) : []
  const setupMs = performance.now() - setup0
  for (let i = 0; i < plan.warm; i++) op.run(plan.fresh ? inputs[i] : same)
  const times: Array<number> = []
  for (let i = plan.warm; i < total; i++) {
    const input = plan.fresh ? inputs[i] : same
    const started = performance.now()
    op.run(input)
    times.push(performance.now() - started)
  }
  inputs.length = 0
  return {
    status: "ok",
    op: name,
    r5: plan.r5,
    fresh: plan.fresh,
    loadMs,
    setupMs,
    items: op.items ?? null,
    runs,
    warm: plan.warm,
    // r5's quantile(sorted, 0.5): the upper middle for an even count, as BUDGETS `hot.*.today` were read.
    medianMs: upperMedian(times),
    spreadMs: spread(times),
    ...(spec.alloc ? { alloc: await allocated(op, plan.fresh) } : {}),
    note: probe.notes?.hot
  }
}
