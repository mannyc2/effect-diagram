/**
 * The real `effect-diagram/Diagram`'s drawing held to contract C1 (`../contracts/drawing.ts`, frozen in M4 under D1,
 * specs/FINISH.md): what a drawing returns and what `DrawAttempt.previous` holds, each type equal to the contract's at a
 * few instantiations (a flowchart's model, a plain struct of one number, `unknown`), and the wrong uses refused. The
 * contract is declarations only, so it is imported for its types alone; the checks compile and never run.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import type * as Flow from "effect-diagram/types/flowchart"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Contract from "../contracts/drawing.ts"

/** A state with nothing of a diagram's: one number. */
interface Slider {
  readonly value: number
}

type Model = Flow.Flowchart

/** A check compiles; it never runs. */
const holds = (...checks: ReadonlyArray<(...args: never) => unknown>) =>
  expect(Array.every(checks, (c) => typeof c === "function")).toBe(true)

declare const env: Diagram.DrawAttempt
declare const scene: Scene.Scene

describe("Diagram's drawing holds to contract C1", () => {
  it("what a drawing gives and gets", () => {
    expectTypeOf<Diagram.Picture>().toEqualTypeOf<Contract.Picture>()
    expectTypeOf<Diagram.Drawing<Model>>().toEqualTypeOf<Contract.Drawing<Model>>()
    expectTypeOf<Diagram.Drawing<Slider>>().toEqualTypeOf<Contract.Drawing<Slider>>()
    expectTypeOf<Diagram.Drawing<unknown>>().toEqualTypeOf<Contract.Drawing<unknown>>()
    expectTypeOf<Diagram.DrawAttempt>().toEqualTypeOf<Contract.DrawAttempt>()
    expectTypeOf<Diagram.DrawAttempt["previous"]>().toEqualTypeOf<Visual.PreparedVisual | undefined>()
  })

  it("what a draw takes as the last drawing, and what it gives", () => {
    expectTypeOf<Pick<Diagram.DrawOptions, "previous">>().toEqualTypeOf<Contract.DrawOptionsPrevious>()
    expectTypeOf<Diagram.Drawn<Model>>().toEqualTypeOf<Contract.Drawn<Model>>()
    expectTypeOf<Diagram.Drawn<Slider>>().toEqualTypeOf<Contract.Drawn<Slider>>()
    expectTypeOf<Diagram.Drawn>().toEqualTypeOf<Contract.Drawn>()
  })

  it("a pilot type's drawing and a scene type's are both drawings", () => {
    expectTypeOf(Flowchart.drawing).toEqualTypeOf<Contract.Drawing<Model>>()
    expect(typeof Flowchart.drawing).toBe("function")
    holds(
      (): Diagram.Drawing<Slider> => () => Effect.succeed(scene),
      (): Diagram.Drawing<Slider> => () => Effect.succeed(Visual.rect({ width: 40, height: 20 }))
    )
  })

  it("a drawing may need a service, and a diagram's needs none", () => {
    expectTypeOf<Diagram.Drawing<Slider>>().toEqualTypeOf<Contract.Drawing<Slider, never>>()
    expectTypeOf<Diagram.Drawing<Slider, Text.TextMetrics>>().toEqualTypeOf<
      Contract.Drawing<Slider, Text.TextMetrics>
    >()
    holds(
      (): Diagram.Drawing<Slider, Text.TextMetrics> => () => Visual.compile(Visual.rect({ width: 40, height: 20 }))
    )
    // A diagram's drawing needs nothing: it measures with `DrawAttempt.measure`.
    expectTypeOf<Contract.Drawing<Slider, Text.TextMetrics>>().not.toExtend<Diagram.Drawing<Slider>>()
  })

  it("refuses a scene as the last drawing", () => {
    holds(
      // @ts-expect-error TS2322 C1: DrawAttempt.previous is the last drawing's preparation, not its scene
      (): Diagram.DrawAttempt => ({ ...env, previous: scene }),
      // The draw's options take either: a caller may have kept only the scene.
      (): Diagram.DrawOptions => ({ previous: scene }),
      (): Diagram.DrawOptions => ({ previous: env.previous })
    )
  })
})
