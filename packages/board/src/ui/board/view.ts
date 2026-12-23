/**
 * The board's view: the scene on screen under the board's camera (or every form, switched by container queries, until
 * the box is measured), marked by the selection and the drag; the plugins' layers over the drawing and their toolbar
 * beside the board; focus on the board's box, and the one mount that gives the board its input (`gestures.ts`). Finished
 * here as a component, with the atom registry its reads of the board need, so a page provides nothing.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as String from "effect/String"
import { Component } from "effect/ui"
import type { Html } from "effect/ui/html"
import { baseId, PICKED } from "../../internal/board/words.ts"
import { isDragging } from "../../internal/stage/stageTypes.ts"
import { attrThemeStyle, forms } from "../drawing/forms.ts"
import { ATTRIBUTE_SCHEME, type Marking, type Options, svgOf, titleOf, UNMARKED } from "../drawing/marks.ts"
import { boxesOf } from "../drawing/parts.ts"
import { HIDDEN, said } from "../drawing/said.ts"
import { memo } from "../memo.ts"
import { BoardViewDef, BoardViewMessage, type Placed } from "./definition.ts"
import { TakeInput } from "./gestures.ts"
import { transformOf } from "./plane.ts"
import type { Seen, Viewed } from "./seen.ts"

const FADED = 0.2

const contains = (outer: Scene.Box, inner: Scene.Box) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height

/** The parts a pin keeps lit: the part, the lines that touch it (stripping `#N` duplicate suffix, #18), its holders. */
const tiesOf = (scene: Scene.Scene, part: string): ReadonlySet<string> => {
  const keep = new Set([part])
  const all = boxesOf(scene)
  const partBase = baseId(part)
  const partEnds = String.split(partBase, "->")
  const box = all.get(part)?.box
  for (const [key, { role, box: b }] of all) {
    const id = baseId(key)
    const [from, to] = String.split(id, "->")
    const touches = to !== undefined ? from === partBase || to === partBase : partEnds.includes(id)
    if (touches || ((role === "group" || role === "lane") && box !== undefined && contains(b, box))) keep.add(key)
  }
  for (const key of [...keep]) {
    const [from, to] = String.split(baseId(key), "->")
    if (to !== undefined && key !== part) {
      for (const k of all.keys()) if (baseId(k) === from || baseId(k) === to) keep.add(k)
    }
  }
  for (const m of scene.marks) if (m.part !== undefined && m.parts?.includes(part)) keep.add(m.part)
  return keep
}

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const ties = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, ReadonlySet<string>>>()
const tied = (scene: Scene.Scene, part: string) =>
  memo(memo(ties, scene, () => new Map()), part, () => tiesOf(scene, part))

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
const view = /*#__PURE__*/ BoardViewDef.view((h, model) => {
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
  const box = h.div.attrs({
    class: "ed-board",
    style,
    tabindex: "0",
    role: "application",
    "aria-roledescription": "diagram board",
    "aria-label": titleOf(seen.onScreen, label)
  }).on(
    "focus",
    ({ focusVisible }) =>
      focusVisible && moves() ? BoardViewMessage.Said({ words: `Arrow keys choose a part. ${PICKED}` }) : undefined
  )
    .onMount(TakeInput(h.props))
    .children(
      drawingOf(h, v, seen, o, plugins),
      attrThemeStyle(h, scheme),
      h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
      said(h, seen.onScreen)
    )
  const toolbar = toolbarOf(h, plugins)
  return toolbar === undefined ? box : h.div.attrs({ class: "ed-board-frame" }).children(box, toolbar)
})

/**
 * The board's view, which `BoardView.make` writes: it starts saying nothing, and says what the board says from then on.
 * @stability experimental
 */
export const BoardView = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ BoardViewDef.make({
    init: () => ({ said: "" }),
    update: /*#__PURE__*/ BoardViewDef.update({ Said: ($, { words }) => $.evolve({ said: words }) }),
    view
  }),
  AtomRegistry.layer
)
