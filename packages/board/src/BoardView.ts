/**
 * `effect-diagram/BoardView` (contract C4, `packages/effect-diagram/test/contracts/boardView.ts`; specs/04 §3.3): a
 * board's view in Effect UI, over the board's public view adapter alone (`Board.ViewAdapter`), with open plugins.
 *
 * `make(board, options)` answers the view to place in a parent's view with the parent's `h`. It draws the scene on
 * screen under the board's camera, marked by the selection and the drag; every press, move, key, wheel the board takes,
 * pinch and resize on its box goes to the board through `ViewAdapter.dispatch` and `resize`, in order, and the live
 * region says what the board says (`A11y`): where the page gives the board no announcer, the board speaks through its
 * own, and the region shows each announcement as it comes on `ViewAdapter.changes`; where it gives one, that one says
 * the board's words, once, and the region says only the view's own (focus from the keyboard, a plugin's chord). The
 * wheels the board takes follow its `wheelBehavior` (`ViewAdapter.wheelBehavior`):
 * every wheel where it is "zoom" or "pan", none where it is "none", and where it is not given only Control or Command
 * with the wheel, which zooms, so an embedded board leaves a plain wheel to scroll the page. Given no width, the
 * server writes every form switched by container queries, and the live board starts in the form for the box it
 * measures, so nothing re-forms on load. Hydration ships only the view's Model, never a scene: the board reaches the
 * view through one `UiAtom.family` over its adapter, which nothing serializes.
 *
 * A plugin is a value a page passes in `plugins`: what it draws over the board (`overlay`) and in the toolbar beside it
 * (`toolbar`), from the adapter alone, and what Control or Command with a key does (`chord`). `plugins` makes the
 * board's own, each in its own module, so a page loads only those it uses: `zoomHud`, `minimap`, `snapGuides`,
 * `build`, `cards` and `copy`. Each is generic in the board's model, inferred from the board `make` is given.
 *
 * Experimental, as Effect UI is.
 *
 * @stability experimental
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type * as Board from "./Board.ts"
import { BoardView } from "./ui/board/component.ts"
import { type BoardPlugin, placedAll } from "./ui/board/definition.ts"

export type { BoardPlugin } from "./ui/board/definition.ts"

/**
 * How a board's view is drawn: its scheme and label, the page's plugins, and its key among its parent's boards.
 * @stability experimental
 */
export interface Options<M> {
  readonly scheme?: Look.Scheme | undefined
  readonly label?: string | undefined
  readonly plugins?: ReadonlyArray<BoardPlugin<M>> | undefined
  /**
   * The board's key among its parent's boards: two boards in one view each need one, and a new key starts the view
   * over (the live region's words, a plugin's own state). None by default.
   */
  readonly key?: string | undefined
}

/**
 * A board's view, to place in a parent's view with the parent's `h`, read through the board's view adapter alone: a
 * `Board` given is read as its `viewAdapter`. Each plugin is placed over that adapter once, here, and the same plugins
 * over the same adapter again (each by its id and members: `plugins.zoomHud()` called again is the same) are the same
 * placed array, so a view that calls `make` on every render keeps its chord Command (`update.ts`'s `chordOf`).
 * @stability experimental
 */
export const make = <M>(
  board: Board.Board<M> | Board.ViewAdapter<M>,
  options?: Options<M>
): <Msg>(h: Html.H<Msg>) => View.Content<Msg> => {
  const adapter = "viewAdapter" in board ? board.viewAdapter : board
  const plugins = placedAll(adapter, options?.plugins ?? [])
  const { key, scheme, label } = options ?? {}
  return (h) => BoardView(h, { key, props: { adapter, scheme, label, plugins } })
}

/**
 * The board's own plugins, each its own module and generic in the board's model.
 * @stability experimental
 */
export * as plugins from "./ui/board/plugins.ts"
