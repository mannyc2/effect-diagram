/**
 * A blend's groups. Each group the states draw is drawn once, as the heaviest of them that draws it draws it, but its
 * transform and opacity mixed across the states that draw it by their weights (turns unwrapped about the anchor's,
 * as a mark's own), so a mark a group places moves through a blend as one its own transform places does, not all at
 * once where the weights cross. A group one state alone draws is that state's: its marks fade with that state's
 * weight, so the group does not fade as well. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { blendMatrices, ID, type TransformOptions } from "./matrix.ts"

/** A group as one state draws it, that state's weight, and its index. */
type Held = readonly [group: Scene.Group, weight: number, state: number]

/** One group across the states that draw it, heaviest first: its transform and opacity mixed by their weights. */
const mixed = (held: Array.NonEmptyReadonlyArray<Held>, options: TransformOptions): Scene.Group => {
  const [first] = held[0]
  const sum = Array.reduce(held, 0, (s, [, w]) => s + w)
  if (held.length < 2 || !(sum > 0)) return first
  const anchor = Option.getOrElse(Array.findFirstIndex(held, ([, , i]) => i === (options.anchor ?? -1)), () => 0)
  return {
    ...first,
    ...(Array.some(held, ([g]) => g.transform !== undefined) && {
      transform: blendMatrices(Array.map(held, ([g]) => g.transform ?? ID), Array.map(held, ([, w]) => w), {
        ...options,
        anchor
      })
    }),
    ...(Array.some(held, ([g]) => g.opacity !== undefined) && {
      opacity: Array.reduce(held, 0, (s, [g, w]) => s + (g.opacity ?? 1) * w) / sum
    })
  }
}

/**
 * The groups of the states `live` names (by weight, heaviest first), each once, in the order they first come: mixed
 * across the states that draw it by `weights`.
 */
export const groupsOf = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  live: ReadonlyArray<number>,
  options: TransformOptions
): ReadonlyArray<Scene.Group> => {
  const byId = new Map<string, Array.NonEmptyArray<Held>>()
  for (const i of live) {
    for (const g of states[i]?.groups ?? []) {
      const held = byId.get(g.id)
      if (held === undefined) byId.set(g.id, [[g, weights[i] ?? 0, i]])
      else if (Array.every(held, ([, , j]) => j !== i)) held.push([g, weights[i] ?? 0, i])
    }
  }
  return Array.map(Array.fromIterable(byId.values()), (held) => mixed(held, options))
}
