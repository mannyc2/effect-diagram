/**
 * Taking turns: how long each target of a clip, and each clip of a `stagger`, waits. A target's wait is read off its fade
 * of a second (at `t` ms it shows by `(t − wait) / 1000`), a clip's off `Motion.windows`.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { box, middleOf, opacityOf, rounded, uneven } from "./boxes.ts"

const ids = ["a", "b", "c", "d", "e"]
/** Five boxes in a row. */
const five = Scene.overlay(Scene.empty(400, 200), Array.map(ids, (id, i) => box(id, 70 * i, 30, 40, 20)))
const on = (scene: Scene.Scene, clip: Motion.Clip) => Motion.add(Motion.add(Motion.empty, Motion.show(scene)), clip)

/** How long each of the first `n` of the five waits, and how long it all takes. */
const waits = (n: number, stagger: Parameters<typeof Motion.reveal>[1]["stagger"]) => {
  const targets = Array.take(ids, n)
  const tl = on(five, Motion.reveal(targets, { duration: 1000, preset: "fade", stagger }))
  const at = tl.sample(900)
  return { each: Array.map(targets, (id) => rounded(900 - 1000 * (opacityOf(at, id) ?? NaN))), all: tl.durationMs }
}

describe("targets take turns", () => {
  type Order = Exclude<Motion.Stagger, number>["from"]
  const cases: ReadonlyArray<readonly [from: Order, n: number, each: ReadonlyArray<number>]> = [
    [undefined, 4, [0, 100, 200, 300]],
    ["first", 4, [0, 100, 200, 300]],
    ["last", 4, [300, 200, 100, 0]],
    // Five have one in the middle; four have two, which go at once.
    ["center", 5, [200, 100, 0, 100, 200]],
    ["center", 4, [100, 0, 0, 100]],
    ["edges", 5, [0, 100, 200, 100, 0]],
    ["edges", 4, [0, 100, 100, 0]],
    ["last", 1, [0]],
    ["center", 2, [0, 0]]
  ]
  for (const [from, n, each] of cases) {
    it(`${n} of them from ${from ?? "the first, unless told"}, and the clip lasts until the last is there`, () => {
      expect(waits(n, { each: 100, from })).toEqual({ each, all: 1000 + Number.ReducerMax.combineAll(each) })
    })
  }

  it("a time apart, or a share of the clip's own length", () => {
    expect(waits(3, 100).each).toEqual([0, 100, 200])
    expect(waits(3, "0.05 seconds").each).toEqual([0, 50, 100])
    expect(waits(3, { lagRatio: 0.3 }).each).toEqual([0, 300, 600])
    // None waits less than not at all.
    expect(waits(3, { lagRatio: -1 })).toEqual({ each: [0, 0, 0], all: 1000 })
    expect(waits(3, 0)).toEqual({ each: [0, 0, 0], all: 1000 })
  })

  it("closer together where the curve is slow, the first and the last where they were", () => {
    // Squared, of the whole wait of 400 ms: 0, 1/16, 4/16, 9/16 and all of it.
    const squared = Curve.custom((x) => x * x)
    expect(waits(5, { each: 100, curve: squared }).each).toEqual([0, 25, 100, 225, 400])
    expect(waits(5, { each: 100, from: "last", curve: squared }).each).toEqual([400, 225, 100, 25, 0])
    // A curve under 0 has nobody start before the clip.
    expect(waits(3, { each: 100, curve: Curve.custom((x) => (x < 1 ? -1 : 1)) }).each).toEqual([0, 0, 200])
  })

  it("on their way out, and moved, as on their way in", () => {
    const out = on(five, Motion.hide(ids, { duration: 1000, preset: "fade", stagger: { each: 100, from: "last" } }))
    expect(Array.map(ids, (id) => rounded(900 - 1000 * (1 - (opacityOf(out.sample(900), id) ?? NaN))))).toEqual([
      400,
      300,
      200,
      100,
      0
    ])
    const moved = on(
      uneven,
      Motion.animate(["a", "b", "c"], [{ pose: { y: 100 } }], {
        duration: 1000,
        curve: "linear",
        stagger: { each: 200, from: "last" }
      })
    )
    // At 500 ms the last is half way, the one before it 0.3 and the first 0.1.
    expect(Array.map(["a", "b", "c"], (id) => middleOf(moved.sample(500), id))).toEqual([[30, 50], [130, 115], [
      265,
      105
    ]])
    expect(moved.durationMs).toBe(1400)
  })
})

