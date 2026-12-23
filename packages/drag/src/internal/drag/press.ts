/**
 * A press: a drag's memory built from its keyed spec, one leaf per discrete state with its guess, one memory per
 * `vary`, nothing drawn and, but for the start's own state, nothing checked (O(states)). The start's own state is
 * drawn already (the press's scene is its render), so where it has no guess the states with none are checked till it is
 * found, and its target is the grabbed point in that scene. A press shows the start till the pointer leaves the tremor
 * radius about it; a switch's or a rebase's new start is matched at once, at the pointer. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { Choice, Grab } from "./dragTypes.ts"
import type { Kernel } from "./kernel.ts"
import { checked, decide } from "./match.ts"
import {
  type Check,
  emptyShown,
  type FeelPx,
  grabIn,
  isFinitePoint,
  type Leaf,
  type LeafTarget,
  type Memory,
  type VaryMemory,
  varyOf,
  zoneOf
} from "./memory.ts"
import type { Keyed, WrittenNode } from "./nodes.ts"
import type { VarySolverShape } from "./services.ts"
import {
  isBetween,
  isChaining,
  isClosest,
  isCustom,
  isDropTarget,
  isDuring,
  isFixed,
  isFloating,
  isOnDrop,
  isPointTarget,
  isSwitch,
  isTransition,
  isVary,
  isWhenFar
} from "./tags.ts"

type Point = Scene.Point

export interface PressOptions<M, A> {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  /** The pointer, in the scene's space. */
  readonly at: Point
  readonly t: number
  readonly root: Keyed<M, A>
  readonly check: Check<M, A>
  readonly keep: number
  readonly grab: Grab
  /** The pointer's offset from the grabbed point, the drag's press's; absent, this press's own. */
  readonly offset?: Point | undefined
  readonly feel: FeelPx
  readonly solver: VarySolverShape
  readonly kernel: Kernel
  readonly before?: A | undefined
  readonly beforeKeys?: ReadonlyArray<string> | undefined
  readonly chain?: ((before: A, after: A) => A) | undefined
  readonly heldAfter?: ((part: string, action: A, grab: Grab, state: M) => string) | undefined
  /** Match at once: a switch's new start (a rebase's matches once built). A press waits out the tremor radius. */
  readonly decide: boolean
}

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

/** Builds a drag's memory from its keyed spec. Plain, O(states). */
export const press = <M, A>(o: PressOptions<M, A>): Memory<M, A> => {
  const { model, scene, part } = o
  const start = grabIn(scene, part, o.grab)
  const at = isFinitePoint(o.at) ? o.at : (start ?? { x: 0, y: 0 })
  const leaves = new Map<string, Leaf<M, A>>()
  const varies = new Map<string, VaryMemory<A>>()
  let chains = false
  // A leaf's part is asked for once its state is drawn: a press offers hundreds of choices and draws a few.
  const addLeaf = (choice: Choice<A>, geom: LeafTarget, blended: boolean, follow?: (model: M) => WrittenNode<M, A>) => {
    let held: string | undefined
    leaves.set(choice.key, {
      key: choice.key,
      choice,
      geom,
      follow,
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
  const walk = (s: Keyed<M, A>, blended: boolean): void => {
    if (isFixed(s) || isSwitch(s)) {
      const known = leaves.get(s.state.key)
      if (known !== undefined) return void (known.blended ||= blended)
      const eff = isFixed(s) ? s.guess : undefined
      return addLeaf(s.state, { _tag: "Point", target: undefined, eff }, blended, isSwitch(s) ? s.follow : undefined)
    }
    if (isDropTarget(s)) {
      if (leaves.has(s.state.key)) return
      const start = zoneOf(scene, s.zone)
      const geom = {
        _tag: "Zone",
        zone: s.zone,
        zoneIn: s.in,
        start,
        drawn: s.in === "start" ? start : undefined,
        eff: start,
        over: undefined,
        reach: undefined
      } as const
      return addLeaf(s.state, geom, false)
    }
    if (isVary(s)) return void varies.set(s.id, varyOf(s, start))
    if (isClosest(s) || isCustom(s)) return Array.forEach(s.nodes, (c) => walk(c, blended))
    if (isBetween(s)) return Array.forEach(s.nodes, (c) => walk(c, true))
    if (isWhenFar(s)) {
      walk(s.node, blended)
      return walk(s.background, blended)
    }
    if (isChaining(s)) {
      chains = true
      return walk(s.node, blended)
    }
    if (isFloating(s) || isOnDrop(s) || isDuring(s) || isTransition(s)) return walk(s.node, blended)
    return s satisfies never
  }
  walk(o.root, false)
  const list = [...leaves.values()]
  const memory: Memory<M, A> = {
    model,
    scene,
    part,
    grab: o.grab,
    offset: o.offset ?? (start === undefined ? { x: 0, y: 0 } : { x: at.x - start.x, y: at.y - start.y }),
    root: o.root,
    leaves,
    list,
    varies,
    winners: new Map(),
    blends: new Map(),
    check: o.check,
    keep: o.keep,
    chains,
    before: o.before,
    beforeKeys: o.beforeKeys ?? [],
    chain: o.chain,
    heldAfter: o.heldAfter,
    feel: o.feel,
    solver: o.solver,
    kernel: o.kernel,
    targets: targetsOf(list),
    pointer: at,
    anchor: at,
    trail: [],
    switched: undefined,
    t: o.t,
    matched: o.decide,
    shown: emptyShown(),
    display: undefined,
    hold: undefined
  }
  // The start's own state, unguessed, found by its check: drawn as the press's scene, its target the grabbed point.
  for (const leaf of list) {
    const g = leaf.geom
    if (isPointTarget(g) && g.eff === undefined && checked(memory, leaf) && leaf.same) break
  }
  if (o.decide) memory.shown = decide(memory, at, { commit: true, hold: false })
  return memory
}
