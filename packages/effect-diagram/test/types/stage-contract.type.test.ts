/**
 * The real `effect-diagram/Stage` held to contract C4's stage (`../contracts/stage.ts`, frozen for M2,
 * specs/FINISH.md), export by export: each value's type equals the contract's, and each interface and type equals it
 * at a few instantiations (a state that is its own action, an action apart from its state, a target with services and
 * errors). The contract is declarations only, so it is imported for its types alone and nothing here runs it.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Solver from "effect-diagram/Solver"
import * as Stage from "effect-diagram/Stage"
import type * as Text from "effect-diagram/Text"
import type * as Contract from "../contracts/stage.ts"

interface Slider {
  readonly value: number
}
/** An action apart from its state. */
interface Nudge {
  readonly by: number
}

describe("Stage holds to contract C4", () => {
  it("the brand", () => {
    expectTypeOf(Stage.TypeId).toEqualTypeOf<typeof Contract.TypeId>()
    expectTypeOf<Stage.TypeId>().toEqualTypeOf<Contract.TypeId>()
    expect(Stage.TypeId).toBe("~effect-diagram/board/Stage")
  })

  it("input, camera options, tools and the interaction", () => {
    expectTypeOf<Stage.Input>().toEqualTypeOf<Contract.Input>()
    expectTypeOf<Stage.CameraOptions>().toEqualTypeOf<Contract.CameraOptions>()
    expectTypeOf<Stage.Running>().toEqualTypeOf<Contract.Running>()
    expectTypeOf<Stage.Tool>().toEqualTypeOf<Contract.Tool>()
    expectTypeOf<Stage.Interaction<Slider>>().toEqualTypeOf<Contract.Interaction<Slider>>()
    expectTypeOf<Stage.Interaction<Nudge>>().toEqualTypeOf<Contract.Interaction<Nudge>>()
  })

  it("what a view reads of it", () => {
    expectTypeOf<Stage.Size>().toEqualTypeOf<Contract.Size>()
    expectTypeOf<Stage.Viewed>().toEqualTypeOf<Contract.Viewed>()
    expectTypeOf<Stage.ViewAdapter>().toEqualTypeOf<Contract.ViewAdapter>()
  })

  it("the stage and its options", () => {
    expectTypeOf<Stage.Stage<Slider>>().toEqualTypeOf<Contract.Stage<Slider>>()
    expectTypeOf<Stage.Stage<Slider, Nudge>>().toEqualTypeOf<Contract.Stage<Slider, Nudge>>()
    expectTypeOf<Stage.Options<Slider, Slider, never, never>>().toEqualTypeOf<
      Contract.Options<Slider, Slider, never, never>
    >()
    expectTypeOf<Stage.Options<Slider, Nudge, Text.TextMetrics, Solver.LayoutError>>().toEqualTypeOf<
      Contract.Options<Slider, Nudge, Text.TextMetrics, Solver.LayoutError>
    >()
  })

  it("isStage and make", () => {
    expectTypeOf(Stage.isStage).toEqualTypeOf<typeof Contract.isStage>()
    expectTypeOf(Stage.make).toEqualTypeOf<typeof Contract.make>()
    expect([Stage.isStage({}), Stage.isStage(null), Stage.isStage({ [Stage.TypeId]: "elsewhere" })]).toEqual([
      false,
      false,
      false
    ])
  })
})
