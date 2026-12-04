/**
 * What a frame of the character costs to compute (R-CHAR-41, step 14's frame bench): every frame of every tour, as
 * test/frame.ts computes it, each timed three times and its least kept (a frame's own cost, not the moment another
 * process took the core). Its figures are the median and the 95th percentile frame, each the least of 5 passes after
 * a warm one: what the code costs, with the least of the machine's other work in it. It prints them as one JSON line,
 * which bench/release.ts's `character` stage judges against `character.frame` in bench/budgets.json.
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/frame.ts
 */
import { frame, frameTimes, performances } from "../test/frame.ts"

const perfs = await performances()
const tours = perfs.map((perf) => ({ perf, times: frameTimes(perf) }))
let sink = 0

const pass = (): Array<number> => {
  const out: Array<number> = []
  for (const { perf, times } of tours) {
    for (const t of times) {
      let best = Infinity
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now()
        sink += frame(perf, t)
        best = Math.min(best, performance.now() - t0)
      }
      out.push(best)
    }
  }
  return out.sort((a, b) => a - b)
}
const at = (xs: ReadonlyArray<number>, q: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))]!

pass()
const passes = Array.from({ length: 5 }, pass)
if (sink <= 0) throw new Error("frame.ts: the frames computed nothing")
console.log(JSON.stringify({
  medianMs: Math.min(...passes.map((xs) => at(xs, 0.5))),
  p95Ms: Math.min(...passes.map((xs) => at(xs, 0.95))),
  frames: passes[0]!.length,
  tours: perfs.length
}))
