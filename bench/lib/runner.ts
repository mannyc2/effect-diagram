/**
 * One in-process probe measure, in a process of its own (measure.ts spawns one per measure, so no measure's
 * garbage, JIT state or loaded modules are in another's numbers, as today's bench/run.ts ran heap.ts on its own):
 *
 *   bun [--conditions=<source>] lib/runner.ts <spec.json>
 *   node [--conditions=<source>] [--expose-gc] lib/runner.ts <spec.json>     (hot rows on node, allocation)
 *
 * spec: { measure: "layout" | "drag" | "heap" | "elements" | "typeDraw" | "hot" | "motion", probe, run (lib/context.ts RunSpec),
 * fixtures (dir), quick, out, op? (hot), types? (typeDraw filter), warm? (typeDraw warm rule) }. Writes one JSON
 * result to `out`. The timing loops are today's bench's, ported from research/baseline/lib/runner.ts:
 * layout = bench/run.ts `inTurn` (warm min(10, runs) calls, then `runs` timed, median with the two middles averaged),
 * on one prepared graph and fresh, then with `alloc` (node) the bytes one layout of a fresh graph allocates;
 * drag = bench/drag.ts `time()` (upper median), then s1's p95.ts percentiles;
 * heap = bench/heap.ts `held()`; elements = bench/ui/elements.ts's counting and totals; typeDraw = the first call,
 * the early calls (the quick probe's 7 after 2 warm), the baseline's 30 after 5 warm, and the warm rule (2,000 after
 * 200); hot = r5's prof/hot.ts (median of `runs` after `warm`, fresh inputs made before timing where r5 says so);
 * motion = s4's morph-bench.ts (research/spikes/s4-charts-morph) on flowchart morphs: the fixture re-formed and
 * edited, and graphs.json's 20-node graph re-formed (73 marks or so, the size of s4's chart morphs); and, once pie
 * and xychart are exported, s4's first chart morph: xychart-docs #0's bars to a pie of the same rows at 768 px.
 *
 * Plain, end to end: the process is the measurement. Fresh first calls, the heap, allocation and GC see everything it
 * runs, so it loads no Effect and no harness code; each measure is a module of lib/runner/.
 */
// pattern-exception: PAT-04 — the whole process is the in-process measures' timed region: fresh first calls, heap, allocation and GC see everything it runs (bench: measure.ts layout, drag, typeDraw, elements, heap, hot and motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/prefer-effect-string */
import { makeContext } from "./context.ts"
import { measureDrag } from "./runner/drag.ts"
import { measureElements } from "./runner/elements.ts"
import { measureHeap } from "./runner/heap.ts"
import { measureHot } from "./runner/hot.ts"
import { measureLayout } from "./runner/layout.ts"
import { measureMotion } from "./runner/motion.ts"
import { fixturesIn, isUnsupported, readSpec, type Run, why, write } from "./runner/run.ts"
import { measureTypeDraw } from "./runner/type-draw.ts"

const measures = {
  layout: measureLayout,
  drag: measureDrag,
  heap: measureHeap,
  elements: measureElements,
  typeDraw: measureTypeDraw,
  hot: measureHot,
  motion: measureMotion
} as const

const spec = readSpec(process.argv[2]!)
const ctx = makeContext(spec.run)
const run: Run = { spec, ctx, fixture: fixturesIn(spec.fixtures) }
try {
  const result = await measures[spec.measure](run)
  write(spec.out, { measure: spec.measure, runtime: spec.run.runtime, from: spec.run.from, ...result })
  process.exit(0)
} catch (error) {
  if (isUnsupported(error)) {
    write(spec.out, {
      measure: spec.measure,
      runtime: spec.run.runtime,
      from: spec.run.from,
      status: "unsupported",
      reason: why(error)
    })
    process.exit(0)
  }
  write(spec.out, {
    measure: spec.measure,
    status: "failed",
    error: String((error as Error)?.stack ?? error).slice(0, 4000)
  })
  process.exit(1)
}
