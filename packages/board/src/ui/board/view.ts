/**
 * The live board's view: the scene on screen (or every form, switched by container queries, until the box is
 * measured), marked by the selection, the drag and the zoom; the keys and focus on the board's box, and the one
 * mount that takes the pointer, the wheel, a pinch and the box's size, its gestures mapped to the board's messages.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Drag from "@effect-diagram/drag/DragV1"
import * as Svg from "@effect-diagram/render/Svg"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { pressedAt, type Viewed, viewOf } from "../../internal/board/board.ts"
import { attrThemeStyle, forms } from "../drawing/forms.ts"
import { type Marking, type Options, svgOf, titleOf } from "../drawing/marks.ts"
import { HIDDEN, said } from "../drawing/said.ts"
import { memo } from "../memo.ts"
import { DiagramBoardDef } from "./definition.ts"
import { Gesture, TrackGestures } from "./gestures.ts"
import { DiagramBoardMessage, Keys } from "./messages.ts"
import { tied } from "./words.ts"
import type { Zoom } from "./zoom.ts"

const FADED = 0.2

/** Every form of a board given no width, drawn once per diagram, look and object model with the board's text metrics. */
type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const drawings = /*#__PURE__*/ new WeakMap<object, WeakMap<object, WeakMap<object, Forms>>>()
const formsOf = (v: Viewed): Forms =>
  v.drawing((diagram, model, look, services) => {
    const compute = (): Forms =>
      Array.map(
        Effect.runSync(
          Effect.provideContext(Diagram.responsive(diagram, model, { look, min: 320, max: 1440 }), services)
        ),
        (d) => ({ from: d.from, scene: d.drawn.scene })
      )
    if (typeof model !== "object" || model === null) return compute()
    const byLook = memo(drawings, diagram, () => new WeakMap())
    const byModel = memo(byLook, look, () => new WeakMap())
    return memo(byModel, model, compute)
  })

const keyOf = (key: string, shift: boolean, zoom: boolean, scene: Scene.Scene): DiagramBoardMessage | undefined => {
  const k = key === " " ? "Space" : key
  const mid = { x: scene.width / 2, y: scene.height / 2 }
  if (zoom && (k === "+" || k === "=")) return DiagramBoardMessage.RequestedZoom({ by: 1.25, ...mid })
  if (zoom && (k === "-" || k === "_")) return DiagramBoardMessage.RequestedZoom({ by: 0.8, ...mid })
  if (zoom && k === "0") return DiagramBoardMessage.RequestedZoomReset()
  // Tab stays the browser's: focus moves on, and the arrow keys walk the parts instead.
  return Option.match(Array.findFirst(Keys, (x) => x === k), {
    onNone: () => undefined,
    onSome: (board) => DiagramBoardMessage.PressedKey({ key: board, shift })
  })
}

const onFocusedLink = (): boolean =>
  typeof document !== "undefined" && document.activeElement?.closest?.("a[href]") != null

/** The message of a gesture on the board: a press names the part it hit on the scene on screen, through the zoom. */
const messageOf = (scene: Scene.Scene, z: Zoom) =>
  Gesture.$match({
    Down: ({ x, y, pointer }) =>
      DiagramBoardMessage.PressedPointer({
        x,
        y,
        pointer,
        part: pressedAt(scene, Camera.fromSpace({ ...z, rotate: 0 }, { x, y }))
      }),
    Move: ({ x, y, pointer }) => DiagramBoardMessage.MovedPointer({ x, y, pointer }),
    Up: ({ x, y, pointer }) => DiagramBoardMessage.ReleasedPointer({ x, y, pointer }),
    Cancel: ({ x, y, pointer }) => DiagramBoardMessage.CancelledPointer({ x, y, pointer }),
    Zoom: ({ by, x, y }) => DiagramBoardMessage.RequestedZoom({ by, x, y }),
    Measured: ({ width, sizes }) => DiagramBoardMessage.MeasuredBoard({ width, sizes })
  })

/** What a film draws over the board, marked as nothing a pointer or a keyboard reaches. */
const UNMARKED: Marking = { fade: () => 1, grab: () => false, held: undefined }

/**
 * The picture a film shows over the board, on its host's screen (`Board.host`): in the drawing's space and under its
 * zoom, without the film's camera (a host draws the lines over its own page), hidden from readers and taking no
 * pointer.
 */
