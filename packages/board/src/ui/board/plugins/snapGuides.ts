/**
 * `plugins.snapGuides`: while a drag's preview lines the held part up with another part, a guide line where they line
 * up. Read from the preview's scene alone: the held part's box there against each other part's that is a box (no line
 * and none of the scene's furniture, `layer.ts`) and not inside it. A line is an edge or a centre of each, across or
 * down, equal within half a screen px (half a px over the camera's zoom, in the scene's units); it runs over both boxes.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Schema from "effect/Schema"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { isDragging } from "../../../internal/stage/stageTypes.ts"
import { boxesOf } from "../../drawing/parts.ts"
import type { BoardPlugin } from "../definition.ts"
import { Seen, type Viewed, ViewedSchema } from "../seen.ts"
import { isBoxed, overScene } from "./layer.ts"

/**
 * A guide: `x` a line down at `at` from `from` to `to`, `y` a line across. In the scene's units.
 * @stability experimental
 */
export interface Guide {
  readonly axis: "x" | "y"
  readonly at: number
  readonly from: number
  readonly to: number
}

/** A box's lines along an axis: its near edge, its centre and its far edge. */
const linesOf = (b: Scene.Box, axis: Guide["axis"]) =>
  axis === "x" ? [b.x, b.x + b.width / 2, b.x + b.width] : [b.y, b.y + b.height / 2, b.y + b.height]

/** Where a box runs across a line along an axis: down for `x`, across for `y`. */
const spanOf = (b: Scene.Box, axis: Guide["axis"]) =>
  axis === "x" ? [b.y, b.y + b.height] as const : [b.x, b.x + b.width] as const

const within = (inner: Scene.Box, outer: Scene.Box) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

/**
 * The guides for a part held in a scene, the camera at `zoom`: each line of another part that one of the held part's
 * lies on, within half a screen px, once, running over every box that lines up on it.
 * @stability experimental
 */
export const guidesOf = (scene: Scene.Scene, held: string, zoom: number): ReadonlyArray<Guide> => {
  const boxes = boxesOf(scene)
  const mine = boxes.get(held)?.box
  if (mine === undefined) return []
  const near = 0.5 / (globalThis.Number.isFinite(zoom) && zoom > 0 ? zoom : 1)
  const others = Array.filter(
    [...boxes],
    ([part, p]) => part !== held && isBoxed(p.role) && !within(p.box, mine)
  )
  const found = new Map<string, Guide>()
  for (const [, { box }] of others) {
    for (const axis of ["x", "y"] as const) {
      for (const at of linesOf(box, axis)) {
        if (!Array.some(linesOf(mine, axis), (line) => Math.abs(line - at) <= near)) continue
        const key = `${axis}:${at}`
        const was = found.get(key)
        const a = spanOf(mine, axis)
        const b = spanOf(box, axis)
        found.set(key, {
          axis,
          at,
          from: Math.min(a[0], b[0], was?.from ?? Infinity),
          to: Math.max(a[1], b[1], was?.to ?? -Infinity)
        })
      }
    }
  }
  return [...found.values()]
}

const GUIDE = "stroke:var(--ed-accent,#3764cd);stroke-width:1;vector-effect:non-scaling-stroke"

const SnapGuidesDef = /*#__PURE__*/ Html.component({
  name: "BoardSnapGuides",
  props: /*#__PURE__*/ Schema.Struct({ adapter: ViewedSchema }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { board: { provider: Seen, select: (_model, props) => props.adapter } }
})

const SnapGuides = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ SnapGuidesDef.make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const seen = h.reads.board
      const drag = seen.state.interaction
      const guides = isDragging(drag) ? guidesOf(drag.preview.scene, drag.part, seen.state.camera.zoom) : []
      return overScene(
        h,
        seen,
        "ed-guides",
        Array.map(guides, (g) => {
          const at = Svg.num(g.at)
          const from = Svg.num(g.from)
          const to = Svg.num(g.to)
          const ends = g.axis === "x" ? { x1: at, y1: from, x2: at, y2: to } : { x1: from, y1: at, x2: to, y2: at }
          return h.line.key(`${g.axis}:${at}`).attrs({ ...ends, "data-ed-guide": g.axis, style: GUIDE })
        })
      )
    }
  }),
  AtomRegistry.layer
)

// One for every call, so `snapGuides()` again is the same plugin to `BoardView.make`'s memo.
const overlay = <Msg>(h: Html.H<Msg>, adapter: Viewed) => SnapGuides(h, { props: { adapter } })

/**
 * Guide lines over the board while a drag's preview lines the held part up with another part.
 * @stability experimental
 */
export const snapGuides = <M>(): BoardPlugin<M> => ({ id: "snapGuides", overlay })
