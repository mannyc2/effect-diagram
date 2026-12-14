/**
 * The drag algebra as data (L-plain): a spec is its node tree behind the public `Drag.Spec`. What a spec reaches, in
 * the keyboard's order, and the transitions it asks for are read off the tree. The engine runs it: `match.ts` builds a
 * drag's memory from it and matches the pointer, `land.ts` admits each landed render, `view.ts` shows the result,
 * `engine.ts` schedules the renders.
 *
 * A written spec holds its states as written (`Written<A>`: an action, and a key and words where the author gave
 * them); `resolve` keys them by the target (`Target.keyOf`) before the engine runs it, so the engine reads every
 * state's key, words and whether it changes nothing (`Choice<A>`).
 */
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { identity } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import { type Choice, type Preview, type Spec, SpecTypeId, type Written } from "./dragTypes.ts"

type Point = Scene.Point

export type Params = ReadonlyArray<number>

/** A `vary`: numbers solved so the grabbed point follows the pointer, each giving a state. */
export interface VaryNode<L> {
  readonly _tag: "Vary"
  readonly params: Params
  readonly state: (params: Params) => L
  readonly constraint?: ((params: Params) => Params) | undefined
  readonly guess?: ((params: Params) => Point) | undefined
  readonly step?: Params | undefined
}

/** What a custom operator sees on a move: the pointer, each child's distance in screen px, and the child shown. */
export interface CustomView {
  readonly pointer: Point
  /** Each child's distance from the pointer, in screen px; `Infinity` for one with no target yet. */
  readonly distances: ReadonlyArray<number>
  /** The child shown before this move, by index. */
  readonly shown: number | undefined
}

/** A user-defined operator: picks among its children by what it sees (`CustomView`). Plain and total. */
export interface CustomNode<M, A, L> {
  readonly _tag: "Custom"
  readonly name: string
  readonly nodes: ReadonlyArray<Node<M, A, L>>
  readonly choose: (view: CustomView) => number | undefined
}

/** The drag algebra's tree over a state `M`, its states held as `L`: written (`Written<A>`) or keyed (`Choice<A>`). */
export type Node<M, A, L> =
  | { readonly _tag: "Fixed"; readonly state: L; readonly guess?: Point | undefined }
  | VaryNode<L>
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: L; readonly in: "state" | "start" }
  | {
    readonly _tag: "Closest"
    readonly nodes: ReadonlyArray<Node<M, A, L>>
    readonly stickiness: number
    readonly lockPast?: number | undefined
  }
  | { readonly _tag: "Between"; readonly nodes: ReadonlyArray<Node<M, A, L>>; readonly sharpness: number }
  | {
    readonly _tag: "WhenFar"
    readonly node: Node<M, A, L>
    readonly background: Node<M, A, L>
    readonly gapIn: number
    readonly gapOut: number
  }
  | { readonly _tag: "Switch"; readonly state: L; readonly follow: (model: M) => Node<M, A, L> }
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


