/**
 * The board's view as a component, finished from its definition: the Model it starts from, its update and its view,
 * with the atom registry its reads of the board need provided on it, so a page provides nothing.
 */
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import { Component } from "effect/ui"
import { BoardViewDef } from "./definition.ts"
import { view } from "./view.ts"

/**
 * The board's view, which `BoardView.make` writes: it starts saying nothing, and says what the board says from then on.
 * @stability experimental
 */
export const BoardView = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ BoardViewDef.make({
    init: () => ({ said: "" }),
    update: /*#__PURE__*/ BoardViewDef.update({ Said: ($, { words }) => $.evolve({ said: words }) }),
    view
  }),
  AtomRegistry.layer
)
