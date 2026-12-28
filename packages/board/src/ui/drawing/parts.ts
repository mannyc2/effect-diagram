/**
 * A scene's parts as the views place by them: the selection's rings, the parts a pin keeps lit, the page's cards, the
 * minimap's boxes and the snap guides.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { memo } from "../memo.ts"

/** Each part's role and box (all its marks), in reading order, once per scene. */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const boxes = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  Map<string, { readonly role: Scene.Role; readonly label: string; readonly box: Scene.Box }>
>()
export const boxesOf = (scene: Scene.Scene) =>
  memo(boxes, scene, () => new Map(Array.map(Scene.parts(scene), (p) => [p.part, p])))

/** A scene's groups and lanes with their boxes, and the parts drawn for each part too, once per scene. */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const arounds = /*#__PURE__*/ new WeakMap<Scene.Scene, ReturnType<typeof aroundOf>>()
const aroundOf = (scene: Scene.Scene) => {
  const drawnFor = new Map<string, Array<string>>()
  for (const { part, parts } of scene.marks) {
    if (part === undefined) continue
    for (const other of parts ?? []) {
      const all = drawnFor.get(other)
      if (all === undefined) drawnFor.set(other, [part])
      else all.push(part)
    }
  }
  return { drawnFor, holders: Array.filter([...boxesOf(scene)], ([, { role }]) => role === "group" || role === "lane") }
}

/** What a drawing ties to a part, beside its model: the groups and lanes round it, and the marks drawn for it too. */
export const drawnWith = (scene: Scene.Scene, part: string): ReadonlyArray<string> => {
  const { drawnFor, holders } = memo(arounds, scene, () => aroundOf(scene))
  const box = boxesOf(scene).get(part)?.box
  return [
    ...Array.flatMap(holders, ([key, holder]) => box !== undefined && Geometry.contains(holder.box, box) ? [key] : []),
    ...(drawnFor.get(part) ?? [])
  ]
}
