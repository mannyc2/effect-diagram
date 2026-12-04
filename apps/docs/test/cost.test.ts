/**
 * What a frame of the character costs (R-CHAR-41, step 14's frame bench). Every tour plays on its page's test
 * layout, and each frame at 60 fps is computed as the overlay's painter computes it: the marks at that time, each
 * element's path data and opacity, and the page's touches due (the DOM writes themselves are the browser's, measured
 * by the trace in NOTES.md), each frame timed three times and its least kept. Over every frame of every tour, the
 * median and the 95th percentile frame, each the least of 5 passes after a warm one, pass at most `ratio` times
 * their quiet figures in bench/budgets.json `character.frame`, first measured by this test on the shared Mac.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import * as Character from "../src/character/pages.ts"
import * as Performer from "../src/character/Performer.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { appDir } from "../src/files.ts"
import { perform, tourPages } from "./tourPages.ts"

interface Row {
  readonly quietMs: number
  readonly p95QuietMs: number
  readonly ratio: number
}
const budgets = JSON.parse(readFileSync(join(appDir, "../../bench/budgets.json"), "utf8")) as {
  readonly character?: { readonly frame?: Row }
}

const pages = await tourPages()
const perfs = pages.flatMap((p) => {
  const cast = Character.castOf(p.facts)
  return cast === undefined ? [] : cast.tours.map((t) => perform(p.facts, cast, t).perf)
})

let sink = 0
/** One frame as the painter computes it, before it writes. */
const frame = (perf: Performer.Performance, t: number): void => {
  for (const m of Performer.marksAt(perf, t)) {
    sink += Shapes.drawnD(m).length + String(Math.round((m.paint?.opacity ?? 1) * 100) / 100).length
  }
  sink += Performer.touchesAt(perf, t).length
}

const pass = (): Array<number> => {
  const times: Array<number> = []
  for (const perf of perfs) {
    for (let t = 0; t <= perf.duration; t += 1000 / 60) {
      // Each frame three times, its least kept: a frame's own cost, not the moment another process took the core.
      let best = Infinity
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now()
        frame(perf, t)
        best = Math.min(best, performance.now() - t0)
      }
      times.push(best)
    }
  }
  return times.sort((a, b) => a - b)
}
const at = (xs: ReadonlyArray<number>, q: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))]!

it("costs at most twice its quiet figure a frame", () => {
  pass()
  // The least of 5 passes for each figure: what the code costs, with the least of the shared Mac's other work in it.
  const passes = Array.from({ length: 5 }, pass)
  const median = Math.min(...passes.map((xs) => at(xs, 0.5)))
  const p95 = Math.min(...passes.map((xs) => at(xs, 0.95)))
  console.log(
    `character frame: median ${median.toFixed(4)} ms, p95 ${p95.toFixed(4)} ms, over ${
      passes[0]!.length
    } frames of ${perfs.length} tours`
  )
  expect(sink).toBeGreaterThan(0)
  const row = budgets.character?.frame
  expect(row, "bench/budgets.json has no character.frame row").toBeDefined()
  expect(median, `the median frame against ${row!.ratio} x ${row!.quietMs} ms`).toBeLessThanOrEqual(
    row!.ratio * row!.quietMs
  )
  expect(p95, `the 95th percentile frame against ${row!.ratio} x ${row!.p95QuietMs} ms`).toBeLessThanOrEqual(
    row!.ratio * row!.p95QuietMs
  )
})
