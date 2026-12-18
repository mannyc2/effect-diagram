/**
 * The Stage-1 cache: a laid-out subtree kept by its node's structural hash, its constraints and its qualify prefix,
 * and handed out again only when `Equal.equals` says the node is the same, the constraints and prefix are equal and it
 * was measured with the same look and text metrics. A hit is a deep copy, so later moves never reach what is kept.
 * Only nodes whose layout depends on nothing outside them are kept: leaves that measure, custom layouts
 * and fixed-size containers (relayout boundaries), and sealed or qualified scopes. A scene leaf or a bulk leaf is not:
 * its layout is its own size, cheaper to read again than its marks or its data are to hash. A one-shot preparation (one
 * that keeps nothing for a next and has no last to reuse, as `compile` and `compileSync`) keeps and finds nothing: what
 * it would keep is thrown away with it.
 *
 * Given a sink that takes `Observe.CACHE`, each answer is a `CacheOp` of `visual/stage1`: a `hit` (a kept layout handed
 * out), a `miss` (a node that may be kept but is not yet), a `store` (a layout made and kept), a `clone` (a previous
 * preparation's entry copied into this one's), and an `invalidate` (a previous preparation's cache dropped, made under
 * another look or metrics). Each names the node by its own id when it has one, and a hit, a store and a clone say how
 * many nodes the subtree has.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Option from "effect/Option"
import { clone, type Laid, qualified } from "./laid.ts"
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
  /** Whether it keeps and finds layouts: not for a one-shot preparation (see the module). */
  readonly live: boolean
  /** Where its answers are told, when the sink takes `Observe.CACHE`. */
  readonly sink?: Observe.Sink | undefined
}

/** The entries a cache holds. */
const entriesIn = (kept: ReadonlyMap<number, ReadonlyArray<Entry>>): number =>
  Array.reduce(Array.fromIterable(kept.values()), 0, (n, list) => n + list.length)

/**
 * A cache for one pass of a preparation, reusing a previous one's entries when they were made under the same look and
 * metrics; one made under others is dropped (`invalidate`), told on the preparation's first pass (`first`) only: a
 * pass run again for an async layout's answers drops the same cache again. With `retain` false and no previous to
 * reuse, it keeps and finds nothing, and tells nothing but that.
 */
export const make = (
  env: readonly [unknown, unknown],
  previous: Store | undefined,
  retain = true,
  sink?: Observe.Sink,
  first = true
): Store => {
  const same = previous !== undefined && previous.env[0] === env[0] && previous.env[1] === env[1]
  if (first && previous !== undefined && !same && sink !== undefined && (sink.mask & Observe.CACHE) !== 0) {
    sink.emit({ _tag: "CacheOp", cache: "visual/stage1", op: "invalidate", size: entriesIn(previous.next) })
  }
  return { env, previous: same ? previous.next : undefined, next: new Map(), live: retain || same, sink }
}

/**
 * The cache a preparation keeps for the next, once its pass is done: what it holds now under the look and metrics it
 * was made with, and neither the sink its pass told nor the last preparation's entries (each it reused is copied in),
 * so a prepared visual kept for good holds no recorder and no layouts but its own.
 */
export const kept = (store: Store): Store =>
  store.previous === undefined && store.sink === undefined
    ? store
    : { env: store.env, previous: undefined, next: store.next, live: store.live }

/** The nodes of a laid-out subtree. */
const sizeOf = (l: Laid): number => Array.reduce(l.children, 1, (n, c) => n + sizeOf(c))

/** A cache answer told: the node named by its own id when it has one, and for a kept subtree, its size. */
const tell = (
  sink: Observe.Sink,
  op: "hit" | "miss" | "store" | "clone",
  node: Node,
  prefix: string,
  laid?: Laid
): void => {
  const id = node.id ?? node.names[0]
  sink.emit({
    _tag: "CacheOp",
    cache: "visual/stage1",
    op,
    ...(id === undefined ? {} : { key: qualified(prefix, id) }),
    ...(laid === undefined ? {} : { size: sizeOf(laid) })
  })
}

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

// A scene leaf or a bulk leaf is not kept: laying it out reads its size, which costs less than hashing every mark or
// datum it holds.
const KEPT = /*#__PURE__*/ new Set(["Text", "Custom", "Qualify", "Local", "Relations"])

/** Whether a node's layout may be kept in a store. */
const keeps = (store: Store, node: Node): boolean => store.live && (KEPT.has(node._tag) || fixed(node))

const keyOf = (node: Node, c: BoxConstraints, prefix: string): number =>
  Hash.combine(
    Hash.combine(Hash.hash(node), Hash.string(prefix)),
    Hash.array([c.minW, c.maxW, c.minH, c.maxH])
  )

const same = (e: Entry, node: Node, c: BoxConstraints, prefix: string): boolean =>
  e.prefix === prefix && e.c.minW === c.minW && e.c.maxW === c.maxW && e.c.minH === c.minH && e.c.maxH === c.maxH &&
  Equal.equals(e.node, node)

/** Keeps a copy of a node's layout under `key`. */
const keep = (store: Store, key: number, node: Node, c: BoxConstraints, prefix: string, laid: Laid): void => {
  const entry = { node, c, prefix, laid: clone(laid) }
  const list = store.next.get(key)
  if (list === undefined) store.next.set(key, [entry])
  else list.push(entry)
}

/**
 * A kept layout of the node, as a fresh copy, when there is one: this preparation's, else the previous one's, copied
 * into this one's.
 */
export const get = (store: Store, node: Node, c: BoxConstraints, prefix: string): Laid | undefined => {
  if (!keeps(store, node)) return undefined
  const key = keyOf(node, c, prefix)
  const hit = (entries: ReadonlyArray<Entry> | undefined) =>
    Option.getOrUndefined(Array.findFirst(entries ?? [], (e) => same(e, node, c, prefix)))
  const own = hit(store.next.get(key))
  const found = own ?? hit(store.previous?.get(key))
  const sink = store.sink
  if (found === undefined) {
    if (sink !== undefined && (sink.mask & Observe.CACHE) !== 0) tell(sink, "miss", node, prefix)
    return undefined
  }
  if (sink !== undefined && (sink.mask & Observe.CACHE) !== 0) tell(sink, "hit", node, prefix, found.laid)
  if (own === undefined) {
    keep(store, key, node, c, prefix, found.laid)
    if (sink !== undefined && (sink.mask & Observe.CACHE) !== 0) tell(sink, "clone", node, prefix, found.laid)
  }
  return clone(found.laid)
}

/** Keeps a copy of a node's layout. */
export const put = (store: Store, node: Node, c: BoxConstraints, prefix: string, laid: Laid): void => {
  if (!keeps(store, node)) return
  keep(store, keyOf(node, c, prefix), node, c, prefix, laid)
  const sink = store.sink
  if (sink !== undefined && (sink.mask & Observe.CACHE) !== 0) tell(sink, "store", node, prefix, laid)
}
