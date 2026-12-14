/**
 * What a rebase shows (spec 04 §3.2, law 14). An edit from elsewhere starts a new epoch whose renders are still to
 * land, so the scene on screen stays till the new epoch's own scene comes in; then the marks the edit moved ease from
 * where they were shown to where the drag now draws them, over `REFLOW_MS`, the held part drawn where the drag holds it
 * throughout. The time is the drag's (the actor's: the samples' `t`, run on by the `Clock` between them, a tick a
 * frame), so a `TestClock` drives a reflow as it drives the renders, and where it stands still the samples do. Plain.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"

/** How long the marks an edit moved take to get where they go, ms. */
export const REFLOW_MS = 150

/** A reflow under way: the scene on screen when it began, and when it began (the drag's time, ms). */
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

/** A blended mark as the part `to` draws under its id: that part's, not the held one's. */
const asTheirs = (mark: Scene.Mark, theirs: Scene.Mark): Scene.Mark => ({
  ...mark,
  part: theirs.part,
  parts: theirs.parts
})

/**
 * The scene `progress` of the way from `from` to `to`: every mark outside the held part blended by id
 * (`Morph.between`: geometry in a straight line, a mark only one of them has fading), the held part's marks as `to`
 * draws them throughout, where the blend first draws the held part; `to` itself once there. A mark is its id, so where
 * a scene numbers its marks by place (as `Visual` does) and an edit reorders the parts, an id `to` gives the held part
 * is the held part's from the first frame, and one the held part had that `to` gives another part is that part's.
 */
export const reflowed = (from: Scene.Scene, to: Scene.Scene, part: string, progress: number): Scene.Scene => {
  if (progress >= 1) return to
  const theirs = new Map(Array.map(to.marks, (mark) => [mark.id, mark] as const))
  const held = Array.filter(to.marks, (mark) => mark.part === part)
  const heldIds = new Set(Array.map(held, (mark) => mark.id))
  const mixed = Morph.between(from, to, progress, { match: "id" })
  const others: Array<Scene.Mark> = []
  let at: number | undefined
  for (const mark of mixed.marks) {
    const heldId = heldIds.has(mark.id)
    if (!heldId && mark.part !== part) {
      others.push(mark)
      continue
    }
    at ??= others.length
    // An id the held part had and `to` gives another part is that part's; one `to` gives the held part, its own.
    const own = heldId ? undefined : theirs.get(mark.id)
    if (own !== undefined) others.push(asTheirs(mark, own))
  }
  const i = at ?? others.length
  return { ...mixed, marks: [...Array.take(others, i), ...held, ...Array.drop(others, i)] }
}
