/**
 * The real `effect-diagram/Diagram`'s drag bridge held to contract C2's core side (`../contracts/diagram.ts`, frozen for
 * M2, specs/FINISH.md), export by export: each value's type equals the contract's, and each interface and type equals
 * it at a few instantiations (a flowchart's model, a plain struct of one number, `unknown`); `Options.drag` and
 * `Members.drag` take the contract's `Override`. The contract is declarations only, so it is imported for its types
 * alone and nothing here runs it.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Flow from "effect-diagram/types/flowchart"
import type * as Option from "effect/Option"
import type * as Contract from "../contracts/diagram.ts"

/** A state with nothing of a diagram's: one number. */
interface Slider {
  readonly value: number
}

type Flowchart = Flow.Flowchart

describe("Diagram's drag bridge holds to contract C2", () => {
  it("the choice, its gestures and a join", () => {
    expectTypeOf<Diagram.Gesture>().toEqualTypeOf<Contract.Gesture>()
    expectTypeOf<Diagram.Choice>().toEqualTypeOf<Contract.Choice>()
    expectTypeOf<Diagram.Join<Flowchart>>().toEqualTypeOf<Contract.Join<Flowchart>>()
    expectTypeOf<Diagram.Join<Slider>>().toEqualTypeOf<Contract.Join<Slider>>()
    expectTypeOf<Diagram.Join<unknown>>().toEqualTypeOf<Contract.Join<unknown>>()
  })

  it("a part's generated drags, the overrides over them, and the moves an agent is offered", () => {
    expectTypeOf<Diagram.Generated<Flowchart>>().toEqualTypeOf<Contract.Generated<Flowchart>>()
    expectTypeOf<Diagram.Generated<Slider>>().toEqualTypeOf<Contract.Generated<Slider>>()
    expectTypeOf<Diagram.Override<Flowchart>>().toEqualTypeOf<Contract.Override<Flowchart>>()
    expectTypeOf<Diagram.Override<Slider>>().toEqualTypeOf<Contract.Override<Slider>>()
    expectTypeOf(DragTarget.generate).toEqualTypeOf<typeof Contract.generate>()
    expectTypeOf(DragTarget.moves).toEqualTypeOf<typeof Contract.moves>()
    expect([typeof DragTarget.generate, typeof DragTarget.moves]).toEqual(["function", "function"])
  })

  it("value drags", () => {
    expectTypeOf<Diagram.ValueAxis>().toEqualTypeOf<Contract.ValueAxis>()
    expectTypeOf(DragTarget.valueSpec).toEqualTypeOf<typeof Contract.valueSpec>()
    expect(typeof DragTarget.valueSpec).toBe("function")
  })

  it("the target, its move and its options", () => {
    expectTypeOf<Diagram.Played<Flowchart>>().toEqualTypeOf<Contract.Played<Flowchart>>()
    expectTypeOf<Diagram.Played<Slider>>().toEqualTypeOf<Contract.Played<Slider>>()
    expectTypeOf<Diagram.DragTarget<Flowchart>>().toEqualTypeOf<Contract.DragTarget<Flowchart>>()
    expectTypeOf<Diagram.DragTarget<Slider>>().toEqualTypeOf<Contract.DragTarget<Slider>>()
    expectTypeOf<Diagram.DragTargetOptions<Flowchart>>().toEqualTypeOf<Contract.DragTargetOptions<Flowchart>>()
    expectTypeOf<Diagram.DragTargetOptions<Slider>>().toEqualTypeOf<Contract.DragTargetOptions<Slider>>()
    expectTypeOf(DragTarget.make).toEqualTypeOf<typeof Contract.dragTarget>()
    expect(typeof DragTarget.make).toBe("function")
  })

  it("a type's own drags: Options.drag and Members.drag take the contract's Override", () => {
    expectTypeOf<Diagram.Options<Flowchart>["drag"]>().toEqualTypeOf<Contract.Override<Flowchart> | undefined>()
    expectTypeOf<Diagram.Members<Flowchart>["drag"]>().toEqualTypeOf<Option.Option<Contract.Override<Flowchart>>>()
    expectTypeOf<Diagram.Diagram<Flowchart>["drag"]>().toEqualTypeOf<Option.Option<Contract.Override<Flowchart>>>()
  })
})
