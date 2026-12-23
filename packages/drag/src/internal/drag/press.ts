/**
 * A press: a drag's memory built from its keyed spec, one leaf per discrete state with its guess, one memory per
 * `vary`, nothing drawn and, but for the start's own state, nothing checked (O(states)). The start's own state is
 * drawn already (the press's scene is its render), so where it has no guess the states with none are checked till it is
 * found, and its target is the grabbed point in that scene. A press shows the start till the pointer leaves the tremor
 * radius about it; a switch's or a rebase's new start is matched at once, at the pointer (`matchedNow`). Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { Choice } from "./dragTypes.ts"
import { checked } from "./match.ts"
import {
  emptyShown,
  grabIn,
  isFinitePoint,
  type Leaf,
  type LeafTarget,
  type Memory,
  type VaryMemory,
  varyOf,
  zoneOf
} from "./memory.ts"
import { childrenOf, isState, type Keyed, type StateNode } from "./nodes.ts"
import { isBetween, isChaining, isDropTarget, isFixed, isPointTarget, isSwitch, isVary } from "./tags.ts"

/** What a memory is built from: a drag's own goes on into its next start, `pointer` where that is pressed. */
export type Start<M, A> =
  & Pick<Memory<M, A>, "model" | "scene" | "part" | "pointer" | "t" | "root" | "before" | "beforeKeys">
  & Pick<Memory<M, A>, "check" | "keep" | "grab" | "feel" | "solver" | "kernel" | "chain" | "heldAfter">
  & { /** The drag's press's; absent, this press's own. */ readonly offset?: Memory<M, A>["offset"] | undefined }

/** Where the undrawn leaves' targets are known at the press, as marks a spatial index reads (`Scene.index`). */
const targetsOf = <M, A>(list: ReadonlyArray<Leaf<M, A>>): Scene.Scene => ({
  ...Scene.empty(0, 0),
  marks: Array.flatMap(list, (leaf): ReadonlyArray<Scene.Mark> => {
    const g = leaf.geom
    const box = isPointTarget(g)
      ? g.eff === undefined ? undefined : { x: g.eff.x, y: g.eff.y, width: 0, height: 0 }
      : g.eff?.box
    return box === undefined ? [] : [{ _tag: "Rect", id: leaf.key, role: "node", ...box }]
  })
})

/** A state's target as the press knows it: its guess, or its zone's ground. */
const targetAt = <M, A>(scene: Scene.Scene, s: StateNode<M, A, Choice<A>>): LeafTarget => {
  if (!isDropTarget(s)) return { _tag: "Point", target: undefined, eff: isFixed(s) ? s.guess : undefined }
  const start = zoneOf(scene, s.zone)
  const drawn = s.in === "start" ? start : undefined
  return { _tag: "Zone", zone: s.zone, zoneIn: s.in, start, drawn, eff: start, over: undefined, reach: undefined }
}

/** Builds a drag's memory from its keyed spec. Plain, O(states). */
export const press = <M, A>(o: Start<M, A>): Memory<M, A> => {
  const { model, scene, part } = o
  const start = grabIn(scene, part, o.grab)
  const at = isFinitePoint(o.pointer) ? o.pointer : (start ?? { x: 0, y: 0 })
  const leaves = new Map<string, Leaf<M, A>>()
  const varies = new Map<string, VaryMemory<A>>()
  let chains = false
  // The first state of a key is its leaf. Its part is asked for once it is drawn: a press offers hundreds and draws few.
  const addLeaf = (s: StateNode<M, A, Choice<A>>, blended: boolean) => {
    const choice = s.state
    let held: string | undefined
    leaves.set(choice.key, {
      key: choice.key,
      choice,
      geom: targetAt(scene, s),
      follow: isSwitch(s) ? s.follow : undefined,
      get part() {
        return held ??= o.heldAfter?.(part, choice.action, o.grab, model) ?? part
      },
      same: false,
      penalty: 0,
      fade: 0,
      blended,
      status: { _tag: "Pending" }
    })
  }
  const walk = (s: Keyed<M, A>, under: boolean): void => {
    if (isVary(s)) return void varies.set(s.id, varyOf(s, start))
    if (isState(s)) {
      const blended = under && !isDropTarget(s)
      const known = leaves.get(s.state.key)
      if (known === undefined) return addLeaf(s, blended)
      return void (known.blended ||= blended)
    }
    chains ||= isChaining(s)
    for (const child of childrenOf(s)) walk(child, under || isBetween(s))
  }
  walk(o.root, false)
  const list = [...leaves.values()]
  const memory: Memory<M, A> = {
    ...o,
    offset: o.offset ?? (start === undefined ? { x: 0, y: 0 } : { x: at.x - start.x, y: at.y - start.y }),
    leaves,
    list,
    varies,
    winners: new Map(),
    blends: new Map(),
    chains,
    targets: targetsOf(list),
    pointer: at,
    anchor: at,
    trail: [],
    switched: undefined,
    matched: false,
    shown: emptyShown(),
    display: undefined,
    hold: undefined
  }
  // The start's own state, unguessed, found by its check: drawn as the press's scene, its target the grabbed point.
  for (const leaf of list) {
    const g = leaf.geom
    if (isPointTarget(g) && g.eff === undefined && checked(memory, leaf) && leaf.same) break
  }
  return memory
}
