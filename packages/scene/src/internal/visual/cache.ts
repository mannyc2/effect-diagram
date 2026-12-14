/**
 * The Stage-1 cache: a laid-out subtree kept by its node's structural hash, its constraints and its qualify prefix,
 * and handed out again only when `Equal.equals` says the node is the same, the constraints and prefix are equal and it
 * was measured with the same look and text metrics. A hit is a deep copy, so later moves never reach what is kept.
 * Only nodes whose layout depends on nothing outside them are kept: leaves that measure, bulk leaves, custom layouts
 * and fixed-size containers (relayout boundaries), and sealed or qualified scopes. A scene leaf is not: its layout is
 * its own size, cheaper to read again than its marks are to hash.
 */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Option from "effect/Option"
import { clone, type Laid } from "./laid.ts"
import type { Node } from "./node.ts"
import type { BoxConstraints } from "./visualTypes.ts"

interface Entry {
  readonly node: Node
  readonly c: BoxConstraints
  readonly prefix: string
  readonly laid: Laid
}

/** A cache of one preparation: what it found from the last one, and what it keeps for the next. */
export interface Store {
  /** What the look and the metrics were: a kept subtree is reused only under the same. */
  readonly env: readonly [look: unknown, metrics: unknown]
  readonly previous: ReadonlyMap<number, ReadonlyArray<Entry>> | undefined
  readonly next: Map<number, Array<Entry>>
  /** Hits, for tests of the cache. */
  hits: number
}

/** A cache for one preparation, reusing a previous one's entries when they were made under the same look and metrics. */
export const make = (env: readonly [unknown, unknown], previous: Store | undefined): Store => ({
  env,
  previous: previous !== undefined && previous.env[0] === env[0] && previous.env[1] === env[1]
    ? previous.next
    : undefined,
  next: new Map(),
  hits: 0
})

const fixed = (node: Node): boolean => {
  switch (node._tag) {
    case "Row":
    case "Column":
    case "Canvas":
      return node.options.width !== undefined && node.options.height !== undefined
    default:
      return false
  }
}

// A scene leaf is not kept: laying it out reads its size, which costs less than hashing every mark it holds.
const KEPT = /*#__PURE__*/ new Set(["Text", "Marks", "Custom", "Qualify", "Local", "Relations"])

/** Whether a node's layout may be kept. */
export const keeps = (node: Node): boolean => KEPT.has(node._tag) || fixed(node)

const keyOf = (node: Node, c: BoxConstraints, prefix: string): number =>
  Hash.combine(
    Hash.combine(Hash.hash(node), Hash.string(prefix)),
    Hash.array([c.minW, c.maxW, c.minH, c.maxH])
  )

const same = (e: Entry, node: Node, c: BoxConstraints, prefix: string): boolean =>
  e.prefix === prefix && e.c.minW === c.minW && e.c.maxW === c.maxW && e.c.minH === c.minH && e.c.maxH === c.maxH &&
  Equal.equals(e.node, node)

/** A kept layout of the node, as a fresh copy, when there is one. */
export const get = (store: Store, node: Node, c: BoxConstraints, prefix: string): Laid | undefined => {
  if (!keeps(node)) return undefined
  const key = keyOf(node, c, prefix)
  const hit = (entries: ReadonlyArray<Entry> | undefined) =>
    Option.getOrUndefined(Array.findFirst(entries ?? [], (e) => same(e, node, c, prefix)))
  const own = hit(store.next.get(key))
  const found = own ?? hit(store.previous?.get(key))
  if (found === undefined) return undefined
  store.hits++
  if (own === undefined) put(store, node, c, prefix, found.laid)
  return clone(found.laid)
}

/** Keeps a copy of a node's layout. */
export const put = (store: Store, node: Node, c: BoxConstraints, prefix: string, laid: Laid): void => {
  if (!keeps(node)) return
  const key = keyOf(node, c, prefix)
  const entry = { node, c, prefix, laid: clone(laid) }
  const list = store.next.get(key)
  if (list === undefined) store.next.set(key, [entry])
  else list.push(entry)
}
