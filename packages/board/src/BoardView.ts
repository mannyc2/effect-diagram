/**
 * `effect-diagram/BoardView` (contract C4, `packages/effect-diagram/test/contracts/boardView.ts`; specs/04 §3.3): the
 * view in Effect UI of a board, or of a stage over a page's own state, over its public view adapter alone
 * (`Board.ViewAdapter`, `Stage.ViewAdapter`), with open plugins.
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
 * `build`, `cards` and `copy`, each over a board of any model and over a stage. A page's own that reads what is drawn
 * (`adapter.state.value.model`) is a `BoardPlugin<Stage.ViewAdapter<M>>`, over a board of that model or a stage of that
 * state.
 *
 * A page's CSS or a test finds what is drawn by the mark's id, in `data-mark`, as in an `Svg` file; `data-part` is
 * `PartsView`'s.
 *
 * A stage's view is the board's: its drawing, its hands and keys, its camera and its live region. On a stage the part
 * the keys are on has a ring and nothing fades, as a stage has no selection. A stage keeps its own width: it is not laid
 * out again for its box.
 *
 * Experimental, as Effect UI is.
 *
 * @stability experimental
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type * as Stage from "./Stage.ts"
import { type BoardPlugin, placedAll } from "./ui/board/definition.ts"
import { BoardView } from "./ui/board/view.ts"

export type { BoardPlugin } from "./ui/board/definition.ts"

/**
 * How a board's view is drawn: its scheme and label, the page's plugins, and its key among its parent's boards.
 * @stability experimental
 */
export interface Options<A extends Stage.ViewAdapter = Stage.ViewAdapter> {
  readonly scheme?: Look.Scheme | undefined
  readonly label?: string | undefined
  readonly plugins?: ReadonlyArray<BoardPlugin<A>> | undefined
  /**
   * The board's key among its parent's boards: two boards in one view each need one, and a new key starts the view
   * over (the live region's words, a plugin's own state). None by default.
   */
  readonly key?: string | undefined
}

/**
 * A board's or a stage's view, to place in a parent's view with the parent's `h`, read through its view adapter alone:
 * a `Board` or a `Stage` given is read as its `viewAdapter`. To know what can be picked up it asks a stage's target for
 * the drag of every part it shows, at each new state (`Drag.Target.specAt`). Each plugin is placed over that adapter once, here, and the
 * same plugins over the same adapter again (each by its id and members: `plugins.zoomHud()` called again is the same)
 * are the same placed array, so a view that calls `make` on every render gives the view the same props.
 * @stability experimental
 */
export const make = <A extends Stage.ViewAdapter>(
  board: { readonly viewAdapter: A } | A,
  options?: Options<NoInfer<A>>
): <Msg>(h: Html.H<Msg>) => View.Content<Msg> => {
  const adapter = "viewAdapter" in board ? board.viewAdapter : board
  const plugins = placedAll(adapter, options?.plugins ?? [])
  const { key, scheme, label } = options ?? {}
  return (h) => BoardView(h, { key, props: { adapter, scheme, label, plugins } })
}

/**
 * The board's own plugins, each its own module, over a board of any model or a stage.
 * @stability experimental
 */
export * as plugins from "./ui/board/plugins.ts"
