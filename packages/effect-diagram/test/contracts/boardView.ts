/**
 * Contract C4, `effect-diagram/BoardView` (`@effect-diagram/board/BoardView`, experimental as Effect UI is): the view in
 * Effect UI of a board or of a stage, over its public `viewAdapter` alone, with open plugins in place of v1's closed
 * `BoardFeature` union. Declarations only (see `./drag.ts`).
 */
import type * as Look from "effect-diagram/Look"
import type * as Motion from "effect-diagram/Motion"
import type * as Png from "effect-diagram/Png"
import type * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import type * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type * as Stage from "./stage.ts"

/**
 * A piece of a board's view: what it draws over the board and in its toolbar, from the adapter. Why generic in the
 * adapter (4.0), not in the board's model: a plugin takes its adapter, so one over what every live drawing gives a view
 * fits a board of any model and a stage, and needs no type argument; one that reads what is drawn is a
 * `BoardPlugin<Stage.ViewAdapter<M>>`, over a board of that model or a stage of that state, and one that reads what only
 * a board has is a `BoardPlugin<Board.ViewAdapter<M>>`.
 */
export interface BoardPlugin<A extends Stage.ViewAdapter = Stage.ViewAdapter> {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  /**
   * What Control or Command with `key` does on the board, answering the words its live region says, or `undefined`
   * where the plugin takes no such chord. Why (M2): v1's `copy` took Control or Command with C inside the closed
   * feature union; an open plugin needs its own door to a key.
   */
  readonly chord?:
    | ((key: string, adapter: A, scheme: Look.Scheme | undefined) => Effect.Effect<string> | undefined)
    | undefined
}

/** How a build plays: `Motion.build`'s order, step and preset, and a rest between parts (M2). */
export interface BuildOptions extends Motion.BuildOptions {
  /** A rest between parts, in ms; none unless given. */
  readonly hold?: number | undefined
}

export interface Options<A extends Stage.ViewAdapter = Stage.ViewAdapter> {
  readonly scheme?: Look.Scheme | undefined
  readonly label?: string | undefined
  readonly plugins?: ReadonlyArray<BoardPlugin<A>> | undefined
  /** The board's key among its parent's boards: two boards in one view each need one. */
  readonly key?: string | undefined
}

/**
 * A board's view, to place in a parent's view with the parent's `h`. Why it answers a function of `h` (the sheet had
 * `View.Content<Msg>` outright): an Effect UI component is declared from its parent's `h` (`Component.Call`), so no
 * content exists before one; G4's `BoardView.make(board, options)` still reads as written.
 */
export declare const make: <A extends Stage.ViewAdapter>(
  board: { readonly viewAdapter: A } | A,
  options?: Options<NoInfer<A>>
) => <Msg>(h: Html.H<Msg>) => View.Content<Msg>

export declare const plugins: {
  readonly zoomHud: () => BoardPlugin
  readonly minimap: () => BoardPlugin
  readonly snapGuides: () => BoardPlugin
  readonly build: (options?: BuildOptions) => BoardPlugin
  readonly cards: (
    render: <Msg>(part: string, h: Html.H<Msg>) => Option.Option<View.Content<Msg>>
  ) => BoardPlugin
  readonly copy: (
    png: (scene: Scene.Scene, options: Png.WriteOptions) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
  ) => BoardPlugin
}
