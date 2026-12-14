/**
 * The black-box feel laws (specs/04 §4.1) against hand-built engines, before the real one exists: each law passes the
 * correct slider engine having checked something, and rejects every broken engine aimed at it (`../feel/kernel.ts`).
 * Seed 1, as the gate runs (T1). A law that checks nothing is not ok.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { driver } from "../feel/engine.ts"
import { correct, variants } from "../feel/kernel.ts"
import { cases, draw, target } from "../feel/slider.ts"

describe("the feel laws on the correct slider engine", () => {
  for (const law of laws) {
    it.effect(`${law} holds, having checked something`, () =>
      Effect.gen(function*() {
        const [result] = yield* feelWith(driver(correct))(target, cases, { laws: [law] })
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }))
  }
})

describe("each law rejects the broken engines aimed at it", () => {
  it("every law has a broken engine aimed at it", () => {
    const aimed = new Set(Array.flatMap(variants, (v) => v.laws))
    expect(Array.filter(laws, (law) => !aimed.has(law))).toEqual([])
  })
  for (const v of variants) {
    for (const law of v.laws) {
      it.effect(`${law} rejects ${v.name}`, () =>
        Effect.gen(function*() {
          const [result] = yield* feelWith(driver(v.kernel))(target, cases, { laws: [law] })
          expect(result?.ok, `${law} passed "${v.name}"`).toBe(false)
          expect(result?.message).toMatch(
            new RegExp(`^${law} fails on case \\d, part knob:[a-e], zoom [\\d.]+, seed 1: `)
          )
        }))
    }
  }
})

describe("a law that compares a scene with what it shows reads settled previews only", () => {
  // drag-semantics §5: until the shown state's render lands, a preview's scene is the start's, with `settled` false.
  // This engine is the correct one answering each sample first with just such a preview, then as it would.
  const unsettledFirst = (base: Driver): Driver => ({
    ...base,
    start: (target, options) =>
      Effect.map(base.start(target, options), (session) => {
        let answered = 0
        const first = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
          if (p.pointerSeq <= answered) return p
          answered = p.pointerSeq
          return { ...p, scene: options.scene, settled: false }
        }
        return { ...session, latest: Effect.map(session.latest, first) }
      })
  })
  const laws = [
    "follow",
    "blend",
    "small",
    "order",
    "chainRoundTrip",
    "betweenExactAtVertices",
    "betweenFarField"
  ] as const
  for (const law of laws) {
    it.effect(`${law} holds there, having checked something`, () =>
      Effect.gen(function*() {
        const [result] = yield* feelWith(unsettledFirst(driver(correct)))(target, cases, { laws: [law] })
        expect(result?.message).toBeUndefined()
        expect(result?.checked).toBeGreaterThan(0)
      }))
  }
  it.effect("still does not: at rest the start's scene and the drawn one take turns", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(unsettledFirst(driver(correct)))(target, cases, { laws: ["still"] })
      expect(result?.message).toMatch(/^still fails on case \d, part knob:[a-e], zoom [\d.]+, seed 1: mark /)
    }))
})

describe("no vacuous pass", () => {
  it.effect("with no cases, every law checked nothing and is not ok", () =>
    Effect.gen(function*() {
      const results = yield* feelWith(driver(correct))(target, [])
      expect(Array.map(results, (r) => r.law)).toEqual(laws)
      for (const r of results) {
        expect(r.ok).toBe(false)
        expect(r.checked).toBe(0)
        expect(r.message).toBe(`${r.law} checked nothing: no case reached it`)
      }
    }))

  it.effect("a case whose parts drag nothing checks nothing", () =>
    Effect.gen(function*() {
      const state = { a: 0, b: 0.5, c: 0, d: 0, e: 0 }
      const still = { ...target, specAt: () => target.specAt(state, draw(state), "rail:a", { x: 0, y: 0 }) }
      const [result] = yield* feelWith(driver(correct))(still, cases, { laws: ["reach"] })
      expect(result).toMatchObject({ ok: false, checked: 0 })
    }))

  it.effect("zoomInvariance at zoom 1 alone has nothing to compare, and says so", () =>
    Effect.gen(function*() {
      const [alone] = yield* feelWith(driver(correct))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1] })
      expect(alone).toMatchObject({ ok: false, checked: 0 })
      const [two] = yield* feelWith(driver(correct))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1, 2] })
      expect(two?.ok).toBe(true)
      expect(two?.checked).toBeGreaterThan(0)
    }))

  it.effect("zoomInvariance runs zoom 2: the scene-px engine fails there alone", () =>
    Effect.gen(function*() {
      const scenePx = Option.getOrElse(
        Array.findFirst(variants, (v) => !v.kernel.screenPx),
        () => ({ kernel: correct })
      )
        .kernel
      const [result] = yield* feelWith(driver(scenePx))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1, 2] })
      expect(result?.message).toMatch(/zoom 2, seed 1: a band is/)
    }))
})

describe("seeds", () => {
  it.effect("one seed, one verdict: a law run twice checks the same moves", () =>
    Effect.gen(function*() {
      const run = feelWith(driver(correct))(target, cases, { laws: ["flick", "small"] })
      expect(yield* run).toEqual(yield* run)
    }))

  it.effect("another seed walks other paths", () =>
    Effect.gen(function*() {
      const [one] = yield* feelWith(driver(correct), 1)(target, cases, { laws: ["flick"] })
      const [two] = yield* feelWith(driver(correct), 2)(target, cases, { laws: ["flick"] })
      expect(two?.ok).toBe(true)
      expect(two?.checked).not.toBe(one?.checked)
    }))
})
