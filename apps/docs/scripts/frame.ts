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
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import { frame, frameTimes, performances, type Played } from "../test/frame.ts"

interface Chapter {
  readonly played: Played
  readonly times: ReadonlyArray<number>
}

/** A pass: each frame's least time, and the sum of what the frames computed, so that none is computed for nothing. */
interface Pass {
  readonly times: ReadonlyArray<number>
  readonly sum: number
}

// pattern-exception: PAT-04 — the timed region: each frame of each tour computed three times between two clock reads, its least kept (bench: no harness code inside a measurement)
const pass = Effect.fnUntraced(function*(chapters: ReadonlyArray<Chapter>) {
  const out: Array<number> = []
  let sum = 0
  for (const { played, times } of chapters) {
    for (const t of times) {
      let best = Infinity
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now()
        sum += yield* frame(played, t)
        best = Math.min(best, performance.now() - t0)
      }
      out.push(best)
    }
  }
  return { times: out, sum }
})

/** A pass, its frame times least first. */
const sorted = (chapters: ReadonlyArray<Chapter>) =>
  Effect.map(pass(chapters), ({ sum, times }): Pass => ({ times: Array.sort(times, Number.Order), sum }))

const at = (xs: ReadonlyArray<number>, q: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))]!

const line = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

const program = Effect.gen(function*() {
  const played = yield* performances
  const chapters = Array.map(played, (p) => ({ played: p, times: frameTimes(p) }))
  const warm = yield* sorted(chapters)
  const passes = yield* Effect.forEach(Array.range(1, 5), () => sorted(chapters), { concurrency: 1 })
  if (warm.sum + Number.sumAll(Array.map(passes, (p) => p.sum)) <= 0) {
    return yield* Effect.die(new Error("frame.ts: the frames computed nothing"))
  }
  const least = (q: number): number => Number.ReducerMin.combineAll(Array.map(passes, (p) => at(p.times, q)))
  const tours = new Set(Array.map(played, (p) => p.tour)).size
  yield* Console.log(
    yield* line({ medianMs: least(0.5), p95Ms: least(0.95), frames: passes[0]?.times.length ?? 0, tours })
  )
})

program.pipe(Effect.provide(Layer.mergeAll(BunServices.layer, Text.layerBuiltin)), BunRuntime.runMain)
