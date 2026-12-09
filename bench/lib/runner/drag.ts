/**
 * drag: bench/drag.ts `time()` (upper median of the press, each move, and each move with its preview), then s1's
 * p95.ts percentiles. Plain: it runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the drag measure's press and move loops, inside the runner's measured process (bench: measure.ts drag; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-number */
import type { Graph } from "../../probe.ts"
import { probeOf } from "../context.ts"
import { percentiles as pct, spread, upperMedian } from "../stats.ts"
import { type Run, timedLoad } from "./run.ts"

/** The drag percentiles' plan: s1's ab-drag (200 presses, 20 runs of the fixture's 40 moves). */
const P95 = { presses: 200, runs: 20, warm: 10 }
const QUICK_P95 = { presses: 50, runs: 5, warm: 5 }

export const measureDrag = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  if (probe.drag === undefined) return { status: "unsupported" }
  const drag = fixture("drag.json")
  const RUNS: number = spec.quick ? 3 : drag.runs
  const MOVES: number = drag.moves
  const { value: make, ms: loadMs } = await timedLoad(() => probe.drag!(ctx))
  const rows = (drag.presses as ReadonlyArray<{ name: string; part: any; by: { x: number; y: number } }>).map(
    ({ name, part, by }) => {
      const subject = make(drag.diagram as Graph, part)
      const from = subject.from
      subject.press()
      const starts: Array<number> = []
      const steps: Array<number> = []
      const frames: Array<number> = []
      let candidates = 0
      for (let run = 0; run < RUNS; run++) {
        const begun = performance.now()
        const held = subject.press()
        starts.push(performance.now() - begun)
        candidates = subject.candidates(held)
      }
      const prepared: Array<number> = []
      if (subject.prepared !== undefined) {
        for (let run = 0; run < RUNS; run++) {
          const pressNow = subject.prepared()
          const begun = performance.now()
          pressNow()
          prepared.push(performance.now() - begun)
        }
      }
      for (let run = 0; run < RUNS; run++) {
        let held = subject.press()
        for (let index = 1; index <= MOVES; index++) {
          const pointer = { x: from.x + by.x * (index / MOVES), y: from.y + by.y * (index / MOVES) }
          const moved0 = performance.now()
          const moved = subject.move(held, pointer)
          const moved1 = performance.now()
          subject.preview?.(moved)
          const moved2 = performance.now()
          steps.push(moved1 - moved0)
          frames.push(moved2 - moved0)
          held = subject.next(moved)
        }
      }
      // s1's p95.ts: warm presses, then `presses` fresh starts timed, then `runs` drags of the fixture's moves.
      const plan = spec.quick ? QUICK_P95 : P95
      for (let i = 0; i < plan.warm; i++) subject.press()
      const p95Starts: Array<number> = []
      for (let i = 0; i < plan.presses; i++) {
        const begun = performance.now()
        subject.press()
        p95Starts.push(performance.now() - begun)
      }
      const p95Steps: Array<number> = []
      const p95Frames: Array<number> = []
      for (let run = 0; run < plan.runs; run++) {
        let held = subject.press()
        for (let index = 1; index <= MOVES; index++) {
          const pointer = { x: from.x + by.x * (index / MOVES), y: from.y + by.y * (index / MOVES) }
          const t0 = performance.now()
          const moved = subject.move(held, pointer)
          const t1 = performance.now()
          subject.preview?.(moved)
          const t2 = performance.now()
          p95Steps.push(t1 - t0)
          p95Frames.push(t2 - t0)
          held = subject.next(moved)
        }
      }
      return {
        input: name,
        candidates,
        runs: RUNS,
        moves: MOVES,
        startMs: upperMedian(starts),
        preparedMs: prepared.length === 0 ? null : upperMedian(prepared),
        stepMs: upperMedian(steps),
        frameMs: subject.preview === undefined ? null : upperMedian(frames),
        worstFrameMs: subject.preview === undefined ? null : Math.max(...frames),
        spread: { startMs: spread(starts), stepMs: spread(steps) },
        p95: {
          presses: plan.presses,
          runs: plan.runs,
          startMs: pct(p95Starts),
          stepMs: pct(p95Steps),
          frameMs: subject.preview === undefined ? null : pct(p95Frames)
        }
      }
    }
  )
  return { status: "ok", loadMs, rows, note: probe.notes?.drag }
}