describe("a shuffled turn", () => {
  const order = (seed: number | undefined, n = 5) => waits(n, { each: 100, from: "random", seed }).each

  it("is each place once, the same for a seed, and other seeds have others", () => {
    const seeds = Array.makeBy(20, (i) => i)
    for (const seed of seeds) {
      expect(Array.sort(order(seed), Number.Order)).toEqual([0, 100, 200, 300, 400])
      expect(order(seed)).toEqual(order(seed))
    }
    // Of 120 orders 20 seeds draw many.
    expect(Array.dedupe(Array.map(seeds, (s) => Array.join(Array.map(order(s), globalThis.String), " "))).length)
      .toBeGreaterThan(12)
    expect(order(undefined)).toEqual(order(0))
  })

  it("favours nobody: over many seeds each of three goes first about as often, and each order comes up", () => {
    const firsts = [0, 0, 0]
    const orders = new Set<string>()
    for (let seed = 0; seed < 300; seed++) {
      const turns = order(seed, 3)
      const first = turns.indexOf(0)
      firsts[first] = (firsts[first] ?? 0) + 1
      orders.add(Array.join(Array.map(turns, globalThis.String), " "))
    }
    // 100 each; a fair draw is within 30 of it but once in some thousands.
    for (const n of firsts) expect(Math.abs(n - 100)).toBeLessThan(30)
    expect(orders.size).toBe(6)
  })
})

describe("clips take turns", () => {
  const clips = [Motion.hold(100), Motion.hold(300), Motion.hold(200)]
  const starts = (options: Motion.StaggerOptions, list = clips) =>
    Array.map(Motion.windows(on(uneven, Motion.stagger(list, options))), (w) => [w.start, w.end])

  it("a time apart, each for its own length, until the last to end is over", () => {
    expect(starts({ each: 50 })).toEqual([[0, 0], [0, 100], [50, 350], [100, 300]])
    expect(on(uneven, Motion.stagger(clips, { each: 50 })).durationMs).toBe(350)
    expect(Motion.stagger(clips, { each: 50 }).durationMs).toBe(350)
    expect(starts({ each: "0.05 seconds", from: "last" })).toEqual([[0, 0], [100, 200], [50, 350], [0, 200]])
  })

  it("or a share of their length on the whole: they last 200 ms at the mean", () => {
    expect(starts({ lagRatio: 0.5 })).toEqual([[0, 0], [0, 100], [100, 400], [200, 400]])
    expect(starts({ lagRatio: 0.5, from: "last" })).toEqual([[0, 0], [200, 300], [100, 400], [0, 200]])
    expect(starts({ lagRatio: -1 })).toEqual([[0, 0], [0, 100], [0, 300], [0, 200]])
  })

  it("or none at all, where there are none", () => {
    expect(starts({ lagRatio: 0.5 }, [])).toEqual([[0, 0]])
    expect(Motion.stagger([], { each: 50 }).durationMs).toBe(0)
  })

  it("as steps of a parallel do by its `stagger`", () => {
    const steps: ReadonlyArray<Motion.Step> = [{ _tag: "Hold", duration: 100 }, { _tag: "Hold", duration: 300 }]
    const tl = Motion.timeline([{ _tag: "Parallel", steps, stagger: { each: 40, from: "last" } }, {
      _tag: "Hold",
      duration: 10
    }])
    // What follows waits for the last to end: 300 ms, the other's 40 + 100 being over.
    expect(Array.map(Motion.windows(tl), (w) => [w.start, w.end])).toEqual([[40, 140], [0, 300], [300, 310]])
  })
})
