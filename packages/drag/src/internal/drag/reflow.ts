/**
 * What a rebase shows (spec 04 §3.2, law 14). An edit from elsewhere starts a new epoch whose renders are still to
 * land, so the scene on screen stays till the new epoch's own scene comes in; then the marks the edit moved ease from
 * where they were shown to where the drag now draws them, over `REFLOW_MS`, the held part drawn where the drag holds it
 * throughout. The time is the `Clock`'s, read by the actor on each tick a timer posts it every `TICK_MS`, so a
 * `TestClock` drives a reflow as it drives the renders. Plain.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"

/** How long the marks an edit moved take to get where they go, ms. */
export const REFLOW_MS = 150

/** How often the actor draws a reflow under way, ms: at least once a frame. */
export const TICK_MS = 16

/** A reflow under way: the scene on screen when it began, and when it began (the `Clock`'s ms). */
export interface Reflow {
  readonly from: Scene.Scene
  readonly startedAt: number
}

/** How far a reflow has gone at `now`, from 0 to 1. */
export const progressOf = (reflow: Reflow, now: number): number =>
  Number.clamp((now - reflow.startedAt) / REFLOW_MS, { minimum: 0, maximum: 1 })

/** A scene's marks outside the held part, by id. */
const outside = (scene: Scene.Scene, part: string): ReadonlyMap<string, Scene.Mark> =>
  new Map(Array.flatMap(scene.marks, (mark) => (mark.part === part ? [] : [[mark.id, mark] as const])))

/** Whether two scenes differ outside the held part: an edit moved, added or took away a mark the drag does not hold. */
export const movesOutside = (from: Scene.Scene, to: Scene.Scene, part: string): boolean => {
  const [was, now] = [outside(from, part), outside(to, part)]
  return was.size !== now.size || Array.some(Array.fromIterable(now), ([id, mark]) => !Equal.equals(was.get(id), mark))
}

/**
 * The scene `progress` of the way from `from` to `to`: every mark outside the held part blended by id
 * (`Morph.between`: geometry in a straight line, a mark only one of them has fading), the held part's marks as `to`
 * draws them; `to` itself once there.
 */
export const reflowed = (from: Scene.Scene, to: Scene.Scene, part: string, progress: number): Scene.Scene => {
  if (progress >= 1) return to
  const held = new Map(Array.flatMap(to.marks, (mark) => (mark.part === part ? [[mark.id, mark] as const] : [])))
  const mixed = Morph.between(from, to, progress, { match: "id" })
  return {
    ...mixed,
    marks: Array.flatMap(mixed.marks, (mark) => {
      if (mark.part !== part) return [mark]
      const own = held.get(mark.id)
      return own === undefined ? [] : [own]
    })
  }
}
