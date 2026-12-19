/**
 * The board's view: the scene on screen under the board's camera (or every form, switched by container queries, until
 * the box is measured), marked by the selection and the drag; the plugins' layers over the drawing and their toolbar
 * beside the board; the keys and focus on the board's box, and the one mount that takes the pointer, the wheels the
 * board's `wheelBehavior` makes its own, a pinch and the box's size, its gestures mapped to the view's messages.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { isDragging } from "../../internal/stage/stageTypes.ts"
import { attrThemeStyle, forms } from "../drawing/forms.ts"
import { ATTRIBUTE_SCHEME, type Marking, type Options, svgOf, titleOf, UNMARKED } from "../drawing/marks.ts"
import { HIDDEN, said } from "../drawing/said.ts"
import { BoardViewDef, type Placed } from "./definition.ts"
import { Gesture, TrackGestures } from "./gestures.ts"
import { BoardViewMessage, Keys } from "./messages.ts"
import { transformOf } from "./plane.ts"
import type { Seen, Viewed } from "./seen.ts"
import { matchChord } from "./update.ts"
import { tied } from "./words.ts"

const FADED = 0.2

/** A key on the board's box as the board's: the walk, the pick and the drop, and the camera's. Tab stays the page's. */
const keyOf = (key: string, shift: boolean): BoardViewMessage | undefined => {
  const k = key === " " ? "Space" : key
  return Option.match(Array.findFirst(Keys, (x) => x === k), {
    onNone: () => undefined,
    onSome: (board) => BoardViewMessage.PressedKey({ key: board, shift })
  })
}

const onFocusedLink = (): boolean =>
  typeof document !== "undefined" && document.activeElement?.closest?.("a[href]") != null

/** A pointer's point for its message, with its event's time where the mount gave one. */
const pointOf = (
  { x, y, pointer, t }: {
    readonly x: number
    readonly y: number
    readonly pointer: number
    readonly t?: number | undefined
  }
) => t === undefined ? { x, y, pointer } : { x, y, pointer, t }

/** The message of a gesture on the board's box. */
const messageOf = /*#__PURE__*/ Gesture.$match({
  Down: (g) => BoardViewMessage.PressedPointer(pointOf(g)),
  Move: (g) =>
    BoardViewMessage.MovedPointer(g.coalesced === undefined ? pointOf(g) : { ...pointOf(g), coalesced: g.coalesced }),
  Up: (g) => BoardViewMessage.ReleasedPointer(pointOf(g)),
  Cancel: (g) => BoardViewMessage.CancelledPointer(pointOf(g)),
  Wheel: ({ x, y, deltaX, deltaY, ctrl, meta }) => BoardViewMessage.Wheeled({ x, y, deltaX, deltaY, ctrl, meta }),
  Pinch: ({ x, y, scale }) => BoardViewMessage.Pinched({ x, y, scale }),
  Measured: ({ width, sizes }) => BoardViewMessage.MeasuredBoard({ width, sizes })
})

/**
 * The picture a film shows over the board, on its host's screen (`Board.host`): in the drawing's space and under its
 * camera, without the film's own camera (a host draws the lines over its own page), hidden from readers and taking no
 * pointer.
 */
const filmOver = <Msg>(h: Html.H<Msg>, seen: Seen, o: Options) =>
  Option.match(seen.shown, {
    onNone: () => undefined,
    onSome: (picture) => {
      const scene = seen.onScreen
      return h.div.attrs({
        class: "ed-film",
        "aria-hidden": "true",
        style: "position:absolute;inset:0;pointer-events:none"
      })
        .children(
          svgOf(h, { ...picture, width: scene.width, height: scene.height, fit: scene.fit, camera: undefined }, {
            scheme: o.scheme,
            desc: false,
            fill: true,
            live: { marking: UNMARKED, ring: [], transform: o.live?.transform }
          })
        )
    }
  })

/** Whether the drawing is wider than the box it was given, which then scrolls it. */
const scrolls = (scene: Scene.Scene) =>
  scene.fit.given !== undefined && scene.width * scene.fit.scale > scene.fit.given + 0.5

/**
 * How the board marks its parts: the selection pinned and what it ties, the part held, the parts that move. While a
 * part is held, the pointer can carry it past the scene's edge (`Drag.withFloating`: it never leaves the pointer), so
 * nothing cuts what leaves the drawing (`uncut`) where the drawing fits its box and its camera is at home; a zoomed or
 * panned drawing is a window onto the scene, and one wider than its box scrolls in it, each cut at its edge.
 */
const optionsOf = (v: Viewed, seen: Seen, label: string | undefined, scheme: Look.Scheme | undefined): Options => {
  const s = seen.state
  const drag = isDragging(s.interaction) ? s.interaction : undefined
  const pinned = drag ? [] : s.selection
  const lit = pinned.length ? new Set(Array.flatMap(pinned, (p) => [...tied(s.scene, p)])) : undefined
  const parts = new Map(Array.map(s.selection, (part) => [part, "selected"]))
  if (drag) parts.set(drag.part, "dragging")
  const marking: Marking = {
    fade: (part) => (!lit || !part || lit.has(part) ? 1 : FADED),
    grab: (part) => part !== undefined && v.moves(part),
    held: drag?.part
  }
  const transform = transformOf(s)
  const uncut = drag !== undefined && transform === undefined && s.width !== undefined && !scrolls(seen.onScreen)
  return { label, scheme, parts, fill: true, desc: false, uncut, live: { marking, ring: pinned, transform } }
}

