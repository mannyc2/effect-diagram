/**
 * The live region's words for the board: a part's name (its label, else a line's ends), what a change says, and the
 * parts a pin keeps lit.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type * as Board from "../../Board.ts"
import { boxesOf } from "../drawing/parts.ts"
import { memo } from "../memo.ts"
import type { Viewed } from "./definition.ts"

const idOf = (key: string) =>
  Option.match(String.indexOf(key, "/"), { onNone: () => key, onSome: (i) => String.slice(key, i + 1) })
const baseId = (key: string) => String.replace(idOf(key), /#\d+$/, "")

export const SAID = { held: "Arrow keys choose a place, Space drops, Escape cancels.", picked: "Space picks it up." }

/** The part's words for the live region: its label; else a line's, from one end's words to the other's; else its id. */
export const labelOf = (scene: Scene.Scene, part: string): string => {
  const all = boxesOf(scene)
  const name = (key: string) => {
    const l = all.get(key)?.label ?? key
    return l === key ? idOf(key) : l
  }
  const end = (id: string) =>
    name(Option.getOrElse(Array.findFirst(all.keys(), (k) => idOf(k) === id && !String.includes(k, "->")), () => id))
  const [from, to] = String.split(baseId(part), "->")
  return name(part) !== idOf(part) || to === undefined ? name(part) : `the line from ${end(from)} to ${end(to)}`
}

/** What changed, in words: the place a drop lands, the part held, the part pinned or selected, or the pin let go. */
export const sayOf = (s: Board.State<unknown>, v: Viewed, gone: string | undefined): string => {
  if (s.interaction._tag === "Dragging") {
    const part = s.interaction.part
    return Option.match(s.interaction.preview.choice, {
      onNone: () => `Holding ${labelOf(s.scene, part)}. ${SAID.held}`,
      onSome: (choice) => choice.label
    })
  }
  const part = s.selection[0]
  const cap = (t: string) => String.replace(t, /^the line /, "The line ")
  if (part !== undefined) {
    const suffix = v.pin ? ", pinned." : v.moves(part) ? ` selected. ${SAID.picked}` : " selected."
    return cap(`${labelOf(s.scene, part)}${suffix}`)
  }
  return v.pin && gone !== undefined ? cap(`${labelOf(s.scene, gone)}, unpinned.`) : ""
}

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
