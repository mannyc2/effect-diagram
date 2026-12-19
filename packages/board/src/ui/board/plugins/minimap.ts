/**
 * `plugins.minimap`: the whole scene small in a corner of the board, each part a box, and on it the rectangle of the
 * scene the board's camera shows. A press on it, and the pointer carried from there, centre the camera on the point
 * (`ViewAdapter.camera`, its zoom and turn kept); it takes its own pointer (`data-ed-own`), so the board takes none of
 * it, and leaves the camera still while a part is held.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { isDragging } from "../../../internal/stage/stageTypes.ts"
import { boxesOf } from "../../drawing/parts.ts"
import { memo } from "../../memo.ts"
import type { BoardPlugin } from "../definition.ts"
import { inViewBox } from "../gestures.ts"
import { shownBox } from "../plane.ts"
import { Seen, type Viewed, ViewedSchema } from "../seen.ts"
import { isBoxed, sceneViewBox } from "./layer.ts"

const AT = { x: Schema.Finite, y: Schema.Finite }

const Message = /*#__PURE__*/ UiSchema.TaggedEnum({ PressedMap: AT })

/**
 * The minimap's pointer, each point in its viewBox (the scene's units): a press, and each move of the pointer pressed
 * there until it is let go.
 */
const TrackMinimap = /*#__PURE__*/ Mount.makeStream(
  "TrackMinimap",
  {},
  (node: unknown) =>
    Stream.callback<Scene.Point>((queue) => {
      if (typeof SVGSVGElement === "undefined" || !(node instanceof SVGSVGElement)) return Effect.void
      return Effect.acquireRelease(
        Effect.sync(() => {
          const listening = new AbortController()
          let pressed: number | undefined
          const send = (e: PointerEvent) => Queue.offerUnsafe(queue, inViewBox(node, e.clientX, e.clientY))
          const down = (e: PointerEvent) => {
            if (e.button !== 0 || pressed !== undefined) return
            pressed = e.pointerId
            try {
              node.setPointerCapture?.(e.pointerId)
            } catch {
              // Synthetic or unattached pointer events may reject capture.
            }
            send(e)
          }
          const move = (e: PointerEvent) => {
            if (e.pointerId === pressed) send(e)
          }
          const end = (e: PointerEvent) => {
            if (e.pointerId === pressed) pressed = undefined
          }
          const { signal } = listening
          node.addEventListener("pointerdown", down, { signal })
          node.addEventListener("pointermove", move, { signal })
          for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
            node.addEventListener(name, end, { signal })
          }
          return listening
        }),
        (listening) => Effect.sync(() => listening.abort())
      )
    })
)

const lookFor = (adapter: Viewed) =>
  Command.make(
    "effect-diagram/BoardView/minimap/Look",
    { args: AT },
    ({ x, y }) =>
      Effect.as(
        SubscriptionRef.update(adapter.camera, (c) => Camera.make({ x, y, zoom: c.zoom, rotate: c.rotate })),
        Component.noop
      )
  )
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache and makes a
// Command that moves the same board's camera.
const looks = /*#__PURE__*/ new WeakMap<Viewed, ReturnType<typeof lookFor>>()

const MinimapDef = /*#__PURE__*/ Html.component({
  name: "BoardMinimap",
  props: /*#__PURE__*/ Schema.Struct({ adapter: ViewedSchema }),
  model: Schema.Null,
  message: Message,
  reads: { board: { provider: Seen, select: (_model, props) => props.adapter } }
})

const STYLE = "position:absolute;right:8px;bottom:8px;width:25%;max-width:160px;height:auto;overflow:hidden;" +
  "pointer-events:auto;touch-action:none;cursor:pointer;border-radius:4px;" +
  "background:light-dark(#ffffffd9,#16161ad9);border:1px solid light-dark(#0003,#fff3)"
const PART = "fill:var(--ed-accent,#3764cd);fill-opacity:0.3"
const VIEWPORT = "fill:var(--ed-accent,#3764cd);fill-opacity:0.08;stroke:var(--ed-accent,#3764cd);stroke-width:1.5;" +
  "vector-effect:non-scaling-stroke"

const box = (b: Scene.Box) => ({
  x: Svg.num(b.x),
  y: Svg.num(b.y),
  width: Svg.num(b.width),
  height: Svg.num(b.height)
})

const Minimap = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ MinimapDef.make({
    init: () => null,
    update: {
      // A part held keeps the camera still, as the board's own camera input does.
      PressedMap: ($, at) =>
        isDragging($.reads.board.state.interaction)
          ? $.model
          : $.run(memo(looks, $.props.adapter, () => lookFor($.props.adapter)).make(at))
    },
    view: (h) => {
      const { state, onScreen } = h.reads.board
      const parts = Array.flatMap(
        [...boxesOf(onScreen)],
        ([part, p]) =>
          isBoxed(p.role) ? [h.rect.key(part).attrs({ ...box(p.box), "data-ed-part": part, style: PART })] : []
      )
      return h.svg.attrs({
        xmlns: "http://www.w3.org/2000/svg",
        class: "ed-minimap",
        viewBox: sceneViewBox(h.reads.board),
        style: STYLE,
        "data-ed-own": "",
        "aria-hidden": "true"
      }).onMount(TrackMinimap().pipe(Mount.map((at) => Message.PressedMap(at)))).children(
        parts,
        h.rect.key("ed-viewport").attrs({ ...box(shownBox(state)), "data-ed-viewport": "", style: VIEWPORT })
      )
    }
  }),
  AtomRegistry.layer
)

// One for every call, so `minimap()` again is the same plugin to `BoardView.make`'s memo.
const overlay = <Msg>(h: Html.H<Msg>, adapter: Viewed) => Minimap(h, { props: { adapter } })

/**
 * The whole scene small in the board's corner, each part a box, with the rectangle the board's camera shows; a press
 * on it centres the camera there.
 * @stability experimental
 */
export const minimap = <M>(): BoardPlugin<M> => ({ id: "minimap", overlay })
