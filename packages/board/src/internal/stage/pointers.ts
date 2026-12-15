/**
 * The pointers a board or a stage follows for its hover (spec 04 §3.3): which are pressed, and the mouse's last point.
 * A pointer that moves with no press of its own is the mouse, or a pen, as a touch never is: a touch moves only
 * pressed. Its point is the mouse's, as are its press's, its moves' and its release's after, and a wheel's, which keeps
 * its pointer; its cancel (it left the view) forgets it. The hover follows the mouse: only its moves hover, and every
 * camera change re-hovers at its last point, so a touch never hovers. Plain and mutable: one fiber owns each.
 */
import type * as Scene from "@effect-diagram/scene/Scene"

/** The mouse's last point, in view px, and its pointer: none where only a wheel has shown it. */
export interface Mouse {
  readonly pointer: number | undefined
  readonly at: Scene.Point
}

/** What a board or a stage follows of its pointers. */
export interface Pointers {
  /** The mouse's last point: none till a pointer moves with no press of its own, and once the mouse's is cancelled. */
  mouse: Mouse | undefined
  /** The pointers pressed now, by id: each from its press to its release or its cancel. */
  readonly down: Set<number>
}

/** A board's or a stage's pointer input: its phase, its pointer, and its sample's point in view px. */
interface PointerInput {
  readonly _tag: "Down" | "Move" | "Up" | "Cancel"
  readonly pointer: number
  readonly sample: { readonly at: Scene.Point }
}

/** Nothing followed yet. */
export const make = (): Pointers => ({ mouse: undefined, down: new Set() })

/** Follows a pointer's input: whether it is the mouse's. */
export const track = (pointers: Pointers, input: PointerInput): boolean => {
  const [pointer, at] = [input.pointer, input.sample.at]
  const free = !pointers.down.has(pointer)
  if (input._tag === "Down") pointers.down.add(pointer)
  else if (input._tag !== "Move") pointers.down.delete(pointer)
  if (pointers.mouse?.pointer !== pointer && !(input._tag === "Move" && free)) return false
  pointers.mouse = input._tag === "Cancel" ? undefined : { pointer, at }
  return true
}

/** A wheel at a point, in view px: the mouse's point, its pointer kept. */
export const wheel = (pointers: Pointers, at: Scene.Point): void => {
  pointers.mouse = { pointer: pointers.mouse?.pointer, at }
}
