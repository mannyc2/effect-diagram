/**
 * The live board's definition, which its update slices, view and subscriptions are typed against (`DiagramBoardDef`):
 * its props, Model and messages. The session rides in the props through `Schema.declare`, as do the features a page
 * passes, each a value that carries its code.
 */
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import type * as Board from "../../Board.ts"
import { type Viewed, viewOf } from "../../internal/board/board.ts"
import type * as Look from "../../Look.ts"
import type * as Motion from "../../Motion.ts"
import type * as Scene from "../../Scene.ts"
import type { Gestures } from "./gestures.ts"
import { LiveMessage, Scheme } from "./messages.ts"
import type { Zoom, zoomed } from "./zoom.ts"

/** What the view needs of a board; a `Board` is one, whatever its model, and `viewOf` reads the rest. */
export interface Session {
  readonly input: (event: Board.Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void>
}
const isSession = (u: unknown): u is Session => typeof u === "object" && u !== null && viewOf(u) !== undefined

/**
 * A part of the live board a page passes under its name only when it uses it (`zoom`, `build`, `cards` and `copy`
 * make them), so a board that never zooms, builds, shows cards or copies loads none of their code.
 * @stability experimental
 */
export interface BoardFeature<Name extends string> {
  readonly _tag: Name
}

export type CopyFn = (v: Viewed, scheme: Look.Scheme | undefined) => Effect.Effect<LiveMessage>

/**
 * What a feature adds to the live board: its value carries its code, which only the view reads.
 * @stability experimental
 */
export interface Code {
  readonly zoomed?: typeof zoomed
  readonly gestures?: typeof Gestures
  readonly walk?: (scene: Scene.Scene) => Motion.Timeline
  readonly cards?: <Msg>(h: Html.H<Msg>, scene: Scene.Scene, z: Zoom) => ReadonlyArray<View.Content<Msg>>
  readonly copy?: CopyFn
}
/**
 * A feature of the live board, its code carried in its value.
 * @stability experimental
 */
export const featureOf = <Name extends string>(_tag: Name, code: Code): BoardFeature<Name> => ({ _tag, ...code })
const isFeature = <Name extends string>(u: unknown): u is BoardFeature<Name> & Code =>
  typeof u === "object" && u !== null && "_tag" in u
const optFeature = <Name extends string>(expected: string) =>
  Schema.optional(Schema.declare(isFeature<Name>, { expected }))

const LiveProps = /*#__PURE__*/ Schema.Struct({
  board: /*#__PURE__*/ Schema.declare(isSession, { expected: "Board" }),
  scheme: /*#__PURE__*/ Schema.optional(Scheme),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  zoom: /*#__PURE__*/ optFeature<"Zoom">("zoom"),
  build: /*#__PURE__*/ optFeature<"Build">("build"),
  cards: /*#__PURE__*/ optFeature<"Cards">("cards"),
  copy: /*#__PURE__*/ optFeature<"Copy">("copy")
})

/**
 * The live board component's definition, which `BoardView` writes once `make` finishes it (`./component.ts`).
 * @stability experimental
 */
export const DiagramBoardDef = /*#__PURE__*/ Html.component({
  name: "DiagramBoard",
  props: LiveProps,
  model: /*#__PURE__*/ Schema.Struct({
    seen: Schema.Finite,
    zoom: /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, scale: Schema.Finite }),
    pan: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite })
    ),
    walk: /*#__PURE__*/ Schema.optional(Schema.Finite),
    /** The part the live region last named as selected, and its words. */
    last: /*#__PURE__*/ Schema.optional(Schema.String),
    said: Schema.String,
    /** The part a drag held at the last change, and the words of what a drop would land on (none: it goes back). */
    held: /*#__PURE__*/ Schema.optional(Schema.String),
    lands: /*#__PURE__*/ Schema.optional(Schema.String)
  }),
  message: LiveMessage
})
