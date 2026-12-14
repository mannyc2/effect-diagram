/**
 * Contract C4, `effect-diagram/BoardView` (`@effect-diagram/board/BoardView`, experimental as Effect UI is): a board's
 * view in Effect UI, over the board's public `viewAdapter` alone, with open plugins in place of v1's closed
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
import type * as Board from "./board.ts"

/**
 * A piece of a board's view: what it draws over the board and in its toolbar, from the adapter. Why generic in `M`
 * with generic makers (`plugins.minimap<M>()`), not the sheet's `BoardPlugin<any>`: the adapter's state is a
 * `SubscriptionRef`, invariant, so a `BoardPlugin<unknown>` fits no board; a maker infers `M` from the board instead.
 */
export interface BoardPlugin<M> {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>, adapter: Board.ViewAdapter<M>) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>, adapter: Board.ViewAdapter<M>) => View.Content<Msg>) | undefined
  /**
   * What Control or Command with `key` does on the board, answering the words its live region says, or `undefined`
   * where the plugin takes no such chord. Why (M2): v1's `copy` took Control or Command with C inside the closed
   * feature union; an open plugin needs its own door to a key.
   */
  readonly chord?:
    | ((
      key: string,
      adapter: Board.ViewAdapter<M>,
      scheme: Look.Scheme | undefined
    ) => Effect.Effect<string> | undefined)
    | undefined
}

/** How a build plays: `Motion.build`'s order, step and preset, and a rest between parts (M2). */
export interface BuildOptions extends Motion.BuildOptions {
  /** A rest between parts, in ms; none unless given. */
  readonly hold?: number | undefined
}

export interface Options<M> {
  readonly scheme?: Look.Scheme | undefined
  readonly label?: string | undefined
  readonly plugins?: ReadonlyArray<BoardPlugin<M>> | undefined
  /** The board's key among its parent's boards: two boards in one view each need one. */
  readonly key?: string | undefined
}

/**
 * A board's view, to place in a parent's view with the parent's `h`. Why it answers a function of `h` (the sheet had
 * `View.Content<Msg>` outright): an Effect UI component is declared from its parent's `h` (`Component.Call`), so no
 * content exists before one; G4's `BoardView.make(board, options)` still reads as written.
 */
export declare const make: <M>(
  board: Board.Board<M> | Board.ViewAdapter<M>,
  options?: Options<M>
) => <Msg>(h: Html.H<Msg>) => View.Content<Msg>

export declare const plugins: {
  readonly zoomHud: <M>() => BoardPlugin<M>
  readonly minimap: <M>() => BoardPlugin<M>
  readonly snapGuides: <M>() => BoardPlugin<M>
  readonly build: <M>(options?: BuildOptions) => BoardPlugin<M>
  readonly cards: <M>(
    render: <Msg>(part: string, h: Html.H<Msg>) => Option.Option<View.Content<Msg>>
  ) => BoardPlugin<M>
  readonly copy: <M>(
    png: (scene: Scene.Scene, options: Png.WriteOptions) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
  ) => BoardPlugin<M>
}
