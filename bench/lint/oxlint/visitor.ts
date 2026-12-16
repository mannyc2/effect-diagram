/**
 * Visitors whose handlers are Effects: a record from a node type to what runs on each node of that type. Vendored
 * from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use, with a plain guard before
 * each handler: oxlint calls a visitor on every node of its type (a CallExpression rule on every call of the repo), so
 * the cheap syntax test runs in plain JS and only the nodes it keeps enter Effect.
 */
import type { ESTree, Visitor as OxlintVisitor } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import type { RuleContext } from "./ruleContext.ts"

/** What runs on a node: it reads and reports through `RuleContext`, and cannot fail (oxlint's API is synchronous). */
export type Handler<N = ESTree.Node> = (node: N) => Effect.Effect<void, never, RuleContext>

/** Whether a node is one a handler looks at: plain syntax, decided before any Effect runs. */
export type Guard<N = ESTree.Node> = (node: N) => boolean

/** A node type's handler and the guard in front of it. */
export interface Entry {
  readonly when: Guard
  readonly handler: Handler
}

/** Node types (and `Type:exit`) to their entries. */
export interface EffectVisitor {
  readonly [type: string]: Entry
}

type NodeOf<H> = H extends (node: infer N) => unknown ? N : ESTree.Node

/** The node a handler of `K` is given: oxlint's own type for a known key, any node for another. */
export type NodeType<K extends string> = K extends keyof OxlintVisitor ? NodeOf<Exclude<OxlintVisitor[K], undefined>>
  : ESTree.Node

const always: Guard = () => true

/** A visitor of one node type, run on the nodes `when` keeps (every node of the type, without one). */
export const on = <K extends string>(
  type: K,
  handler: Handler<NodeType<K>>,
  when?: Guard<NodeType<K>>
): EffectVisitor => ({
  // oxlint hands a handler only the nodes of its key's type.
  [type]: { handler: handler as Handler, when: (when ?? always) as Guard }
})

const both = (left: Entry, right: Entry): Entry => ({
  when: (node) => left.when(node) || right.when(node),
  handler: (node) =>
    Effect.andThen(
      left.when(node) ? left.handler(node) : Effect.void,
      right.when(node) ? right.handler(node) : Effect.void
    )
})

/** One visitor of several: where two handle one node type, both run (each behind its own guard), left first. */
export const merge = (...visitors: ReadonlyArray<EffectVisitor>): EffectVisitor =>
  Array.reduce(visitors, {}, (all: EffectVisitor, visitor) => Record.union(all, visitor, both))

/** oxlint's plain visitor: each guard in plain JS, and each handler it keeps run by `run` (the runtime boundary). */
export const toOxlint = (
  visitor: EffectVisitor,
  run: (effect: Effect.Effect<void, never, RuleContext>) => void
): OxlintVisitor =>
  Record.map(visitor, (entry) => (node: ESTree.Node) => {
    if (entry.when(node)) run(entry.handler(node))
  })
