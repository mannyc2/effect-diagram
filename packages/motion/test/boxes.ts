/** Three boxes in a row on a scene of 400 by 200, and how a frame draws one: the group that holds it, and how much it shows. */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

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
