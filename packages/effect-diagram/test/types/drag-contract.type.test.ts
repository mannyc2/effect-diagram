/**
 * The real `effect-diagram/Drag` held to contract C2 (`../contracts/drag.ts`, frozen for M2, specs/FINISH.md), export
 * by export: each value's type equals the contract's, and each interface and type equals it at a few instantiations
 * (a state that is its own action, an action apart from its state, a target with services and errors); the classes
 * (`Feel`, `VarySolver`) are equal to the contract's too, statics and instances. The contract is declarations only, so
 * it is imported for its types alone and nothing here runs it.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import type * as Solver from "effect-diagram/Solver"
import type * as Text from "effect-diagram/Text"
import type * as Contract from "../contracts/drag.ts"

interface Slider {
  readonly value: number
}
/** An action apart from its state. */
interface Nudge {
  readonly by: number
}

describe("Drag holds to contract C2", () => {
  it("specs", () => {
    expectTypeOf(Drag.SpecTypeId).toEqualTypeOf<typeof Contract.SpecTypeId>()
    expectTypeOf<Drag.SpecTypeId>().toEqualTypeOf<Contract.SpecTypeId>()
    expectTypeOf<Drag.Spec<Slider>>().toEqualTypeOf<Contract.Spec<Slider>>()
    expectTypeOf<Drag.Spec<Slider, Nudge>>().toEqualTypeOf<Contract.Spec<Slider, Nudge>>()
    expectTypeOf(Drag.isSpec).toEqualTypeOf<typeof Contract.isSpec>()
    expectTypeOf(Drag.tolerance).toEqualTypeOf<typeof Contract.tolerance>()
    expect(Drag.isSpec(Drag.state({ value: 1 }))).toBe(true)
  })

  it("feel, pointer samples and the solver", () => {
    expectTypeOf<Drag.FeelConfig>().toEqualTypeOf<Contract.FeelConfig>()
    expectTypeOf<typeof Drag.Feel>().toEqualTypeOf<typeof Contract.Feel>()
    expectTypeOf(Drag.layerFeel).toEqualTypeOf<typeof Contract.layerFeel>()
    expectTypeOf<Drag.PointerSample>().toEqualTypeOf<Contract.PointerSample>()
    expectTypeOf<Drag.VaryProblem>().toEqualTypeOf<Contract.VaryProblem>()
    expectTypeOf<typeof Drag.VarySolver>().toEqualTypeOf<typeof Contract.VarySolver>()
    expectTypeOf<Drag.VarySolver>().toEqualTypeOf<Contract.VarySolver>()
    expectTypeOf<Drag.VarySolver["Service"]>().toEqualTypeOf<Contract.VarySolver["Service"]>()
    expectTypeOf(Drag.layerLevenbergMarquardt).toEqualTypeOf<typeof Contract.layerLevenbergMarquardt>()
    expectTypeOf(Drag.layerCobyla).toEqualTypeOf<typeof Contract.layerCobyla>()
    expect(Drag.VarySolver.key).toBe("~effect-diagram/drag/VarySolver")
  })

  it("targets", () => {
    expectTypeOf<Drag.Grab>().toEqualTypeOf<Contract.Grab>()
    expectTypeOf<Drag.Press>().toEqualTypeOf<Contract.Press>()
    expectTypeOf<Drag.Target<Slider>>().toEqualTypeOf<Contract.Target<Slider>>()
    expectTypeOf<Drag.Target<Slider, Nudge>>().toEqualTypeOf<Contract.Target<Slider, Nudge>>()
    expectTypeOf<Drag.Target<Slider, Nudge, Text.TextMetrics, Solver.LayoutError>>().toEqualTypeOf<
      Contract.Target<Slider, Nudge, Text.TextMetrics, Solver.LayoutError>
    >()
    expectTypeOf(Drag.target).toEqualTypeOf<typeof Contract.target>()
  })

  it("constructors", () => {
    expectTypeOf<Drag.Words>().toEqualTypeOf<Contract.Words>()
    expectTypeOf(Drag.state).toEqualTypeOf<typeof Contract.state>()
    expectTypeOf(Drag.fixed).toEqualTypeOf<typeof Contract.fixed>()
    expectTypeOf<Drag.VaryOptions<Slider>>().toEqualTypeOf<Contract.VaryOptions<Slider>>()
    expectTypeOf(Drag.vary).toEqualTypeOf<typeof Contract.vary>()
    expectTypeOf(Drag.dropTarget).toEqualTypeOf<typeof Contract.dropTarget>()
    expectTypeOf(Drag.closest).toEqualTypeOf<typeof Contract.closest>()
    expectTypeOf(Drag.between).toEqualTypeOf<typeof Contract.between>()
    expectTypeOf(Drag.switchToStateAndFollow).toEqualTypeOf<typeof Contract.switchToStateAndFollow>()
    expectTypeOf<Drag.CustomView>().toEqualTypeOf<Contract.CustomView>()
    expectTypeOf(Drag.custom).toEqualTypeOf<typeof Contract.custom>()
  })

  it("combinators and modifiers", () => {
    expectTypeOf<Drag.Gaps>().toEqualTypeOf<Contract.Gaps>()
    expectTypeOf(Drag.whenFar).toEqualTypeOf<typeof Contract.whenFar>()
    expectTypeOf(Drag.withChaining).toEqualTypeOf<typeof Contract.withChaining>()
    expectTypeOf(Drag.withFloating).toEqualTypeOf<typeof Contract.withFloating>()
    expectTypeOf(Drag.withSnapRadius).toEqualTypeOf<typeof Contract.withSnapRadius>()
    expectTypeOf(Drag.onDrop).toEqualTypeOf<typeof Contract.onDrop>()
    expectTypeOf(Drag.onDropModel).toEqualTypeOf<typeof Contract.onDropModel>()
    expectTypeOf(Drag.during).toEqualTypeOf<typeof Contract.during>()
    expectTypeOf(Drag.withDropTransition).toEqualTypeOf<typeof Contract.withDropTransition>()
    expectTypeOf(Drag.withBranchTransition).toEqualTypeOf<typeof Contract.withBranchTransition>()
  })

  it("sessions", () => {
    expectTypeOf<Drag.Preview<Slider>>().toEqualTypeOf<Contract.Preview<Slider>>()
    expectTypeOf<Drag.StartOptions<Slider>>().toEqualTypeOf<Contract.StartOptions<Slider>>()
    expectTypeOf<Drag.StartOptions<Slider, Nudge>>().toEqualTypeOf<Contract.StartOptions<Slider, Nudge>>()
    expectTypeOf<Drag.Held<Nudge>>().toEqualTypeOf<Contract.Held<Nudge>>()
    expectTypeOf<Drag.RebaseDecision>().toEqualTypeOf<Contract.RebaseDecision>()
    expectTypeOf<Drag.RebaseOptions<Nudge>>().toEqualTypeOf<Contract.RebaseOptions<Nudge>>()
    expectTypeOf<Drag.Rebased<Nudge>>().toEqualTypeOf<Contract.Rebased<Nudge>>()
    expectTypeOf<Drag.Session<Slider>>().toEqualTypeOf<Contract.Session<Slider>>()
    expectTypeOf<Drag.Session<Slider, Nudge>>().toEqualTypeOf<Contract.Session<Slider, Nudge>>()
    expectTypeOf(Drag.start).toEqualTypeOf<typeof Contract.start>()
  })

  it("inspection", () => {
    expectTypeOf(Drag.reach).toEqualTypeOf<typeof Contract.reach>()
    expectTypeOf(Drag.transitions).toEqualTypeOf<typeof Contract.transitions>()
    expectTypeOf(Drag.mainMarks).toEqualTypeOf<typeof Contract.mainMarks>()
    expectTypeOf<ReturnType<typeof Drag.mainMarks>>().toEqualTypeOf<ReadonlyMap<string, Scene.Mark>>()
  })
})
