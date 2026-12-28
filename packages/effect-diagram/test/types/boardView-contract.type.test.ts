/**
 * The real `effect-diagram/BoardView` held to contract C4 (`../contracts/boardView.ts`), export by export: `make`'s
 * type equals the contract's, and so do `Options` and `BoardPlugin` (with the `chord` M2 added), over a stage's adapter
 * and over a board's; each of `plugins`' makers has the contract's type, and a build's options are the contract's (with
 * the `hold` M2 added). The contract is declarations only, so it is imported for its types alone and nothing here runs
 * it.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Record from "effect/Record"
import type * as Contract from "../contracts/boardView.ts"

interface Slider {
  readonly value: number
}

describe("BoardView holds to contract C4", () => {
  it("its options, a plugin's shape and a build's options", () => {
    expectTypeOf<BoardView.Options>().toEqualTypeOf<Contract.Options>()
    expectTypeOf<BoardView.BoardPlugin>().toEqualTypeOf<Contract.BoardPlugin>()
    type Adapter = Board.ViewAdapter<Slider>
    expectTypeOf<BoardView.Options<Adapter>>().toEqualTypeOf<Contract.Options<Adapter>>()
    expectTypeOf<BoardView.BoardPlugin<Adapter>>().toEqualTypeOf<Contract.BoardPlugin<Adapter>>()
    expectTypeOf<BoardView.plugins.BuildOptions>().toEqualTypeOf<Contract.BuildOptions>()
  })

  it("make, and each plugin's maker", () => {
    expectTypeOf(BoardView.make).toEqualTypeOf<typeof Contract.make>()
    expectTypeOf(BoardView.plugins.zoomHud).toEqualTypeOf<typeof Contract.plugins.zoomHud>()
    expectTypeOf(BoardView.plugins.minimap).toEqualTypeOf<typeof Contract.plugins.minimap>()
    expectTypeOf(BoardView.plugins.snapGuides).toEqualTypeOf<typeof Contract.plugins.snapGuides>()
    expectTypeOf(BoardView.plugins.build).toEqualTypeOf<typeof Contract.plugins.build>()
    expectTypeOf(BoardView.plugins.cards).toEqualTypeOf<typeof Contract.plugins.cards>()
    expectTypeOf(BoardView.plugins.copy).toEqualTypeOf<typeof Contract.plugins.copy>()
  })

  it("make and the six plugins, and nothing else", () => {
    expect(Record.keys(BoardView)).toEqual(["make", "plugins"])
    expect(Record.keys(BoardView.plugins)).toEqual(["build", "cards", "copy", "minimap", "snapGuides", "zoomHud"])
  })
})
