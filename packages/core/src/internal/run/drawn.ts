/** A drawing as `Diagram.Drawn` gives it: its scene stands as a prepared visual too, so each draw hands one on. */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import type { Drawn } from "./diagramTypes.ts"

/** The groups a scene names, its own and its marks', read once a scene. */
const groupNames: (scene: Scene.Scene) => ReadonlySet<string> = /*#__PURE__*/ memoize((scene: Scene.Scene) => {
  const names = new Set(Array.map(scene.groups ?? [], (g) => g.id))
  for (const m of scene.marks) if (m.group !== undefined) names.add(m.group)
  return names
})

/**
 * A drawn scene as a prepared visual: its scene at rest, its size, and the box of a mark, part or group by id. It was
 * not made by `Visual.prepare`, so `Visual.evaluate` gives its scene at rest and a next preparation starts afresh.
 */
class PreparedScene extends Inspectable.Class implements Visual.PreparedVisual {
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
    const named = Option.isSome(Scene.find(this.scene, id)) ||
      Scene.ofPart(this.scene, id).length > 0 ||
      groupNames(this.scene).has(id)
    return named ? Option.some(Scene.boundsOf(this.scene, [id], 0)) : Option.none()
  }
  toJSON(): unknown {
    return { _id: "PreparedVisual", type: this.scene.type, size: this.size }
  }
}

/** The scene as a prepared visual, with no second layout. */
export const preparedOf = (scene: Scene.Scene): Visual.PreparedVisual => new PreparedScene(scene)

/** A drawing of `model`: its scene, as a prepared visual too, its problems and its form. */
export const drawnOf = <M>(model: M, scene: Scene.Scene, problems: ReadonlyArray<Problem.Problem>): Drawn<M> => ({
  model,
  prepared: preparedOf(scene),
  scene,
  problems,
  form: scene.fit.form
})
