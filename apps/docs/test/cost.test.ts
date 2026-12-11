/**
 * The character's frame bench without its clock (R-CHAR-41): every tour of every page with a tour file plays on its
 * page's test layout, chapter by chapter, and every frame of each, 1/60 s apart, computes as the overlay's painter
 * computes it (test/frame.ts). What a frame costs is timed by scripts/frame.ts in bench/release.ts's `character` stage
 * and judged against `character.frame` in bench/budgets.json: a time is judged in the release run, as every time row
 * is, not in `bun run ready`, whose tests share the machine with whatever else runs.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { expect, layer } from "@effect/vitest"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import { frame, frameTimes, performances } from "./frame.ts"

layer(Layer.mergeAll(BunServices.layer, Text.layerBuiltin))((it) => {
  it.effect("plays every tour, and every frame of each computes", () =>
    Effect.gen(function*() {
      const played = yield* performances
      expect(played.length).toBeGreaterThan(0)
      for (const p of played) {
        const times = frameTimes(p)
        expect(times.length).toBeGreaterThan(0)
        const sums = yield* Effect.forEach(times, (t) => frame(p, t), { concurrency: 1 })
        expect(Number.sumAll(sums)).toBeGreaterThan(0)
        expect(Array.every(sums, (n) => n > 0)).toBe(true)
      }
    }))
})
