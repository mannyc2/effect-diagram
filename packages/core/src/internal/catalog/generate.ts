/**
 * The catalog's drags as specs (s1's generator, on the algebra): every state is a `fixed` with a guess read from the
 * scene on screen in one pass, or a `vary`. A part gets one spec per gesture it has, and `all`, the default. Plain.
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Drag from "@effect-diagram/drag/Drag"
import type { Draggable, Generated, Node } from "./types.ts"
import { closest, contextOf, fixed } from "./context.ts"
import { endNodes, intoNodes, orderNodes } from "./gestures.ts"
import { moveNodes } from "./moves.ts"
import { valueNode } from "./values.ts"

export const generate = <M>(
  diagram: Draggable<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Drag.Grab
): Generated<M> => {
  const stay = fixed<M>({ key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] })
  const cx = contextOf(diagram.catalog, model, scene, part, grab)
  if (cx === undefined) {
    return { stay, into: undefined, order: undefined, move: undefined, value: undefined, end: undefined, all: stay }
  }
  const moved = moveNodes<M>(cx, diagram)
  const free = Array.isArray(moved) ? undefined : moved
  const moves = Array.isArray(moved) ? moved : []
  const into = intoNodes<M>(cx)
  const order = orderNodes<M>(cx)
  const end = endNodes<M>(cx)
  const value = valueNode<M>(cx)
  const some = (nodes: ReadonlyArray<Node<M>>) => (nodes.length === 0 ? undefined : closest(nodes))
  const discrete = [...into, ...order, ...moves, ...end]
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; past
  // 48 px from all of them the part floats where it was, or moves freely (a pin, a value), and comes back inside 40.
  const vary = free ?? value
  const background: Node<M> = vary ?? Drag.withFloating(stay)
  const near: Node<M> = Drag.withFloating(closest([stay, ...discrete]))
  const all: Node<M> = discrete.length === 0 && vary !== undefined
    ? vary
    : Drag.whenFar(near, background, { gapIn: 40, gapOut: 48 })
  return {
    stay,
    into: some(into),
    order: some(order),
    move: free ?? some(moves),
    value,
    end: some(end),
    all
  }
}

/** Whether a collection's parts have ends a drag can move (a line's `from` and `to`). */
export const hasEnds = (catalog: Part.Catalog, collection: string): boolean =>
  Array.some(catalog.refs, (r) => r.from === collection && r.end !== undefined)
