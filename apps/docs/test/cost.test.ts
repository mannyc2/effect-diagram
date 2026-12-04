/**
 * The character's frame bench without its clock (R-CHAR-41): every tour of every page with a tour file performs on
 * its page's test layout, and every frame of each, 1/60 s apart, computes as the overlay's painter computes it
 * (test/frame.ts). What a frame costs is timed by scripts/frame.ts in bench/release.ts's `character` stage and judged
 * against `character.frame` in bench/budgets.json: a time is judged in the release run, as every time row is, not in
 * `bun run ready`, whose tests share the machine with whatever else runs.
 */
import { expect, it } from "vitest"
import { frame, frameTimes, performances } from "./frame.ts"

it("performs every tour, and every frame of each computes", async () => {
  const perfs = await performances()
  expect(perfs.length).toBeGreaterThan(0)
  for (const perf of perfs) {
    const times = frameTimes(perf)
    expect(times.length).toBeGreaterThan(0)
    expect(times.reduce((sink, t) => sink + frame(perf, t), 0)).toBeGreaterThan(0)
  }
})
