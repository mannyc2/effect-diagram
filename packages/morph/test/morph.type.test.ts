/**
 * Morph used wrongly does not compile (the Bad-Usage Matrix of specs/curation/02, rows M1 and M2; M3 to M6 are motion's):
 * an OKLCH blend of more than two states, a spring in a unit it has no rest for. And its functions infer alike called
 * either way round. Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Spring from "@effect-diagram/morph/Spring"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { pipe } from "effect/Function"

const a = Scene.empty(100, 100)
const b = Scene.empty(200, 100)
const c = Scene.empty(100, 200)

describe("morph public type contracts", () => {
  it("M1: rejects OKLCH on N-way Morph.blend while accepting it on two-way Morph.between", () => {
    expect(Morph.between(a, b, 0.5, { space: "oklch-shorter" }).width).toBe(150)
    expect(Morph.between(a, b, 0.5, { space: "oklch-longer" }).width).toBe(150)
    expect(Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklab" }).width).toBeCloseTo(130)

    const rejectOklch = () => {
      // @ts-expect-error TS2322 a blend of any number of states is premultiplied OKLab: OKLCH has no N-way mean
      Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch" })
      // @ts-expect-error TS2322 not even the two-way shorter arc
      Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch-shorter" })
      // @ts-expect-error TS2322 not even the two-way longer arc
      Morph.blend([a, b, c], [0.3, 0.3, 0.4], { space: "oklch-longer" })
    }
    expect(typeof rejectOklch).toBe("function")
  })

  it("M2: enforces physical Spring.Unit and SpringConfig shapes at compile time", () => {
    const config = { frequency: 2, damping: 1 }
    const ch = Spring.channel({ key: "x", unit: "px", config, value: [0], target: [1] })
    expect(Spring.isSettled(ch)).toBe(false)

    const rejectBadSpring = () => {
      // @ts-expect-error TS2322 meters is no unit a spring knows when it has settled
      Spring.channel({ key: "x", unit: "meters", config, value: [0], target: [1] })
      // @ts-expect-error TS2345 spring config requires frequency or stiffness
      Curve.spring({ damping: 1 })
    }
    expect(typeof rejectBadSpring).toBe("function")
  })

  it("infers identical types for data-first and data-last dual calls", () => {
    const ch = Spring.channel({ key: "x", unit: "px", config: { frequency: 2, damping: 1 }, value: [0], target: [1] })
    expectTypeOf(Spring.step(ch, 16)).toEqualTypeOf(pipe(ch, Spring.step(16)))
    expectTypeOf(Spring.retarget(ch, [2])).toEqualTypeOf(pipe(ch, Spring.retarget([2])))
    expectTypeOf(Spring.isSettled(ch)).toEqualTypeOf(pipe(ch, Spring.isSettled()))
    const tr = Transition.between(a, b, { duration: "200 millis", curve: Curve.easeOut })
    expectTypeOf(Transition.reduced(tr)).toEqualTypeOf(tr.pipe(Transition.reduced()))
    expect(Spring.step(ch, 16)).toEqual(pipe(ch, Spring.step(16)))
  })
})
