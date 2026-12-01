/**
 * A still board on an Effect UI page: decision 8's still picture a screen reader can read, with none of the code a
 * board a reader uses carries, for a page that only shows diagrams. Its view draws the core's still elements
 * (`Board.stillElements`): what the board draws for its room and its cards' sizes, the page's cards in their boxes,
 * and its type's words for a screen reader, with no control and nothing that moves. Its mount hears the board's room
 * and its cards' heights alone (`Browser.measure`), and its `update` keeps them as the board's does
 * (`Board.measured`). Its Model is the board's.
 *
 *   view:    Still.Still(h, { key: "pets", props: { id: "pets", type: Pie.type, state: pets } })
 *
 * NOTE: a board with nothing allowed is the same picture, and loads the board a reader uses. To take it, draw a still
 * with `Board.Board` and allow nothing.
 *
 * @since 0.1.0
 */
import { Mount, UiSchema } from "@effect/ui"
import type { View } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Predicate, Schema, Stream } from "effect"
import type { Mark } from "effect-diagram"
import { Board as Core, Model, Sizes } from "effect-diagram/board"
import { Browser } from "effect-diagram/browser"
import * as Elements from "./internal/Elements.ts"

type MarkType = Mark.Mark

export { Model } from "effect-diagram/board"

// MESSAGE

/**
 * What a still's mount tells its `update`: the room it measured across, and each of the page's cards' sizes.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const StillMessage = UiSchema.TaggedEnum({
  Measured: { width: Schema.Finite, sizes: Sizes }
})
export type StillMessage = typeof StillMessage.Type

// MOUNT

/**
 * Hears the still's room and its cards' heights while it's on the page, and nothing else.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const MeasureStill = Mount.makeStream("MeasureStill", { args: {} }, (node: unknown) =>
  node instanceof HTMLElement
    ? Browser.measured(node).pipe(Stream.map(({ width, sizes }) => StillMessage.Measured({ width, sizes })))
    : Stream.never)

// VIEW

/**
 * The page's own card for a card mark, with the state drawn and how the still shows the mark, written with the
 * still's own `h`, since the card is drawn in the still's view; undefined draws the mark itself.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Card<S> = { card(mark: MarkType, state: S, look: Core.MarkLook, h: Html.H<StillMessage>): View.Input<StillMessage, never> | undefined }["card"]

const Draws = Schema.declare((value: unknown): value is Core.Draws<unknown> => Predicate.isObject(value) && "draw" in value, { identifier: "Still.Draws" })

// A card for a state the still can't know: `never`, so a page's `Card<S>` passes for it. The props' declaration
// writes `Card` out as a plain function, whose state is checked strictly, where `Card` itself is checked both ways.
const CardOf = Schema.declare((value: unknown): value is Card<never> => typeof value === "function", { identifier: "Still.Card" })

/**
 * A still's props: its element's id, which its Model keeps from its first render, the type it draws, the state, the
 * page's cards and its class.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const StillProps = Schema.Struct({
  id: Schema.String,
  type: Draws,
  state: Schema.Unknown,
  card: Schema.optional(CardOf),
  className: Schema.optional(Schema.String)
})
export type StillProps = typeof StillProps.Type

/**
 * The still: what its type draws of the state for its room, and its type's words for a screen reader.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const Still = Html.component({ name: "Still", props: StillProps, model: Model, message: StillMessage }).make({
  init: ($) => Core.init({ id: $.props.id }),
  update: ($, { width, sizes }) => $.set(Core.measured($.model, width, sizes)),
  view: (h, model) => {
    const { type, state, card, className }: Omit<StillProps, "card"> & { readonly card?: Card<unknown> | undefined } = h.props
    const cards = card === undefined ? undefined : (mark: MarkType, drawn: unknown, look: Core.MarkLook) => card(mark, drawn, look, h)
    return Elements.element(Core.stillElements(model, { type, state }, { card: cards, className }), h).onMount(MeasureStill())
  }
})
