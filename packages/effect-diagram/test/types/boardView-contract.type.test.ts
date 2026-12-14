/**
 * The real `effect-diagram/BoardView` held to contract C4 (`../contracts/boardView.ts`), export by export: `make`'s
 * type equals the contract's, and so do `Options` and `BoardPlugin` (with the `chord` M2 added); each of `plugins`'
 * makers has the contract's type, and a build's options are the contract's (with the `hold` M2 added). The contract is
 * declarations only, so it is imported for its types alone and nothing here runs it.
 *
 * (m2-view) Every check that reaches the board's adapter fails, pinned, until C4's `Board.ViewAdapter` gains
 * `wheelBehavior` (the board's `Options.camera.wheelBehavior` as given, which the view reads to know which wheels are
 * the board's). The lead adds it to the contract, and these directives go.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as BoardView from "effect-diagram/BoardView"
import * as Record from "effect/Record"
import type * as Contract from "../contracts/boardView.ts"

interface Slider {
  readonly value: number
}

describe("BoardView holds to contract C4", () => {
  it("its options, a plugin's shape and a build's options", () => {
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf<BoardView.Options<Slider>>().toEqualTypeOf<Contract.Options<Slider>>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf<BoardView.BoardPlugin<Slider>>().toEqualTypeOf<Contract.BoardPlugin<Slider>>()
    expectTypeOf<BoardView.plugins.BuildOptions>().toEqualTypeOf<Contract.BuildOptions>()
  })

  it("make, and each plugin's maker", () => {
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.make).toEqualTypeOf<typeof Contract.make>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.zoomHud).toEqualTypeOf<typeof Contract.plugins.zoomHud>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.minimap).toEqualTypeOf<typeof Contract.plugins.minimap>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.snapGuides).toEqualTypeOf<typeof Contract.plugins.snapGuides>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.build).toEqualTypeOf<typeof Contract.plugins.build>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.cards).toEqualTypeOf<typeof Contract.plugins.cards>()
    // @ts-expect-error TS2344 (m2-view) the adapter's wheelBehavior, not yet in C4
    expectTypeOf(BoardView.plugins.copy).toEqualTypeOf<typeof Contract.plugins.copy>()
  })

  it("make and the six plugins, and nothing else", () => {
    expect(Record.keys(BoardView)).toEqual(["make", "plugins"])
    expect(Record.keys(BoardView.plugins)).toEqual(["build", "cards", "copy", "minimap", "snapGuides", "zoomHud"])
  })
})
