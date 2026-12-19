/**
 * The drag algebra as data: a spec is its node tree behind the public `Drag.Spec`. What a spec reaches, in the
 * keyboard's order, and the transitions it asks for are read off the tree. The engine runs it: `match.ts` builds a
 * drag's memory from it and matches the pointer, `glide.ts` pays each landed target in, `land.ts` lands each render,
 * `view.ts` shows the result and `engine.ts` is the actor that owns all of it.
 *
 * A written spec holds its states as written (`Written<A>`: an action, and a key and words where the author gave
 * them); `resolve` keys them by the target before the engine runs it (`Choice<A>`): `Target.keyOf`, else the key a
 * spec gave the state, else its place in the spec. A `vary` and a `between` carry their own id, their place: a
 * continuous state's match id is its combinator's, never its numbers or weights (drag-semantics 4).
 */
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { identity } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import type * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Types from "effect/Types"
import {
  type Choice,
  type CustomView,
  type Preview,
  type Spec,
  SpecTypeId,
  type Target,
  tolerance,
  type Written
} from "./dragTypes.ts"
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
  isSwitch,
  isTransition,
  isVary,
  isWhenFar
} from "./tags.ts"

type Point = Scene.Point

export type Params = ReadonlyArray<number>

/** A `vary`: numbers solved so the grabbed point follows the pointer, each giving a state. */
export interface VaryNode<L> {
  readonly _tag: "Vary"
  /** Its place in the spec (`resolve` sets it): its match id, whatever its numbers. */
  readonly id: string
  readonly params: Params
  readonly state: (params: Params) => L
  readonly constraint?: ((params: Params) => Params) | undefined
  readonly guess?: ((params: Params) => Point) | undefined
  readonly step?: Params | undefined
  /** Screen px per unit per number, where the author knows it. */
  readonly scale?: Params | undefined
}

/** A `between`'s states blended by the target's own join: the action from the start to the weighted states mixed. */
export type Join<M, A> = (from: M, weighted: ReadonlyArray<readonly [M, number]>) => A

/** A user-defined operator: picks among its children by what it sees (`CustomView`). Plain and total. */
export interface CustomNode<M, A, L> {
  readonly _tag: "Custom"
  readonly name: string
  readonly nodes: ReadonlyArray<Node<M, A, L>>
  readonly choose: (view: CustomView) => Option.Option<number>
}

/** A `between`: a blend of its states, weighed by where their targets sit, by the target's join where it has one. */
export interface BetweenNode<M, A, L> {
  readonly _tag: "Between"
  /** Its place in the spec (`resolve` sets it): its match id, whatever its weights. */
  readonly id: string
  readonly nodes: ReadonlyArray<Node<M, A, L>>
  readonly sharpness: number
  /** Weighed within the hull by Sibson's natural neighbours: else by the Delaunay triangles. */
  readonly natural: boolean
  readonly join?: Join<M, A> | undefined
}

/** The drag algebra's tree over a state `M`, its states held as `L`: written (`Written<A>`) or keyed (`Choice<A>`). */
export type Node<M, A, L> =
  | { readonly _tag: "Fixed"; readonly state: L; readonly guess?: Point | undefined }
  | VaryNode<L>
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: L; readonly in: "state" | "start" }
  | {
    readonly _tag: "Closest"
    readonly nodes: ReadonlyArray<Node<M, A, L>>
    /** Screen px; absent, `Feel`'s `stickinessPx`. */
    readonly stickiness?: number | undefined
    readonly lockPast?: number | undefined
  }
  | BetweenNode<M, A, L>
  | {
    readonly _tag: "WhenFar"
    readonly node: Node<M, A, L>
    readonly background: Node<M, A, L>
    /** Screen px; absent, `Feel`'s `farPx` less its `stickinessPx`. */
    readonly gapIn?: number | undefined
    /** Screen px; absent, `Feel`'s `farPx`. */
    readonly gapOut?: number | undefined
  }
  | {
    readonly _tag: "Switch"
    readonly state: L
    /** The spec the drag goes on with from the state reached, as written: the engine keys it when it switches. */
    readonly follow: (model: M) => Node<M, A, Written<A>>
  }
  | { readonly _tag: "Floating"; readonly node: Node<M, A, L>; readonly snap?: number | undefined }
  | { readonly _tag: "OnDrop"; readonly node: Node<M, A, L>; readonly f: (choice: L, model: M) => L }
  | {
    readonly _tag: "During"
    readonly node: Node<M, A, L>
    readonly f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene
  }
  | { readonly _tag: "Chaining"; readonly node: Node<M, A, L> }
  | {
    readonly _tag: "Transition"
    readonly node: Node<M, A, L>
    readonly which: "drop" | "branch"
    readonly options: Transition.TransitionOptions
  }
  | CustomNode<M, A, L>

