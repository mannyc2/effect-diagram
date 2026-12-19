/**
 * `plugins.build`: plays `Motion.build` on the board's scene from when the board mounts, each part `step` ms (400 unless
 * given) in `order`, held `hold` ms between parts, a frame at a time, paused while the tab is hidden (`Query.Visibility`).
 * While it plays, its frame covers the board's drawing, under the board's camera, and the drawing beneath hides. A
 * reader's press on the board ends it, the whole drawing at once, as does any key or press that changes what the board
 * selects or holds.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Schema from "effect/Schema"
import { Component, UiSchema, View } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import type * as Board from "../../../Board.ts"
import { isDragging } from "../../../internal/stage/stageTypes.ts"
import { svgOf, UNMARKED } from "../../drawing/marks.ts"
import { memo } from "../../memo.ts"
import type { BoardPlugin } from "../definition.ts"
import { transformOf } from "../plane.ts"
import { Seen, ViewedSchema } from "../seen.ts"

/**
 * How a build plays: `Motion.build`'s order, step and preset, and a rest between parts.
 * @stability experimental
 */
export interface BuildOptions extends Motion.BuildOptions {
  /** A rest between parts, in ms; none unless given. */
  readonly hold?: number | undefined
}

type Walk = (scene: Scene.Scene) => Motion.Timeline

/** What the board selects or holds, as the build last read it: a change of it ends the build. */
const heldOf = (s: Board.State<unknown>): string =>
  isDragging(s.interaction) ? `held:${s.interaction.part}` : `selected:${Array.join(s.selection, "\u0000")}`

/** While the build plays, the board's own drawing under it hides: a cover stands in its plane. */
const HIDE_DRAWING = ".ed-plane:has(>.ed-overlay [data-ed-cover])>svg.ed-root{visibility:hidden}"

/**
 * The build's messages: a frame, a reader's press on its cover, a change of the board, and the tab shown or hidden.
 * @stability experimental
 */
export const BuildMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  TickedFrame: { delta: Schema.Finite },
  PressedCover: {},
  ChangedBoard: {},
  ChangedVisibility: { visible: Schema.Boolean }
})
const Message = BuildMessage

const isWalk = (u: unknown): u is Walk => Predicate.isFunction(u)

const BuildDef = /*#__PURE__*/ Html.component({
  name: "BoardBuild",
  props: /*#__PURE__*/ Schema.Struct({
    adapter: ViewedSchema,
    walk: /*#__PURE__*/ Schema.declare(isWalk, { expected: "a build's timeline" })
  }),
  /**
   * How far the build has played, in ms (none once it ends), what the board selected or held when last read, and
   * whether the tab shows.
   */
  model: /*#__PURE__*/ Schema.Struct({
    at: /*#__PURE__*/ Schema.optional(Schema.Finite),
    held: Schema.String,
    visible: Schema.Boolean
  }),
  message: Message,
  reads: {
    board: {
      provider: Seen,
      select: (_model, props) => props.adapter,
      onChange: () => Message.ChangedBoard()
    }
  }
})

/**
 * The build's layer: a component over the board's adapter and the build's timeline, which `build` places.
 * @stability experimental
 */
export const Build = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ BuildDef.make({
    init: ($) => ({ at: 0, held: heldOf($.props.adapter.state.value), visible: true }),
    update: {
      // A frame comes back from a hidden tab as one long one: a step of at most 100 ms. A hidden tab's frames, from a
      // host that sends them still, play nothing.
      TickedFrame: ($, { delta }) => {
        if (!$.model.visible) return $.model
        const at = ($.model.at ?? 0) + Math.min(delta, 100)
        const length = $.props.walk($.reads.board.state.scene).durationMs
        return $.evolve({ at: at >= length ? undefined : at })
      },
      PressedCover: ($) => $.evolve({ at: undefined }),
      ChangedBoard: ($) => {
        const held = heldOf($.reads.board.state)
        return $.evolve({ held, at: (at) => (held === $.model.held ? at : undefined) })
      },
      ChangedVisibility: ($, { visible }) => $.evolve({ visible })
    },
    // While it plays: whether the tab shows, and the frames while it does.
    subscriptions: ($) => [
      $.model.at !== undefined && HtmlSubscription.onVisibility((visible) => Message.ChangedVisibility({ visible })),
      $.model.at !== undefined && $.model.visible &&
      HtmlSubscription.onAnimationFrame((delta) => Message.TickedFrame({ delta }))
    ],
    view: (h, model) => {
      if (model.at === undefined) return View.text("")
      const { state } = h.reads.board
      const frame = h.props.walk(state.scene).at(model.at)
      // In `auto`'s colours, without a scheme of its own: the board's box gives it the board's.
      const drawn = svgOf(h, frame, {
        scheme: "auto",
        inherit: true,
        fill: true,
        desc: false,
        live: { marking: UNMARKED, ring: [], transform: transformOf(state) }
      })
      return h.div.attrs({
        class: "ed-build",
        "data-ed-cover": "",
        "aria-hidden": "true",
        style: "position:absolute;inset:0;pointer-events:auto"
      }).on("pointerdown", ({ button }) => (button === 0 ? Message.PressedCover() : undefined))
        .children(h.el("style").children(HIDE_DRAWING), drawn)
    }
  }),
  AtomRegistry.layer
)

/**
 * A build on the board's scene: `Motion.build` played from when the board mounts, each part `step` ms (400 unless
 * given) in `order`, held `hold` ms between parts; a reader's press, or a key that selects or picks up, ends it.
 * @stability experimental
 */
export const build = <M>(options?: BuildOptions): BoardPlugin<M> => {
  // Benign memo (PAT-19): a pure function of its key, the scene, for this build's options.
  const walks = new WeakMap<Scene.Scene, Motion.Timeline>()
  const hold = options?.hold ?? 0
  const held = (s: Motion.Step, i: number): ReadonlyArray<Motion.Step> =>
    i < 2 || hold <= 0 ? [s] : [{ _tag: "Hold", duration: hold }, s]
  const walk: Walk = (scene) =>
    memo(walks, scene, () => Motion.timeline(Array.flatMap(Motion.build(scene, options).steps, held)))
  return { id: "build", overlay: (h, adapter) => Build(h, { props: { adapter, walk } }) }
}
