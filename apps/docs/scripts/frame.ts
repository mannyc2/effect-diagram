/**
 * What a frame of the character costs to compute (R-CHAR-41, step 14's frame bench): every frame of every tour, as
 * test/frame.ts computes it, each timed three times and its least kept (a frame's own cost, not the moment another
 * process took the core). Its figures are the median and the 95th percentile frame, each the least of 5 passes after
 * a warm one: what the code costs, with the least of the machine's other work in it. It prints them as one JSON line,
 * which bench/release.ts's `character` stage judges against `character.frame` in bench/budgets.json.
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/frame.ts
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import type * as Performer from "../src/character/Performer.ts"
import { frame, frameTimes, performances } from "../test/frame.ts"

interface Tour {
  readonly perf: Performer.Performance
  readonly times: ReadonlyArray<number>
}

let sink = 0

// pattern-exception: PAT-04 — the timed region: each frame of each tour computed three times between two clock reads, its least kept (bench: no harness code inside a measurement)
const pass = (tours: ReadonlyArray<Tour>): Array<number> => {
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
  return out
}

/** A pass's frame times, least first. */
const sorted = (tours: ReadonlyArray<Tour>): ReadonlyArray<number> => Array.sort(pass(tours), Number.Order)

const at = (xs: ReadonlyArray<number>, q: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))]!

const line = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

const program = Effect.gen(function*() {
  const perfs = yield* performances
  const tours = Array.map(perfs, (perf) => ({ perf, times: frameTimes(perf) }))
  sorted(tours)
  const passes = Array.makeBy(5, () => sorted(tours))
  if (sink <= 0) throw new Error("frame.ts: the frames computed nothing")
  const least = (q: number): number => Number.ReducerMin.combineAll(Array.map(passes, (xs) => at(xs, q)))
  yield* Console.log(
    yield* line({ medianMs: least(0.5), p95Ms: least(0.95), frames: passes[0].length, tours: perfs.length })
  )
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
