/**
 * The board's view's definition (`BoardView.make`), which its update, view and subscriptions are typed against: its
 * props, Model and messages, and what a plugin is. The board's view adapter rides in the props through
 * `Schema.declare`, never serialized, as do the page's plugins, each placed over that adapter by `make`.
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import type * as Board from "../../Board.ts"
import { BoardViewMessage, Scheme } from "./messages.ts"
import { Seen, ViewedSchema } from "./seen.ts"

/**
 * A piece of a board's view: what it draws over the board (`overlay`, in the drawing's box) and beside it (`toolbar`),
 * from the board's view adapter alone, and what Control or Command with a key does on the board (`chord`): the words the
 * live region says once it is done, or none where the plugin leaves that key. Generic in `M` with generic makers
 * (`plugins.minimap<M>()`): the adapter's state is invariant, so a `BoardPlugin<unknown>` fits no board.
 * @stability experimental
 */
export interface BoardPlugin<M> {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>, adapter: Board.ViewAdapter<M>) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>, adapter: Board.ViewAdapter<M>) => View.Content<Msg>) | undefined
  readonly chord?:
    | ((
      key: string,
      adapter: Board.ViewAdapter<M>,
      scheme: Look.Scheme | undefined
    ) => Effect.Effect<string> | undefined)
    | undefined
}

/**
 * A plugin placed over its board's adapter by `make`: the same members, the adapter given, so the view, which knows
 * no model, calls them.
 * @stability experimental
 */
export interface Placed {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>) => View.Content<Msg>) | undefined
  readonly chord?: ((key: string, scheme: Look.Scheme | undefined) => Effect.Effect<string> | undefined) | undefined
}

/**
 * A plugin placed over `adapter`.
 * @stability experimental
 */
export const placedOf = <M>(plugin: BoardPlugin<M>, adapter: Board.ViewAdapter<M>): Placed => {
  const { chord, overlay, toolbar } = plugin
  return {
    id: plugin.id,
    overlay: overlay && (<Msg>(h: Html.H<Msg>) => overlay(h, adapter)),
    toolbar: toolbar && (<Msg>(h: Html.H<Msg>) => toolbar(h, adapter)),
    chord: chord && ((key, scheme) => chord(key, adapter, scheme))
  }
}

const isPlaced = (u: unknown): u is ReadonlyArray<Placed> => Array.isArray(u)

/**
 * The board's view's props: the board's adapter, the scheme and label it is drawn with, and the page's plugins.
 * @stability experimental
 */
export const BoardViewProps = /*#__PURE__*/ Schema.Struct({
  adapter: ViewedSchema,
  scheme: /*#__PURE__*/ Schema.optional(Scheme),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  plugins: /*#__PURE__*/ Schema.declare(isPlaced, { expected: "the board's plugins" })
})

/**
 * The board's view's Model: the pointer's samples counted, so the board reads them in order whatever adapter it was
 * given; the live region's words; and what the board's last change said that the next one reads (the part selected,
 * the part a drag held, where its drop would land, and the zoom the live region said).
 * @stability unstable
 */
export const BoardViewModel = /*#__PURE__*/ Schema.Struct({
  seq: Schema.Finite,
  said: Schema.String,
  /** The part the live region last named as selected. */
  last: /*#__PURE__*/ Schema.optional(Schema.String),
  /** The part a drag held at the last change. */
  held: /*#__PURE__*/ Schema.optional(Schema.String),
  /** The words of what a drop would land on (none: it goes back). */
  lands: /*#__PURE__*/ Schema.optional(Schema.String),
  /** The camera's zoom at the last change, in percent. */
  zoom: Schema.Finite
})

/**
 * The board's view's definition, which `make` writes once `component.ts` finishes it. It reads the board through
 * `Seen`, picked by the adapter in its props, and hears of each change as `ChangedBoard`.
 * @stability experimental
 */
export const BoardViewDef = /*#__PURE__*/ Html.component({
  name: "BoardView",
  props: BoardViewProps,
  model: BoardViewModel,
  message: BoardViewMessage,
  reads: {
    board: {
      provider: Seen,
      select: (_model, props) => props.adapter,
      onChange: () => BoardViewMessage.ChangedBoard()
    }
  }
})
