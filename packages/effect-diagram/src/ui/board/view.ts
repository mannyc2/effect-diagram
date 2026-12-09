/**
 * The live board's view: the scene on screen (or every form, switched by container queries, until the box is
 * measured), marked by the selection, the drag and the zoom; the keys and focus on the board's box, and the one
 * mount that takes the pointer, the wheel, a pinch and the box's size.
 */
import * as Effect from "effect/Effect"
import * as Diagram from "../../Diagram.ts"
import { type Viewed, viewOf } from "../../internal/board/board.ts"
import { num } from "../../internal/scene/svg.ts"
import type * as Scene from "../../Scene.ts"
import { attrThemeStyle, forms } from "../drawing/forms.ts"
import { type Marking, type Options, svgOf, titleOf } from "../drawing/marks.ts"
import { HIDDEN, said } from "../drawing/said.ts"
import { memo } from "../memo.ts"
import { DiagramBoardDef } from "./definition.ts"
import { Gestures } from "./gestures.ts"
import { Keys, LiveMessage } from "./messages.ts"
import { tied } from "./words.ts"

const FADED = 0.2

/** Every form of a board given no width, drawn once per diagram, look and object model with the board's text metrics. */
type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
const drawings = /*#__PURE__*/ new WeakMap<object, WeakMap<object, WeakMap<object, Forms>>>()
const formsOf = (v: Viewed): Forms =>
  v.drawing((diagram, model, look, services) => {
    const compute = (): Forms =>
      Effect.runSync(
        Effect.provideContext(Diagram.responsive(diagram)(model, { look, min: 320, max: 1440 }), services)
      ).map((d) => ({ from: d.from, scene: d.drawn.scene }))
    if (typeof model !== "object" || model === null) return compute()
    const byLook = memo(drawings, diagram, () => new WeakMap())
    const byModel = memo(byLook, look, () => new WeakMap())
    return memo(byModel, model, compute)
  })

const keyOf = (key: string, shift: boolean, zoom: boolean, scene: Scene.Scene): LiveMessage | undefined => {
  const k = key === " " ? "Space" : key
  if (zoom && (k === "+" || k === "=")) return LiveMessage.Zoomed({ by: 1.25, x: scene.width / 2, y: scene.height / 2 })
  if (zoom && (k === "-" || k === "_")) return LiveMessage.Zoomed({ by: 0.8, x: scene.width / 2, y: scene.height / 2 })
  if (zoom && k === "0") return LiveMessage.Unzoomed()
  // Tab stays the browser's: focus moves on, and the arrow keys walk the parts instead.
  const board = Keys.find((x) => x === k)
  return board === undefined ? undefined : LiveMessage.Pressed({ key: board, shift })
}

const onFocusedLink = (): boolean =>
  typeof document !== "undefined" && document.activeElement?.closest?.("a[href]") != null

/**
 * The board: its drawing, the live region and the description, on a box that takes the keys and the gestures.
 * @stability experimental
 */
export const view = /*#__PURE__*/ DiagramBoardDef.view((h, model) => {
  const { board, label, scheme, zoom: zooms } = h.props
  const v = viewOf(board)
  if (v === undefined) return h.div
  const s = v.state()
  const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
  const walk = model.walk === undefined ? undefined : h.props.build?.walk?.(s.scene)
  const scene = walk ? walk.at(model.walk ?? 0) : v.onScreen()
  const z = model.zoom
  const makeOptions = (): Options => {
    const pinned = drag ? [] : s.selection
    const lit = pinned.length ? new Set(pinned.flatMap((p) => [...tied(s.scene, p)])) : undefined
    const parts = new Map(s.selection.map((part) => [part, "selected"]))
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
    ? `min-width:${num(naturalW)}px;`
    : ""
  // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
  const drawing = s.width === undefined && !walk
    ? forms(h, formsOf(v), o)
    : h.div.attrs({
      class: "ed-plane",
      style: `position:relative;max-width:${num(naturalW)}px;${minW}overflow:hidden`
    })
      .children(
        svgOf(h, scene, o).attr("data-zoom", zooms && `${num(z.scale)} ${num(z.x)} ${num(z.y)}`),
        over
      )
  const boardStyle = `position:relative;overflow-x:auto;container-type:inline-size${drag ? ";user-select:none" : ""}${
    zooms ? ";touch-action:none" : ""
  }`
  return h.div.attrs({
    class: "ed-board",
    style: boardStyle,
    tabindex: "0",
    role: "application",
    "aria-roledescription": "diagram board",
    "aria-label": titleOf(scene, label)
  }).on("keydown", ({ key, shift, ctrl, alt, meta }) => {
    if (ctrl || meta) {
      return !shift && !alt && h.props.copy !== undefined && key.toLowerCase() === "c"
        ? LiveMessage.Copy()
        : undefined
    }
    if (key === "Enter" && onFocusedLink()) return undefined
    return keyOf(key, shift, zooms !== undefined, scene)
  }, { preventDefault: true })
    .on("focus", ({ focusVisible }) => (focusVisible ? LiveMessage.Focused() : undefined))
    .onMount((zooms?.gestures ?? Gestures)())
    .children(
      drawing,
      attrThemeStyle(h, scheme),
      copies,
      h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
      said(h, scene)
    )
})
