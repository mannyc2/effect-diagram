/**
 * Three boxes in a row on a scene of 400 by 200, three of unlike sizes, and how a frame draws one: where, how large, how
 * far turned, how much of it shows, and the group that holds it.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { isRect } from "./fixtures.ts"

/** A box 40 px square, 80 px down. */
export const rect = (id: string, x: number): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x,
  y: 80,
  width: 40,
  height: 40
})

/** `a`, `b` and `c`, their middles at 60, 200 and 340 across and 100 down. */
export const base = Scene.overlay(Scene.empty(400, 200), [rect("a", 40), rect("b", 180), rect("c", 320)])

/** A box of any size. */
export const box = (id: string, x: number, y: number, width: number, height: number): Scene.Rect => ({
  ...rect(id, x),
  y,
  width,
  height
})

/** `a` 40 by 20, `b` 60 by 30 and `c` 50 by 70, their middles at (30, 40), (130, 85) and (265, 55). */
export const uneven = Scene.overlay(Scene.empty(400, 200), [
  box("a", 10, 30, 40, 20),
  box("b", 100, 70, 60, 30),
  box("c", 240, 20, 50, 70)
])

/** A line 300 long, from (20, 150) to the right. */
export const line: Scene.Path = {
  _tag: "Path",
  id: "line",
  role: "edge",
  outline: Scene.polyline([{ x: 20, y: 150 }, { x: 320, y: 150 }])
}

/** A mark by its id. */
export const markOf = (scene: Scene.Scene | undefined, id: string) =>
  Option.getOrUndefined(Array.findFirst(scene?.marks ?? [], (m) => m.id === id))

/** The group a mark sits in directly: what an animation or a reveal poses and fades. */
export const holderOf = (scene: Scene.Scene, id: string) => {
  const m = markOf(scene, id)
  return m?.group === undefined
    ? undefined
    : Option.getOrUndefined(Array.findFirst(scene.groups ?? [], (g) => g.id === m.group))
}

/** A mark's opacity as drawn; none when it is not there. */
export const opacityOf = (scene: Scene.Scene, id: string) => {
  const m = markOf(scene, id)
  return m === undefined ? undefined : Scene.effectiveOpacity(scene, m)
}

/** To a thousandth, and never −0. */
export const rounded = (v: number) => Number.round(v, 3) + 0

/** How a frame draws a box: where its middle is, its width and height, its turn in degrees and how much of it shows. */
export const drawnAs = (scene: Scene.Scene, id: string) => {
  const m = markOf(scene, id)
  if (m === undefined || !isRect(m)) return undefined
  const map = Scene.worldTransform(scene, m)
  const at = Geometry.apply(map, Geometry.center(m))
  return {
    at: [rounded(at.x), rounded(at.y)],
    size: [rounded(m.width * Math.hypot(map[0], map[1])), rounded(m.height * Math.hypot(map[2], map[3]))],
    turn: rounded(Math.atan2(map[1], map[0]) * 180 / Math.PI),
    opacity: rounded(Scene.effectiveOpacity(scene, m))
  }
}

/** Where a frame draws the middle of a box. */
export const middleOf = (scene: Scene.Scene, id: string) => drawnAs(scene, id)?.at

/** How much of a line a frame draws, in px. */
export const lengthOf = (scene: Scene.Scene, id: string) => {
  const m = markOf(scene, id)
  return m === undefined || !Scene.isLine(m) ? undefined : rounded(Scene.length(m.outline))
}
