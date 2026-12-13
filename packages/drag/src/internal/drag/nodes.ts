/**
 * The drag algebra as data (L-plain): a spec is its node tree behind the public `Drag.Spec`. What a spec reaches, in
 * the keyboard's order, and the transitions it asks for are read off the tree. The engine runs it: `match.ts` builds a
 * drag's memory from it and matches the pointer, `land.ts` admits each landed render, `view.ts` shows the result,
 * `engine.ts` schedules the renders.
 */
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import { type Choice, type Frame, type Spec, SpecTypeId } from "./dragTypes.ts"

type Point = Scene.Point

export type Params = ReadonlyArray<number>

export interface VaryNode {
  readonly _tag: "Vary"
  readonly params: Params
  readonly state: (params: Params) => Choice
  readonly constraint?: ((params: Params) => Params) | undefined
  readonly guess?: ((params: Params) => Point) | undefined
  readonly step?: Params | undefined
}

export type Node<M> =
  | { readonly _tag: "Fixed"; readonly state: Choice; readonly guess?: Point | undefined }
  | VaryNode
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: Choice; readonly in: "state" | "start" }
  | { readonly _tag: "Closest"; readonly nodes: ReadonlyArray<Node<M>>; readonly stickiness: number }
  | { readonly _tag: "Between"; readonly nodes: ReadonlyArray<Node<M>>; readonly sharpness: number }
  | { readonly _tag: "WhenFar"; readonly node: Node<M>; readonly background: Node<M>; readonly gap: number }
  | { readonly _tag: "Switch"; readonly state: Choice; readonly follow: (model: M) => Spec<M> }
  | { readonly _tag: "Floating"; readonly node: Node<M>; readonly snap?: number | undefined }
  | { readonly _tag: "OnDrop"; readonly node: Node<M>; readonly f: (choice: Choice, model: M) => Choice }
  | { readonly _tag: "During"; readonly node: Node<M>; readonly f: (scene: Scene.Scene, frame: Frame) => Scene.Scene }
  | { readonly _tag: "Chaining"; readonly node: Node<M> }
  | {
    readonly _tag: "Transition"
    readonly node: Node<M>
    readonly which: "drop" | "branch"
    readonly options: Transition.TransitionOptions
  }

/** A spec is its node behind the public interface. */
export class SpecImpl<M> extends Pipeable.Class implements Spec<M> {
  readonly node: Node<M>
  constructor(node: Node<M>) {
    super()
    this.node = node
  }
  [SpecTypeId](model: M): M {
    return model
  }
}

export const make = <M>(node: Node<M>): Spec<M> => new SpecImpl(node)

const none = <M>(): Node<M> => ({ _tag: "Closest", nodes: [], stickiness: 0 })

/** Whether a value is a drag spec: it carries the spec brand. Total. */
export const isSpec = (u: unknown): u is Spec<unknown> =>
  Predicate.hasProperty(u, SpecTypeId) && Predicate.isFunction(u[SpecTypeId])

/** Whether a spec was made here, and so holds its node. */
const isMade = <M>(spec: Spec<M>): spec is SpecImpl<M> => Predicate.hasProperty(spec, "node")

/** A spec's node: the one it was made with, or none for a spec made outside this module. */
export const nodeOf = <M>(spec: Spec<M>): Node<M> => (isMade(spec) ? spec.node : none())

export const nudged = (node: VaryNode, i: number, sign: number, shift = 1): Params =>
  Array.map(node.params, (x, j) => (j === i ? x + sign * shift * (node.step?.[j] ?? 8) : x))

export const fitsConstraint = (node: VaryNode, q: Params): boolean =>
  node.constraint === undefined || Array.every(node.constraint(q), Number.isLessThanOrEqualTo(1e-9))

export type StateNode<M> = Extract<Node<M>, { readonly state: Choice }>

export const isState = <M>(s: Node<M>): s is StateNode<M> =>
  s._tag === "Fixed" || s._tag === "Switch" || s._tag === "DropTarget"

/** Every discrete state the spec reaches, in the walk's order; a vary adds its state nudged per number. */
export const reach = <M>(root: Node<M>, shift = 1): ReadonlyArray<Choice> => {
  const out: Array<Choice> = []
  const seen = new Set<string>()
  const add = (c: Choice) => {
    if (c.patch.length === 0 || seen.has(c.key)) return
    seen.add(c.key)
    out.push(c)
  }
  const walk = (s: Node<M>): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
        return add(s.state)
      case "Vary":
        return Array.forEach(s.params, (_, i) => {
          for (const sign of [-1, 1]) {
            const q = nudged(s, i, sign, shift)
            if (s.constraint === undefined || Array.every(s.constraint(q), Number.isLessThanOrEqualTo(0))) {
              add(s.state(q))
            }
          }
        })
      case "Closest":
      case "Between":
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

/** The transitions a spec asks for (`withDropTransition`, `withBranchTransition`), walking the full tree (#14). */
export const transitions = <M>(
  root: Node<M>
): { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } => {
  const out: { drop?: Transition.TransitionOptions; branch?: Transition.TransitionOptions } = {}
  const walk = (s: Node<M>): void => {
    if (out.drop !== undefined && out.branch !== undefined) return
    switch (s._tag) {
      case "Fixed":
      case "Vary":
      case "DropTarget":
      case "Switch":
        return
      case "Closest":
      case "Between":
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
