/**
 * Visitors whose handlers are Effects: a record from a node type to what runs on each node of that type. Vendored
 * from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use.
 */
import type { ESTree, Visitor as OxlintVisitor } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import type { RuleContext } from "./ruleContext.ts"

/** What runs on a node: it reads and reports through `RuleContext`, and cannot fail (oxlint's API is synchronous). */
export type Handler<N = ESTree.Node> = (node: N) => Effect.Effect<void, never, RuleContext>

/** Node types (and `Type:exit`) to their handlers. */
export interface EffectVisitor {
  readonly [type: string]: Handler
}

type NodeOf<H> = H extends (node: infer N) => unknown ? N : ESTree.Node

/** The node a handler of `K` is given: oxlint's own type for a known key, any node for another. */
export type NodeType<K extends string> = K extends keyof OxlintVisitor ? NodeOf<Exclude<OxlintVisitor[K], undefined>>
  : ESTree.Node

/** A visitor of one node type. */
export const on = <K extends string>(type: K, handler: Handler<NodeType<K>>): EffectVisitor => ({
  // oxlint hands a handler only the nodes of its key's type.
  [type]: handler as Handler
})

/** One visitor of several: where two handle one node type, both run, left first. */
export const merge = (...visitors: ReadonlyArray<EffectVisitor>): EffectVisitor =>
  Array.reduce(
    visitors,
    {},
    (all: EffectVisitor, visitor) =>
      Record.union(all, visitor, (left, right): Handler => (node) => Effect.andThen(left(node), right(node)))
  )

/** oxlint's plain visitor, each handler run by `run` (the runtime boundary, in `Rule.define`). */
export const toOxlint = (
  visitor: EffectVisitor,
  run: (effect: Effect.Effect<void, never, RuleContext>) => void
): OxlintVisitor => Record.map(visitor, (handler) => (node: ESTree.Node) => run(handler(node)))
