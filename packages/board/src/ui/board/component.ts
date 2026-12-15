/**
 * The board's view as a component, finished from its definition: the Model it starts from, its update and its view,
 * with the atom registry its reads of the board need provided on it, so a page provides nothing, and the pointers it
 * has pressed on the board, its own, which its end lets go of (`pressed.ts`).
 */
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import { Component } from "effect/ui"
import { BoardViewDef } from "./definition.ts"
import * as Pressed from "./pressed.ts"
import { update } from "./update.ts"
import { view } from "./view.ts"

/**
 * The board's view, which `BoardView.make` writes: it starts saying nothing, and says what the board says from then on.
 * Its end cancels each press it left on the board.
 * @stability experimental
 */
export const BoardView = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ Component.provide(
    /*#__PURE__*/ BoardViewDef.make({ init: () => ({ seq: 0, said: "" }), update, view }),
    AtomRegistry.layer
  ),
  Pressed.layer,
  { local: true }
)
