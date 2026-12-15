/**
 * A scene's parts as the views place by them: the selection's rings, the parts a pin keeps lit, the page's cards, the
 * minimap's boxes and the snap guides.
 */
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
