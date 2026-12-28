/**
 * The scenes a drag blends, and which of their marks are copies. `Morph.blend` draws a key whose marks do not turn into
 * one another as both, the lighter as a copy that draws no part, under a name no mark of the blended scenes has
 * (`id~1`, `id~2` and on). A scene's copies are kept with it, so a copy of a held part's mark is held as it is, and a
 * mark of its own that is only named so is not. Plain.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as String from "effect/String"

type Mark = Scene.Mark

/** A scene's copies by id, each with the id of the mark it was made of. */
type Copies = ReadonlyMap<string, string>

const NONE: Copies = /*#__PURE__*/ new Map()

const kept = /*#__PURE__*/ new WeakMap<Scene.Scene, Copies>()

/** A scene's copies: none in one no blend of a drag's drew, whatever its marks are named. */
export const copiesOf = (scene: Scene.Scene): Copies => kept.get(scene) ?? NONE

/** What a blend adds to a mark's id to name a copy of it. */
const COPY = /~\d+$/

/** The copies in a blend of `scenes`: its marks named as copies are, but for those named as a mark of theirs is. */
const copiesIn = (blended: Scene.Scene, scenes: ReadonlyArray<Scene.Scene>): Copies => {
  const named = Array.filter(blended.marks, ({ id }) => COPY.test(id))
  if (named.length === 0) return NONE
  const known = new Map(Array.flatMap(scenes, (s) => Array.fromIterable(copiesOf(s))))
  const own = new Set(
    Array.flatMap(scenes, (s) => Array.flatMap(s.marks, ({ id }) => (copiesOf(s).has(id) ? [] : [id])))
  )
  return new Map(Array.flatMap(named, ({ id }) => {
    if (own.has(id)) return []
    // A copy of a copy is one of the mark that one was made of.
    const made = String.replace(id, COPY, "")
    return [[id, known.get(id) ?? known.get(made) ?? made] as const]
  }))
}

/** Scenes blended by weight, marks matched by id (`Morph.blend`), with the copies it draws (`copiesOf`). */
export const blendOf = (scenes: ReadonlyArray<Scene.Scene>, weights: ReadonlyArray<number>): Scene.Scene => {
  const blended = Morph.blend(scenes, weights, { match: "id" })
  kept.set(blended, copiesIn(blended, scenes))
  return blended
}

/** A scene with its marks moved or in another order, with its copies. */
export const withMarks = (scene: Scene.Scene, marks: ReadonlyArray<Mark>): Scene.Scene => {
  const next = { ...scene, marks }
  kept.set(next, copiesOf(scene))
  return next
}

/** Which of a scene's marks draw one of some parts: those of that part, and the copies a blend made of them. */
export const drawing = (scene: Scene.Scene, parts: ReadonlyArray<string>): (mark: Mark) => boolean => {
  const own = (mark: Mark) => mark.part !== undefined && parts.includes(mark.part)
  const copies = copiesOf(scene)
  if (copies.size === 0) return own
  const ids = new Set(Array.map(Array.filter(scene.marks, own), (mark) => mark.id))
  return (mark) => own(mark) || ids.has(copies.get(mark.id) ?? mark.id)
}
