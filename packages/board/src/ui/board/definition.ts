/**
 * The live board's definition, which its update slices, view and subscriptions are typed against (`DiagramBoardDef`):
 * its props, Model and messages. The session rides in the props through `Schema.declare`, as do the features a page
 * passes, each a value that carries its code.
 */
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import type * as Board from "../../Board.ts"
import type { TrackGestures } from "./gestures.ts"
import { DiagramBoardMessage, Scheme } from "./messages.ts"
import type { Zoom, zoomed } from "./zoom.ts"

/**
 * What the view reads of a board's adapter (`Board.viewAdapter`), whatever the board's model: the members that name no
 * model, and the state as it stands (its `SubscriptionRef`'s value).
 */
export interface Viewed extends Omit<Board.ViewAdapter<unknown>, "state" | "snapshot"> {
  readonly state: { readonly value: Board.State<unknown> }
}

/** What the view needs of a board: its view adapter, the only part of a board it reads. A `Board` is one. */
export interface Session {
  readonly viewAdapter: Viewed
}
const isSession = (u: unknown): u is Session =>
  Predicate.hasProperty(u, "viewAdapter") && Predicate.isObject(u.viewAdapter)

/**
 * A part of the live board a page passes under its name only when it uses it (`zoom`, `build`, `cards` and `copy`
 * make them), so a board that never zooms, builds, shows cards or copies loads none of their code.
 * @stability experimental
 */
export interface BoardFeature<Name extends string> {
  readonly _tag: Name
}

export type CopyFn = (v: Viewed, scheme: Look.Scheme | undefined) => Effect.Effect<DiagramBoardMessage>

/**
 * What a feature adds to the live board: its value carries its code, which only the view reads.
 * @stability experimental
 */
export interface Code {
  readonly zoomed?: typeof zoomed
  readonly gestures?: typeof TrackGestures
  readonly walk?: (scene: Scene.Scene) => Motion.Timeline
  readonly cards?: <Msg>(h: Html.H<Msg>, scene: Scene.Scene, z: Zoom) => ReadonlyArray<View.Content<Msg>>
  readonly copy?: CopyFn
}
/**
 * A feature of the live board, its code carried in its value.
 * @stability experimental
 */
export const featureOf = <Name extends string>(_tag: Name, code: Code): BoardFeature<Name> => ({ _tag, ...code })
const isFeature = <Name extends string>(u: unknown): u is BoardFeature<Name> & Code => Predicate.hasProperty(u, "_tag")
const optFeature = <Name extends string>(expected: string) =>
  Schema.optional(Schema.declare(isFeature<Name>, { expected }))

/**
 * The live board's props: the session, the scheme and label it is drawn with, and the features the page passes.
 * @stability experimental
 */
export const DiagramBoardProps = /*#__PURE__*/ Schema.Struct({
  board: /*#__PURE__*/ Schema.declare(isSession, { expected: "Board" }),
  scheme: /*#__PURE__*/ Schema.optional(Scheme),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  zoom: /*#__PURE__*/ optFeature<"Zoom">("zoom"),
  build: /*#__PURE__*/ optFeature<"Build">("build"),
  cards: /*#__PURE__*/ optFeature<"Cards">("cards"),
  copy: /*#__PURE__*/ optFeature<"Copy">("copy")
})

/**
 * The live board's Model: a change counter (the session's state is read from the props, so each change must change
 * the Model), the view's zoom and a pan in progress, how far a build has played, the live region's words, and what the
 * session's last change said that later messages read.
 * @stability unstable
 */
export const DiagramBoardModel = /*#__PURE__*/ Schema.Struct({
  seen: Schema.Finite,
  zoom: /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, scale: Schema.Finite }),
  pan: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite })
  ),
  walk: /*#__PURE__*/ Schema.optional(Schema.Finite),
  /** The part the live region last named as selected, and its words. */
  last: /*#__PURE__*/ Schema.optional(Schema.String),
  said: Schema.String,
  /** The words of what a drop would land on (none: it goes back). */
  lands: /*#__PURE__*/ Schema.optional(Schema.String),
  /** The size of the scene on screen at the last change, which bounds the zoom. */
  size: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
  /** How long the page's build plays on the scene at the last change. */
  length: /*#__PURE__*/ Schema.optional(Schema.Finite)
})

/**
 * The live board component's definition, which `BoardView` writes once `make` finishes it (`./component.ts`).
 * @stability experimental
 */
export const DiagramBoardDef = /*#__PURE__*/ Html.component({
  name: "DiagramBoard",
  props: DiagramBoardProps,
  model: DiagramBoardModel,
  message: DiagramBoardMessage
})