/** A spec as written: its states as their authors wrote them. */
export type WrittenNode<S, A> = Node<S, A, Written<A>>

/** A spec the engine runs: every state keyed. */
export type Keyed<S, A> = Node<S, A, Choice<A>>

/** The node behind a public spec. */
export class SpecImpl<S, A> extends Pipeable.Class implements Spec<S, A> {
  readonly node: WrittenNode<S, A>
  readonly [SpecTypeId]: { readonly _S: Types.Invariant<S>; readonly _A: Types.Covariant<A> } = {
    _S: identity,
    _A: identity
  }
  constructor(node: WrittenNode<S, A>) {
    super()
    this.node = node
  }
  toJSON(): unknown {
    return { _id: "Drag.Spec", node: this.node._tag }
  }
  override toString(): string {
    return Inspectable.toStringUnknown(this.toJSON())
  }
  [Inspectable.NodeInspectSymbol](): unknown {
    return this.toJSON()
  }
}

export const make = <S, A>(node: WrittenNode<S, A>): Spec<S, A> => new SpecImpl(node)

/** A spec that reaches nothing: what a value that only claims the brand stands for. */
const none = <S, A, L>(): Node<S, A, L> => ({ _tag: "Closest", nodes: [], stickiness: 0 })

export const isSpec = (u: unknown): u is Spec<unknown, unknown> =>
  Predicate.hasProperty(u, SpecTypeId) && Predicate.isObject(u[SpecTypeId])

const isMade = <S, A>(spec: Spec<S, A>): spec is SpecImpl<S, A> => Predicate.hasProperty(spec, "node")

export const nodeOf = <S, A>(spec: Spec<S, A>): WrittenNode<S, A> => (isMade(spec) ? spec.node : none())

/**
 * A vary's numbers, `from` where they stand (its spec's unless given), with number `i` nudged by `sign` steps (8
 * unless given), `shift` times.
 */
export const nudged = <L>(node: VaryNode<L>, i: number, sign: number, shift = 1, from: Params = node.params): Params =>
  Array.map(from, (x, j) => (j === i ? x + sign * shift * (node.step?.[j] ?? 8) : x))

/** Whether some numbers meet a vary's constraints, to the one tolerance the solver and `reach` share. */
export const fitsConstraint = <L>(node: VaryNode<L>, q: Params): boolean =>
  node.constraint === undefined || Array.every(node.constraint(q), Number.isLessThanOrEqualTo(tolerance))

export type StateNode<M, A, L> = Extract<Node<M, A, L>, { readonly state: L }>

export const isState = <M, A, L>(s: Node<M, A, L>): s is StateNode<M, A, L> =>
  isFixed(s) || isSwitch(s) || isDropTarget(s)

/** A node of many children: `closest`, `between`, a custom operator. */
const isChoosing = <M, A, L>(s: Node<M, A, L>): s is Extract<Node<M, A, L>, { readonly nodes: unknown }> =>
  isClosest(s) || isBetween(s) || isCustom(s)

/** A modifier over one node that only passes it on: `floating`, `during`, `chaining`, a transition. */
const isPassing = <M, A, L>(
  s: Node<M, A, L>
): s is Extract<Node<M, A, L>, { readonly _tag: "Floating" | "During" | "Chaining" | "Transition" }> =>
  isFloating(s) || isDuring(s) || isChaining(s) || isTransition(s)

/** How a target keys and words an action: what `resolve` reads of a target. */
export type Keys<A> = Pick<Target<unknown, A, unknown, unknown>, "keyOf" | "labelOf">

/** A written state keyed: the target's key, else the author's, else `fallback` (its place in the spec). */
export const choiceOf = <A>(keys: Keys<A>, w: Written<A>, fallback: string): Choice<A> => {
  const key = keys.keyOf?.(w.action) ?? w.key ?? fallback
  return { key, label: keys.labelOf?.(w.action) ?? w.label ?? key, action: w.action }
}

/**
 * A written spec keyed for the engine: every state's key and words read off the target. A state with no key of its
 * own or the target's is keyed by its path in the spec, so two of them never share a key; a vary's and a between's
 * own id is their path.
 */
