/**
 * `plugins.cards`: the page's card for a part, drawn over its mark on the scene on screen, under the board's camera, the
 * layer letting every pointer event through to the board. Each card is measured out of sight at its mark's width, and
 * the board's gesture mount reads those sizes into `Board.resize`'s (`[data-measure]`), so the board lays each card out
 * in the room it needs.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Schema from "effect/Schema"
import { Component, View } from "effect/ui"
import { Html } from "effect/ui/html"
import { boxesOf } from "../../drawing/parts.ts"
import type { BoardPlugin } from "../definition.ts"
import { cssTransformOf } from "../plane.ts"
import { Seen, ViewedSchema } from "../seen.ts"

/**
 * The page's card for a part, or none for a part with no card.
 * @stability experimental
 */
export type Card = <Msg>(part: string, h: Html.H<Msg>) => Option.Option<View.Content<Msg>>

const isCard = (u: unknown): u is Card => Predicate.isFunction(u)

const CardsDef = /*#__PURE__*/ Html.component({
  name: "BoardCards",
  props: /*#__PURE__*/ Schema.Struct({
    adapter: ViewedSchema,
    card: /*#__PURE__*/ Schema.declare(isCard, { expected: "the page's cards" })
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { board: { provider: Seen, select: (_model, props) => props.adapter } }
})

const MEASURE = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;" +
  "pointer-events:none;contain:strict"

const Cards = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ CardsDef.make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { state, onScreen: scene } = h.reads.board
      const W = (n: number) => `${scene.width > 0 ? Svg.num((n / scene.width) * 100) : 0}%`
      const H = (n: number) => `${scene.height > 0 ? Svg.num((n / scene.height) * 100) : 0}%`
      const parts = Array.flatMap(
        [...boxesOf(scene)],
        ([part, { box }]) =>
          Option.match(h.props.card(part, h), { onNone: () => [], onSome: (shown) => [{ part, box, shown }] })
      )
      if (parts.length === 0) return View.text("")
      const place = (b: Scene.Box) =>
        `position:absolute;left:${W(b.x)};top:${H(b.y)};width:${W(b.width)};height:${H(b.height)}`
      const over = h.div.attrs({
        class: "ed-cards",
        style: `position:absolute;inset:0;pointer-events:none${cssTransformOf(state)}`
      }).children(
        Array.map(
          parts,
          ({ part, box, shown }) =>
            h.div.key(part).attrs({ class: "ed-card", "data-card": part, style: place(box) }).children(shown)
        )
      )
      const copies = h.div.attrs({ class: "ed-measure", "aria-hidden": "true", inert: "", style: MEASURE }).children(
        Array.map(parts, ({ part, box, shown }) =>
          h.div.key(part).attrs({
            "data-measure": part,
            style: `display:grid;width:${Svg.num(box.width * scene.fit.scale)}px`
          }).children(shown))
      )
      return h.div.attrs({ style: "display:contents" }).children(over, copies)
    }
  }),
  AtomRegistry.layer
)

/**
 * The page's cards over the parts: `card` for a part, drawn over its mark, each measured out of sight at its mark's
 * width into `Board.resize`'s sizes.
 * @stability experimental
 */
export const cards = <M>(card: Card): BoardPlugin<M> => ({
  id: "cards",
  overlay: (h, adapter) => Cards(h, { props: { adapter, card } })
})
