/**
 * Middles: of a box, and of a mark's box. A timeline's camera and a live timeline's velocity read them. (How two
 * scenes' marks pair lives in `@effect-diagram/morph`.)
 */
import * as Scene from "@effect-diagram/scene/Scene"

export const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
export const centre = (m: Scene.Mark): Scene.Point => middle(Scene.bounds([m]))
