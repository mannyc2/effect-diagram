// The same transition for a reader who asks for less motion. `Motion.reduced` keeps both ends and the duration;
// movement and large scaling become cross-fades (150 ms by default), opacity and colour changes stay. The board
// applies it when the platform asks (`reduced` in Board's options), and a page may force it either way.
import * as Motion from "effect-diagram/Motion"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import { transition } from "./motion-edit-plays.ts"

export const staged = transition
export const reduced = Motion.reduced(transition)

/** Where each mark of a part is drawn at time `t`: its id and its box's corner. */
export const placed = (scene: Scene.Scene) =>
  new Map(
    Array.map(
      scene.marks,
      (m) => [m.id, "x" in m && "y" in m ? `${Math.round(m.x)},${Math.round(m.y)}` : m.id] as const
    )
  )
