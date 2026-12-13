/**
 * A drawing as `Diagram.Drawn`: the model, the scene, its problems and its form, and the scene as a prepared visual
 * made with no second layout, so every draw hands one on at the cost of one small record.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import type { Drawn } from "./diagramTypes.ts"

/**
 * A drawn scene as a prepared visual: its scene at rest, its size, and the box of a mark, part or group by id. It was
 * not made by `Visual.prepare`, so `Visual.evaluate` gives its scene at rest and a next preparation starts afresh.
 */
class Prepared extends Inspectable.Class implements Visual.PreparedVisual {
  readonly [Visual.PreparedTypeId] = Visual.PreparedTypeId
  readonly scene: Scene.Scene
  readonly size: { readonly width: number; readonly height: number }
  constructor(scene: Scene.Scene) {
    super()
    this.scene = scene
    this.size = { width: scene.width, height: scene.height }
  }
  boxOf(ref: Visual.Ref | string): Option.Option<Scene.Box> {
    const id = typeof ref === "string" ? ref : ref.id
    const named = Array.some(this.scene.marks, (m) => m.id === id || m.part === id || m.group === id) ||
      Array.some(this.scene.groups ?? [], (g) => g.id === id)
    return named ? Option.some(Scene.boundsOf(this.scene, [id], 0)) : Option.none()
  }
  toJSON(): unknown {
    return { _id: "PreparedVisual", type: this.scene.type, size: this.size }
  }
}

/** The scene as a prepared visual, with no second layout. */
export const preparedOf = (scene: Scene.Scene): Visual.PreparedVisual => new Prepared(scene)

/** A drawing of `model`: its scene, as a prepared visual too, its problems and its form. */
export const drawnOf = <M>(model: M, scene: Scene.Scene, problems: ReadonlyArray<Problem.Problem>): Drawn<M> => ({
  model,
  prepared: preparedOf(scene),
  scene,
  problems,
  form: scene.fit.form
})
