/**
 * The parts a pin keeps lit. The live region's words are the board's since M2 (`internal/board/words.ts`): it says them
 * through its announcer, and the view shows what it hears (`heard.ts`).
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { boxesOf } from "../drawing/parts.ts"
import { memo } from "../memo.ts"

const idOf = (key: string) =>
  Option.match(String.indexOf(key, "/"), { onNone: () => key, onSome: (i) => String.slice(key, i + 1) })
const baseId = (key: string) => String.replace(idOf(key), /#\d+$/, "")

const contains = (outer: Scene.Box, inner: Scene.Box) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height

/** The parts a pin keeps lit: the part, the lines that touch it (stripping `#N` duplicate suffix, #18), its holders. */
const tiesOf = (scene: Scene.Scene, part: string): ReadonlySet<string> => {
  const keep = new Set([part])
  const all = boxesOf(scene)
  const partBase = baseId(part)
  const partEnds = String.split(partBase, "->")
  const box = all.get(part)?.box
  for (const [key, { role, box: b }] of all) {
    const id = baseId(key)
    const [from, to] = String.split(id, "->")
    const touches = to !== undefined ? from === partBase || to === partBase : partEnds.includes(id)
    if (touches || ((role === "group" || role === "lane") && box !== undefined && contains(b, box))) keep.add(key)
  }
  for (const key of [...keep]) {
    const [from, to] = String.split(baseId(key), "->")
    if (to !== undefined && key !== part) {
      for (const k of all.keys()) if (baseId(k) === from || baseId(k) === to) keep.add(k)
    }
  }
  for (const m of scene.marks) if (m.part !== undefined && m.parts?.includes(part)) keep.add(m.part)
  return keep
}

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const ties = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, ReadonlySet<string>>>()
export const tied = (scene: Scene.Scene, part: string) =>
  memo(memo(ties, scene, () => new Map()), part, () => tiesOf(scene, part))
