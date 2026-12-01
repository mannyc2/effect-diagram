// A drag's spec pipes as every value of Effect's does, through `Pipeable.Prototype` (REDESIGN.md at f57f40e5a, "Lean on Effect"),
// so each function in it takes whatever the one before it gave, and the pipe ends in what the last one gives.
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { Pipeable } from "effect"
import { Drag } from "effect-diagram/drag"

type Dot = Readonly<{ x: number }>

const states: ReadonlyArray<Dot> = [{ x: 0 }, { x: 100 }]

describe("a spec's pipe", () => {
  it("is Effect's: each spec a constructor makes has Pipeable's prototype under its own", () => {
    const specs = [Drag.fixed<Dot>({ x: 0 }), Drag.closest(states), Drag.between(states), Drag.vary<Dot>({ x: 0 }, [["x"]]), Drag.floating(Drag.closest(states))]
    expect(specs.map((spec) => Pipeable.Prototype.isPrototypeOf(spec))).toEqual(specs.map(() => true))
    expectTypeOf(Drag.closest(states)).toExtend<Pipeable.Pipeable>()
  })

  it("gives the spec itself with no function, and each function what the one before it gave", () => {
    const spec = Drag.closest(states)
    expect(spec.pipe()).toBe(spec)
    const piped = spec.pipe(Drag.floating({ ghost: true }), Drag.onDrop<Dot>({ x: 50 }), Drag.dropTransition(false))
    expect(piped).toEqual(Drag.dropTransition(Drag.onDrop(Drag.floating(spec, { ghost: true }), { x: 50 }), false))
    expectTypeOf(piped).toEqualTypeOf<Drag.Piped<Dot>>()
  })

  it("ends in whatever its last function gives, as Effect's pipe does, and not only in a spec", () => {
    const spec = Drag.fixed<Dot>({ x: 0 })
    expect(spec.pipe(Drag.floating(), (floated) => floated._tag)).toBe("Floating")
    expectTypeOf(spec.pipe((fixed) => fixed._tag)).toEqualTypeOf<Drag.Spec<Dot>["_tag"]>()
  })
})
