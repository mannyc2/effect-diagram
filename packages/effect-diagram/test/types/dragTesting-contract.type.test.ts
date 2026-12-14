/**
 * The real `effect-diagram/DragTesting` held to contract C2 (`../contracts/dragTesting.ts`, frozen for M2,
 * specs/FINISH.md), export by export: `feel`'s type equals the contract's, and so do `Law`, `Case` and `Result` (a case
 * at a state of one's own). The contract is declarations only, so it is imported for its types alone and nothing here
 * runs it.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Record from "effect/Record"
import type * as Contract from "../contracts/dragTesting.ts"

interface Slider {
  readonly value: number
}

describe("DragTesting holds to contract C2", () => {
  it("laws, cases and verdicts", () => {
    expectTypeOf<DragTesting.Law>().toEqualTypeOf<Contract.Law>()
    expectTypeOf<DragTesting.Case<Slider>>().toEqualTypeOf<Contract.Case<Slider>>()
    expectTypeOf<DragTesting.Result>().toEqualTypeOf<Contract.Result>()
  })

  it("feel, and nothing else", () => {
    expectTypeOf(DragTesting.feel).toEqualTypeOf<typeof Contract.feel>()
    expect(Record.keys(DragTesting)).toEqual(["feel"])
  })
})
