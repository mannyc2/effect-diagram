/**
 * The board's view's definition (`BoardView.make`), which its update, view and mount are typed against: its props,
 * Model and message, and what a plugin is. The board's view adapter rides in the props through
 * `Schema.declare`, never serialized, as do the page's plugins, each placed over that adapter by `make`.
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import type { ViewAdapter } from "../../internal/stage/stageTypes.ts"
import { keyed, memoAll } from "../memo.ts"
import { AdapterSchema, Heard, Seen } from "./seen.ts"

/**
 * A piece of a board's or a stage's view: what it draws over the drawing (`overlay`, in its box) and beside it
 * (`toolbar`), from the view adapter alone, and what Control or Command with a key does there (`chord`): the words the
 * live region says once it is done, or none where the plugin leaves that key. It names the adapter it reads: one that
 * needs no more than every drawing gives (`Stage.ViewAdapter`, as the library's own do) fits every board and stage, one
 * that reads what is drawn is a `BoardPlugin<Stage.ViewAdapter<M>>`, over a board of that model or a stage of that state,
 * and one that reads what only a board has is a `BoardPlugin<Board.ViewAdapter<M>>`.
 * @stability experimental
 */
export interface BoardPlugin<A extends ViewAdapter = ViewAdapter> {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  readonly chord?:
    | ((key: string, adapter: A, scheme: Look.Scheme | undefined) => Effect.Effect<string> | undefined)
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
export const placedOf = <A extends ViewAdapter>(plugin: BoardPlugin<A>, adapter: A): Placed => {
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
 * its id and members: so `plugins.zoomHud()` made again is the same, and a page that calls `BoardView.make` on every
 * render gives the view the same props. A plugin made with arguments (`build`, `cards`, `copy`) is the same only when
 * the page keeps it.
 * @stability experimental
 */
export const placedAll = <A extends ViewAdapter>(adapter: A, plugins: ReadonlyArray<BoardPlugin<A>>) =>
  memoAll(
    placings,
    [adapter, ...Array.flatMap(plugins, (p) => [p.id, p.overlay, p.toolbar, p.chord])],
    () => Array.map(plugins, (plugin) => placedOf(plugin, adapter))
  )

const Scheme = /*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])

const isPlaced = (u: unknown): u is ReadonlyArray<Placed> => Array.isArray(u)

/**
 * The board's view's props: the board's adapter, the scheme and label it is drawn with, and the page's plugins.
 * @stability experimental
 */
export const BoardViewProps = /*#__PURE__*/ Schema.Struct({
  adapter: AdapterSchema,
  scheme: /*#__PURE__*/ Schema.optional(Scheme),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  plugins: /*#__PURE__*/ Schema.declare(isPlaced, { expected: "the board's plugins" })
})

/**
 * The board's view's one message: the live region's words, the board's, as it says them (`Heard`), or the view's own
 * (focus from the keyboard, a plugin's chord). Its input goes straight to the board (`gestures.ts`).
 * @stability unstable
 */
export const BoardViewMessage = /*#__PURE__*/ UiSchema.TaggedEnum({ Said: { words: Schema.String } })
export type BoardViewMessage = typeof BoardViewMessage.Type

/**
 * The board's view's definition, which `make` writes once `view.ts` finishes it. It reads the board through
 * `Seen` and hears what the board says through `Heard`, each picked by the adapter in its props: each new
 * announcement comes to the update as the words its live region says (`Said`).
 * @stability experimental
 */
export const BoardViewDef = /*#__PURE__*/ Html.component({
  name: "BoardView",
  props: BoardViewProps,
  model: /*#__PURE__*/ Schema.Struct({ said: Schema.String }),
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