const filmOver = <Msg>(h: Html.H<Msg>, picture: Scene.Scene | undefined, scene: Scene.Scene, o: Options, z: Zoom) =>
  picture === undefined ? undefined : h.div.attrs({
    class: "ed-film",
    "aria-hidden": "true",
    style: "position:absolute;inset:0;pointer-events:none"
  }).children(
    svgOf(h, { ...picture, width: scene.width, height: scene.height, fit: scene.fit, camera: undefined }, {
      scheme: o.scheme,
      desc: false,
      fill: true,
      live: { marking: UNMARKED, ring: [], zoom: z }
    })
  )

/**
 * The board: its drawing, the live region and the description, on a box that takes the keys and the gestures.
 * @stability experimental
 */
export const view = /*#__PURE__*/ DiagramBoardDef.view((h, model) => {
  const { board, label, scheme, zoom: zooms } = h.props
  const v = viewOf(board)
  if (v === undefined) return h.div
  const s = v.state()
  const onScreen = v.onScreen()
  const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
  const walk = model.walk === undefined ? undefined : h.props.build?.walk?.(s.scene)
  const scene = walk ? walk.at(model.walk ?? 0) : onScreen
  const z = model.zoom
  const makeOptions = (): Options => {
    const pinned = drag ? [] : s.selection
    const lit = pinned.length ? new Set(Array.flatMap(pinned, (p) => [...tied(s.scene, p)])) : undefined
    const parts = new Map(Array.map(s.selection, (part) => [part, "selected"]))
    if (drag) parts.set(drag.part, "dragging")
    const marking: Marking = {
      fade: (part) => (!lit || !part || lit.has(part) ? 1 : FADED),
      grab: (part) => part !== undefined && v.moves(part),
      held: drag?.part
    }
    return { label, scheme, parts, fill: true, desc: false, live: { marking, ring: pinned, zoom: z } }
  }
  const o = makeOptions()
  const [over, copies] = h.props.cards?.cards?.(h, scene, z) ?? []
  const naturalW = scene.width * scene.fit.scale
  const minW = scene.fit.given !== undefined && naturalW > scene.fit.given + 0.5
    ? `min-width:${Svg.num(naturalW)}px;`
    : ""
  // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
  const drawing = s.width === undefined && !walk
    ? forms(h, formsOf(v), o)
    : h.div.attrs({
      class: "ed-plane",
      style: `position:relative;max-width:${Svg.num(naturalW)}px;${minW}overflow:hidden`
    })
      .children(
        svgOf(h, scene, o).attr("data-zoom", zooms && `${Svg.num(z.scale)} ${Svg.num(z.x)} ${Svg.num(z.y)}`),
        over,
        filmOver(h, v.shown(), scene, o, z)
      )
  const boardStyle = `position:relative;overflow-x:auto;container-type:inline-size${drag ? ";user-select:none" : ""}${
    zooms ? ";touch-action:none" : ""
  }`
  // Focus from the keyboard announces key navigation only when at least one part of the scene drawn moves.
  const moves = () => Array.some([...Drag.mainMarks(s.scene).keys()], v.moves)
  return h.div.attrs({
    class: "ed-board",
    style: boardStyle,
    tabindex: "0",
    role: "application",
    "aria-roledescription": "diagram board",
    "aria-label": titleOf(scene, label)
  }).on("keydown", ({ key, shift, ctrl, alt, meta }) => {
    if (ctrl || meta) {
      return !shift && !alt && h.props.copy !== undefined && String.toLowerCase(key) === "c"
        ? DiagramBoardMessage.PressedCopyShortcut()
        : undefined
    }
    if (key === "Enter" && onFocusedLink()) return undefined
    return keyOf(key, shift, zooms !== undefined, scene)
  }, { preventDefault: true })
    .on("focus", ({ focusVisible }) => (focusVisible && moves() ? DiagramBoardMessage.FocusedBoard() : undefined))
    .onMount((zooms?.gestures ?? TrackGestures)().pipe(Mount.map(messageOf(onScreen, z))))
    .children(
      drawing,
      attrThemeStyle(h, scheme),
      copies,
      h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
      said(h, scene)
    )
})
