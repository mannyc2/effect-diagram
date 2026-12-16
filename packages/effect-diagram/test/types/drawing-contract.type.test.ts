/**
 * The real `effect-diagram/Diagram`'s drawing held to contract C1 (`../contracts/drawing.ts`, frozen in M4 under D1,
 * specs/FINISH.md): what a drawing returns and what `DrawEnv.previous` holds, each type equal to the contract's at a
 * few instantiations (a flowchart's model, a plain struct of one number, `unknown`), and the wrong uses refused. The
 * contract is declarations only, so it is imported for its types alone; the checks compile and never run.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import type * as Scene from "effect-diagram/Scene"
import type * as Flow from "effect-diagram/types/flowchart"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import type * as Contract from "../contracts/drawing.ts"

/** A state with nothing of a diagram's: one number. */
interface Slider {
  readonly value: number
}

type Model = Flow.Model_

/** A check compiles; it never runs. */
const holds = (...checks: ReadonlyArray<(...args: never) => unknown>) =>
  expect(Array.every(checks, (c) => typeof c === "function")).toBe(true)

declare const env: Diagram.DrawEnv
declare const scene: Scene.Scene
declare const async: Visual.Visual<"async">

describe("Diagram's drawing holds to contract C1", () => {
  it("what a drawing gives and gets", () => {
    expectTypeOf<Diagram.Picture>().toEqualTypeOf<Contract.Picture>()
    expectTypeOf<Diagram.Drawing<Model>>().toEqualTypeOf<Contract.Drawing<Model>>()
    expectTypeOf<Diagram.Drawing<Slider>>().toEqualTypeOf<Contract.Drawing<Slider>>()
    expectTypeOf<Diagram.Drawing<unknown>>().toEqualTypeOf<Contract.Drawing<unknown>>()
    expectTypeOf<Diagram.DrawEnv>().toEqualTypeOf<Contract.DrawEnv>()
    expectTypeOf<Diagram.DrawEnv["previous"]>().toEqualTypeOf<Visual.PreparedVisual | undefined>()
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
      (): Diagram.Drawing<Slider> => () => Kernel.done(scene),
      (): Diagram.Drawing<Slider> => () => Kernel.done(Visual.rect({ width: 40, height: 20 }))
    )
  })

  it("refuses an async visual, and a scene as the last drawing", () => {
    holds(
      // @ts-expect-error TS2375 C1: a drawing is a plain run; an async visual needs Visual.prepare's Effect
      (): Diagram.Drawing<Slider> => () => Kernel.done(async),
      // @ts-expect-error TS2740 C1: DrawEnv.previous is the last drawing's preparation, not its scene
      (): Diagram.DrawEnv => ({ ...env, previous: scene }),
      // The draw's options take either: a caller may have kept only the scene.
      (): Diagram.DrawOptions => ({ previous: scene }),
      (): Diagram.DrawOptions => ({ previous: env.previous })
    )
  })
})