export class SpecImpl<S, A> extends Pipeable.Class implements Spec<S, A> {
  readonly node: WrittenNode<S, A>
  readonly [SpecTypeId]: { readonly _S: (_: S) => S; readonly _A: (_: never) => A } = { _S: identity, _A: identity }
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

const none = <S, A, L>(): Node<S, A, L> => ({ _tag: "Closest", nodes: [], stickiness: 0 })

export const isSpec = (u: unknown): u is Spec<unknown, unknown> =>
  Predicate.hasProperty(u, SpecTypeId) && Predicate.isObject(u[SpecTypeId])

const isMade = <S, A>(spec: Spec<S, A>): spec is SpecImpl<S, A> => Predicate.hasProperty(spec, "node")

export const nodeOf = <S, A>(spec: Spec<S, A>): WrittenNode<S, A> => (isMade(spec) ? spec.node : none())

export const nudged = <L>(node: VaryNode<L>, i: number, sign: number, shift = 1): Params =>
  Array.map(node.params, (x, j) => (j === i ? x + sign * shift * (node.step?.[j] ?? 8) : x))

/** The one tolerance a constraint is held to, by the solver and by what a spec reaches alike. */
export const TOLERANCE = 1e-6

export const fitsConstraint = <L>(node: VaryNode<L>, q: Params): boolean =>
  node.constraint === undefined || Array.every(node.constraint(q), Number.isLessThanOrEqualTo(TOLERANCE))

export type StateNode<M, A, L> = Extract<Node<M, A, L>, { readonly state: L }>

export const isState = <M, A, L>(s: Node<M, A, L>): s is StateNode<M, A, L> =>
  s._tag === "Fixed" || s._tag === "Switch" || s._tag === "DropTarget"

/** How a target keys and words an action, and whether it changes nothing: what `resolve` reads of a target. */
export interface Keys<A> {
  readonly keyOf?: ((action: A) => string) | undefined
  readonly labelOf?: ((action: A) => string) | undefined
  readonly unchanged?: ((action: A) => boolean) | undefined
}

/** A written state keyed: the author's key, else the target's, else `fallback` (its place in the spec). */
export const choiceOf = <A>(keys: Keys<A>, w: Written<A>, fallback: string): Choice<A> => {
  const key = w.key ?? keys.keyOf?.(w.action) ?? fallback
  return { key, label: w.label ?? keys.labelOf?.(w.action) ?? key, action: w.action, same: keys.unchanged?.(w.action) ?? false }
}

/**
 * A written spec keyed for the engine: every state's key, words and sameness read off the target. A state with no key
 * of its own or the target's is keyed by its path in the spec, so two of them never share a key; a vary's states by
 * their numbers.
 */
export const resolve = <S, A>(root: WrittenNode<S, A>, keys: Keys<A>): Keyed<S, A> => {
  const go = (n: WrittenNode<S, A>, path: string): Keyed<S, A> => {
    switch (n._tag) {
      case "Fixed":
      case "DropTarget":
        return { ...n, state: choiceOf(keys, n.state, `state:${path}`) }
      case "Switch":
        return {
          _tag: "Switch",
          state: choiceOf(keys, n.state, `switch:${path}`),
          follow: (model) => go(n.follow(model), `${path}>`)
        }
      case "Vary":
        return { ...n, state: (q) => choiceOf(keys, n.state(q), `vary:${path}:${Array.join(Array.map(q, String), ",")}`) }
      case "Closest":
      case "Between":
        return { ...n, nodes: Array.map(n.nodes, (c, i) => go(c, `${path}.${i}`)) }
      case "WhenFar":
        return { ...n, node: go(n.node, `${path}.0`), background: go(n.background, `${path}.1`) }
      case "OnDrop":
        return {
          _tag: "OnDrop",
          node: go(n.node, `${path}.0`),
          f: (c, model) => {
            const next = n.f({ action: c.action, key: c.key, label: c.label }, model)
            return next.action === c.action ? c : choiceOf(keys, next, `${c.key}:dropped`)
          }
        }
      case "Floating":
      case "During":
      case "Chaining":
      case "Transition":
        return { ...n, node: go(n.node, `${path}.0`) }
      case "Custom":
        return { ...n, nodes: Array.map(n.nodes, (c, i) => go(c, `${path}.${i}`)) }
      default:
        return n satisfies never
    }
  }
  return go(root, "0")
}

/** Every state a keyed spec reaches, each key once, in the keyboard's order; a state that changes nothing is left out. */
export const reach = <M, A>(root: Keyed<M, A>, shift = 1): ReadonlyArray<Choice<A>> => {
  const out: Array<Choice<A>> = []
  const seen = new Set<string>()
  const add = (c: Choice<A>) => {
    if (c.same || seen.has(c.key)) return
    seen.add(c.key)
    out.push(c)
  }
  const walk = (s: Keyed<M, A>): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
        return add(s.state)
      case "Vary":
        return Array.forEach(s.params, (_, i) => {
          for (const sign of [-1, 1]) {
            const q = nudged(s, i, sign, shift)
            if (fitsConstraint(s, q)) add(s.state(q))
          }
        })
      case "Closest":
      case "Between":
      case "Custom":
        return Array.forEach(s.nodes, walk)
      case "WhenFar":
        walk(s.node)
        return walk(s.background)
      case "Floating":
      case "OnDrop":
      case "During":
      case "Chaining":
      case "Transition":
        return walk(s.node)
      default:
        return s satisfies never
    }
  }
  walk(root)
  return out
}

/** The transitions a spec asks for: the first `withDropTransition` and `withBranchTransition` on its tree. */
export const transitions = <M, A, L>(
  root: Node<M, A, L>
): { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } => {
  const out: { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } = {}
  const walk = (s: Node<M, A, L>): void => {
    if (out.drop !== undefined && out.branch !== undefined) return
    switch (s._tag) {
      case "Fixed":
      case "Vary":
      case "DropTarget":
      case "Switch":
        return
      case "Closest":
      case "Between":
      case "Custom":
        for (const c of s.nodes) walk(c)
        return
      case "WhenFar":
        walk(s.node)
        walk(s.background)
        return
      case "Transition":
        out[s.which] ??= s.options
        walk(s.node)
        return
      case "Floating":
      case "OnDrop":
      case "During":
      case "Chaining":
        walk(s.node)
        return
      default:
        s satisfies never
    }
  }
  walk(root)
  return out
}
