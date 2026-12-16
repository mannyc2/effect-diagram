/**
 * Morph used wrongly (the Bad-Usage Matrix of specs/curation/02, rows M1, M2 and M6; M3 to M5 are motion's): an OKLCH
 * blend of more than two states, a spring in a unit it has no rest for, or the v1 helpers motion no longer has, do not
 * compile (each `@ts-expect-error` fails the types gate if the line it covers compiles). And the morph duals infer
 * alike either way round.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Curve from "effect-diagram/Curve"
import * as Morph from "effect-diagram/Morph"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Spring from "effect-diagram/Spring"
import * as Transition from "effect-diagram/Transition"
import { pipe } from "effect/Function"

const a = Scene.empty(100, 100)
const b = Scene.empty(200, 100)
const c = Scene.empty(100, 200)

describe("morph used wrongly", () => {
  it("M1: an OKLCH blend is two-way only", () => {
    // @ts-expect-error TS2322 a blend of any number of states is premultiplied OKLab: OKLCH has no N-way mean
    Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch" })
    // @ts-expect-error TS2322 not even the two-way arcs
    Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch-shorter" })
    expect(Morph.between(a, b, 0.5, { space: "oklch-shorter" }).width).toBe(150)
    expect(Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklab" }).width).toBeCloseTo(130)
  })

  it("M2: a spring moves in a unit it has a rest for", () => {
    const config = { frequency: 2, damping: 1 }
    // @ts-expect-error TS2322 meters is no unit a spring knows when it has settled
    Spring.channel({ key: "x", unit: "meters", config, value: [0], target: [1] })
    const ch = Spring.channel({ key: "x", unit: "px", config, value: [0], target: [1] })
    expect(Spring.isSettled(ch)).toBe(false)
  })

  it("M6: motion keeps none of the v1 blending helpers", () => {
    expectTypeOf<typeof Motion>().not.toHaveProperty("lerp")
    expectTypeOf<typeof Motion>().not.toHaveProperty("mixMarks")
    expectTypeOf<typeof Motion>().not.toHaveProperty("between")
    expectTypeOf<typeof Motion>().not.toHaveProperty("curve")
    expectTypeOf<typeof Motion>().not.toHaveProperty("spring")
    expectTypeOf<typeof Motion>().not.toHaveProperty("reducedTransition")
    expect(Motion).not.toHaveProperty("lerp")
    expect(Motion).not.toHaveProperty("mixMarks")
  })
})

describe("morph's duals", () => {
  it("infer alike data-first and data-last", () => {
    const ch = Spring.channel({ key: "x", unit: "px", config: { frequency: 2, damping: 1 }, value: [0], target: [1] })
    expectTypeOf(Spring.step(ch, 16)).toEqualTypeOf(pipe(ch, Spring.step(16)))
    expectTypeOf(Spring.retarget(ch, [2])).toEqualTypeOf(pipe(ch, Spring.retarget([2])))
    expectTypeOf(Spring.isSettled(ch)).toEqualTypeOf(pipe(ch, Spring.isSettled()))
    const tr = Transition.between(a, b, { duration: "200 millis", curve: Curve.easeOut })
    expectTypeOf(Transition.reduced(tr)).toEqualTypeOf(tr.pipe(Transition.reduced()))
    expect(Spring.step(ch, 16)).toEqual(pipe(ch, Spring.step(16)))
  })
})
