/** The views' memo tables: a value made once for a key, and a value made once for a list of keys. */
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"

export const memo = <K, V>(map: { get(k: K): V | undefined; set(k: K, v: V): unknown }, key: K, make: () => V): V => {
  let v = map.get(key)
  if (v === undefined) map.set(key, v = make())
  return v
}

/**
 * A table of values by a list of keys, a level per key, each key told by identity: an object's level is held weakly
 * (a model no one holds takes what was made for it along), any other value's by the value. It numbers no object, so
 * it keeps no count.
 */
export interface Keyed<V> {
  readonly objects: WeakMap<object, Keyed<V>>
  readonly values: Map<unknown, Keyed<V>>
  made?: { readonly value: V }
}

/** An empty table. */
export const keyed = <V>(): Keyed<V> => ({ objects: new WeakMap(), values: new Map() })

const under = <V>(table: Keyed<V>, key: unknown): Keyed<V> =>
  Predicate.isObjectKeyword(key) ? memo(table.objects, key, keyed<V>) : memo(table.values, key, keyed<V>)

/** The value made once for `keys`, in their order: the same keys again give the value made the first time. */
export const memoAll = <V>(table: Keyed<V>, keys: ReadonlyArray<unknown>, make: () => V): V => {
  const leaf = Array.reduce(keys, table, under)
  return (leaf.made ??= { value: make() }).value
}