/** Each plugin's layer over the drawing, in the drawing's box, taking no pointer but where the plugin's own parts do. */
const overlaysOf = <Msg>(h: Html.H<Msg>, plugins: ReadonlyArray<Placed>) =>
  Array.flatMap(plugins, (p) =>
    p.overlay === undefined ? [] : [
      h.div.key(`ed-plugin:${p.id}`).attrs({
        class: "ed-overlay",
        "data-ed-plugin": p.id,
        style: "position:absolute;inset:0;pointer-events:none"
      }).children(p.overlay(h))
    ])

/** The plugins' toolbar, beside the board's box so its buttons keep their own keys; none without one. */
const toolbarOf = <Msg>(h: Html.H<Msg>, plugins: ReadonlyArray<Placed>) => {
  const tools = Array.flatMap(plugins, (p) =>
    p.toolbar === undefined ? [] : [
      h.div.key(`ed-tool:${p.id}`).attrs({ "data-ed-plugin": p.id, style: "display:contents" }).children(p.toolbar(h))
    ])
  return tools.length === 0 ? undefined : h.div.attrs({
    class: "ed-toolbar",
    role: "toolbar",
    style: "display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding-block:4px"
  }).children(tools)
}

/**
 * The scheme the board's box gives a plugin that draws in `auto`'s colours (`Options.inherit`); under `attribute`, dark
 * beneath a dark `data-theme` as the drawing is.
 */
const COLOR_SCHEME = { light: "light", dark: "dark", attribute: ATTRIBUTE_SCHEME, auto: "light dark" } as const

/** The drawing: the plane under the camera with the plugins' layers, or every form until the box is measured. */
const drawingOf = <Msg>(h: Html.H<Msg>, v: Viewed, seen: Seen, o: Options, plugins: ReadonlyArray<Placed>) => {
  const scene: Scene.Scene = seen.onScreen
  const naturalW = scene.width * scene.fit.scale
  const minW = scrolls(scene) ? `min-width:${Svg.num(naturalW)}px;` : ""
  // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
  return seen.state.width === undefined
    ? forms(h, v.forms(), o)
    : h.div.attrs({
      class: "ed-plane",
      style: `position:relative;max-width:${Svg.num(naturalW)}px;${minW}overflow:${o.uncut ? "visible" : "hidden"}`
    }).children(svgOf(h, scene, o), filmOver(h, seen, o), overlaysOf(h, plugins))
}

/**
 * The board: its drawing, the live region and the description, on a box that takes the keys and the gestures; the
 * plugins' toolbar beside it.
 * @stability experimental
 */
export const view = /*#__PURE__*/ BoardViewDef.view((h, model) => {
  const { adapter: v, label, scheme, plugins } = h.props
  const seen = h.reads.board
  const s = seen.state
  const o = optionsOf(v, seen, label, scheme)
  const drag = isDragging(s.interaction)
  // A drawing wider than the box scrolls across in it; nothing scrolls it up or down, so a wheel or a swipe the board
  // does not take goes on to the page (`overflow-x:auto` alone makes `overflow-y` auto, and the live region and the
  // description at the box's foot overflow it by a px).
  const style = `position:relative;${
    o.uncut ? "" : "overflow-x:auto;overflow-y:hidden;"
  }container-type:inline-size;color-scheme:${COLOR_SCHEME[scheme ?? "light"]}${drag ? ";user-select:none" : ""}`
  // Focus from the keyboard says how the keys walk only when at least one part of the scene drawn moves.
  const moves = () => Array.some([...Drag.mainMarks(s.scene).keys()], v.moves)
  const chorded = (key: string) => matchChord(plugins, key, scheme, true)
  const box = h.div.attrs({
    class: "ed-board",
    style,
    tabindex: "0",
    role: "application",
    "aria-roledescription": "diagram board",
    "aria-label": titleOf(seen.onScreen, label)
  }).on("keydown", ({ key, shift, ctrl, alt, meta }) => {
    // Control or Command with a key a plugin takes (Shift and Alt left to the browser), as the key's letter.
    if (ctrl || meta) {
      const chord = String.toLowerCase(key)
      return !shift && !alt && chorded(chord) ? BoardViewMessage.PressedChord({ key: chord }) : undefined
    }
    if (key === "Enter" && onFocusedLink()) return undefined
    return keyOf(key, shift)
  }, { preventDefault: true })
    .on("focus", ({ focusVisible }) => (focusVisible && moves() ? BoardViewMessage.FocusedBoard() : undefined))
    .onMount(TrackGestures({ wheelBehavior: v.wheelBehavior }).pipe(Mount.map(messageOf)))
    .children(
      drawingOf(h, v, seen, o, plugins),
      attrThemeStyle(h, scheme),
      h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
      said(h, seen.onScreen)
    )
  const toolbar = toolbarOf(h, plugins)
  return toolbar === undefined ? box : h.div.attrs({ class: "ed-board-frame" }).children(box, toolbar)
})
