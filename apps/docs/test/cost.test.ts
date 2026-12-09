/**
 * The character's frame bench without its clock (R-CHAR-41): every tour of every page with a tour file performs on
 * its page's test layout, and every frame of each, 1/60 s apart, computes as the overlay's painter computes it
 * (test/frame.ts). What a frame costs is timed by scripts/frame.ts in bench/release.ts's `character` stage and judged
 * against `character.frame` in bench/budgets.json: a time is judged in the release run, as every time row is, not in
 * `bun run ready`, whose tests share the machine with whatever else runs.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { frame, frameTimes, performances } from "./frame.ts"

layer(BunServices.layer)((it) => {
  it.effect("performs every tour, and every frame of each computes", () =>
    Effect.gen(function*() {
      const perfs = yield* performances
      expect(perfs.length).toBeGreaterThan(0)
      for (const perf of perfs) {
        const times = frameTimes(perf)
        expect(times.length).toBeGreaterThan(0)
        expect(Number.sumAll(Array.map(times, (t) => frame(perf, t)))).toBeGreaterThan(0)
      }
    }))
})
