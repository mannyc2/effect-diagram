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
import { keyed, memoAll } from "../memo.ts"
import { Heard } from "./heard.ts"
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

// Benign memo (PAT-19): a pure function of its keys, the adapter and each plugin's id and members, objects held weakly.
const placings = /*#__PURE__*/ keyed<ReadonlyArray<Placed>>()

/**
 * The page's plugins placed over `adapter` (`placedOf`), the same array for the same adapter and plugins, each told by
 * its id and members (L6): so `plugins.zoomHud()` made again is the same, and a view that calls `BoardView.make` on
 * every render keeps its chord Command (`update.ts`'s `chordOf`). A plugin made with arguments (`build`, `cards`,
 * `copy`) is the same only when the page keeps it.
 * @stability experimental
 */
export const placedAll = <M>(adapter: Board.ViewAdapter<M>, plugins: ReadonlyArray<BoardPlugin<M>>) =>
  memoAll(
    placings,
    [adapter, ...Array.flatMap(plugins, (p) => [p.id, p.overlay, p.toolbar, p.chord])],
    () => Array.map(plugins, (plugin) => placedOf(plugin, adapter))
  )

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
 * given, and the live region's words: the board's, as it says them (`Heard`), and the view's own (focus from the
 * keyboard, a plugin's chord). The board's words are the board's to say since M2, so the view keeps nothing of the
 * board's last change to read the next one against.
 * @stability unstable
 */
export const BoardViewModel = /*#__PURE__*/ Schema.Struct({
  seq: Schema.Finite,
  said: Schema.String
})

/**
 * The board's view's definition, which `make` writes once `component.ts` finishes it. It reads the board through
 * `Seen` and hears what the board says through `Heard`, each picked by the adapter in its props: each new
 * announcement comes to the update as the words its live region says (`Said`).
 * @stability experimental
 */
export const BoardViewDef = /*#__PURE__*/ Html.component({
  name: "BoardView",
  props: BoardViewProps,
  model: BoardViewModel,
  message: BoardViewMessage,
  reads: {
    board: { provider: Seen, select: (_model, props) => props.adapter },
    heard: {
      provider: Heard,
      select: (_model, props) => props.adapter,
      onChange: (said) => (said === undefined ? undefined : BoardViewMessage.Said({ words: said.message }))
    }
  }
})