export const resolve = <S, A>(root: WrittenNode<S, A>, keys: Keys<A>): Keyed<S, A> => {
  const go = (n: WrittenNode<S, A>, path: string): Keyed<S, A> => {
    if (isFixed(n) || isDropTarget(n)) return { ...n, state: choiceOf(keys, n.state, `state:${path}`) }
    if (isSwitch(n)) return { ...n, state: choiceOf(keys, n.state, `switch:${path}`) }
    if (isVary(n)) {
      const id = `vary:${path}`
      return { ...n, id, state: (q) => choiceOf(keys, n.state(q), id) }
    }
    if (isBetween(n)) {
      return { ...n, id: `between:${path}`, nodes: Array.map(n.nodes, (c, i) => go(c, `${path}.${i}`)) }
    }
    if (isClosest(n) || isCustom(n)) return { ...n, nodes: Array.map(n.nodes, (c, i) => go(c, `${path}.${i}`)) }
    if (isWhenFar(n)) return { ...n, node: go(n.node, `${path}.0`), background: go(n.background, `${path}.1`) }
    if (isOnDrop(n)) {
      return {
        _tag: "OnDrop",
        node: go(n.node, `${path}.0`),
        f: (c, model) => {
          const next = n.f({ action: c.action, key: c.key, label: c.label }, model)
          return next.action === c.action ? c : choiceOf(keys, next, `${c.key}:dropped`)
        }
      }
    }
    if (isPassing(n)) return { ...n, node: go(n.node, `${path}.0`) }
    return n satisfies never
  }
  return go(root, "0")
}

/** The maps a drop applies to the state it lands on, outermost first (`OnDrop`'s). */
type Drops<M, A> = ReadonlyArray<(choice: Choice<A>, model: M) => Choice<A>>

/**
 * Every state a keyed spec reaches, each key once, in the keyboard's order: a vary offers its numbers nudged by a step
 * each way, within its constraints, each keyed by the target or else by its nudge (never by its numbers). From a state
 * given (`from`), each is mapped as a drop there lands it (`OnDrop`'s maps, the innermost first), as a drop reads it.
 */
export const reach = <M, A>(
  root: Keyed<M, A>,
  keys: Keys<A>,
  from?: { readonly state: M },
  shift = 1
): ReadonlyArray<Choice<A>> => {
  const out: Array<Choice<A>> = []
  const seen = new Set<string>()
  const add = (c0: Choice<A>, drops: Drops<M, A>) => {
    const c = from === undefined ? c0 : Array.reduceRight(drops, c0, (c, f) => f(c, from.state))
    if (seen.has(c.key)) return
    seen.add(c.key)
    out.push(c)
  }
  const nudges = (s: VaryNode<Choice<A>>, drops: Drops<M, A>) =>
    Array.forEach(s.params, (_, i) => {
      for (const sign of [-1, 1]) {
        const q = nudged(s, i, sign, shift)
        if (!fitsConstraint(s, q)) continue
        const c = s.state(q)
        add(keys.keyOf === undefined ? { ...c, key: `${s.id}/${i}${sign > 0 ? "+" : "-"}` } : c, drops)
      }
    })
  const walk = (s: Keyed<M, A>, drops: Drops<M, A>): void => {
    if (isState(s)) return add(s.state, drops)
    if (isVary(s)) return nudges(s, drops)
    if (isChoosing(s)) return Array.forEach(s.nodes, (n) => walk(n, drops))
    if (isWhenFar(s)) {
      walk(s.node, drops)
      return walk(s.background, drops)
    }
    if (isOnDrop(s)) return walk(s.node, [...drops, s.f])
    if (isPassing(s)) return walk(s.node, drops)
    return s satisfies never
  }
  walk(root, [])
  return out
}

/** The transitions a spec asks for: the first `withDropTransition` and `withBranchTransition` on its tree. */
export const transitions = <M, A, L>(
  root: Node<M, A, L>
): { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } => {
  const out: { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } = {}
  const walk = (s: Node<M, A, L>): void => {
    if (out.drop !== undefined && out.branch !== undefined) return
    if (isState(s) || isVary(s)) return
    if (isChoosing(s)) return Array.forEach(s.nodes, walk)
    if (isWhenFar(s)) {
      walk(s.node)
      return walk(s.background)
    }
    if (isTransition(s)) out[s.which] ??= s.options
    if (isPassing(s) || isOnDrop(s)) return walk(s.node)
    return s satisfies never
  }
  walk(root)
  return out
}
