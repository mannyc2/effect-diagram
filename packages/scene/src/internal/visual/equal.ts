/**
 * Structure, not identity: two visuals built alike are `Equal` and hash alike, so Stage 1's cache finds a subtree a
 * new tree shares with the last one, and checks the hit with `Equal.equals` (a 31-bit hash collides too often at scale
 * to be trusted alone). A closure (a bulk encoder, a custom solve) is stood for by the node's `(key, version)` pair: an
 * inline closure is a new object on every render, and the pair is the author's promise that it does the same thing.
 * Refs and relations compare by their fields the same way. The hash of a node is kept per node (a pure memo).
 */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Predicate from "effect/Predicate"

const BRANDS = /*#__PURE__*/ new Set(["~effect-diagram/scene/Visual", "_mode"])

/** An object's own string-keyed fields, in order (a node's are all its own and enumerable). */
export const entries = (o: object): ReadonlyArray<readonly [string, unknown]> =>
  Array.map(Array.filter(Reflect.ownKeys(o), Predicate.isString), (key) => [key, Reflect.get(o, key)] as const)

/** The fields compared: own enumerable ones, but the brand; closures only where no `(key, version)` stands for them. */
const fields = (o: object): ReadonlyArray<readonly [string, unknown]> => {
  const keyed = Predicate.hasProperty(o, "key") && Predicate.hasProperty(o, "version")
  return Array.filter(entries(o), ([key, value]) => !BRANDS.has(key) && !(keyed && Predicate.isFunction(value)))
}

/** Whether two objects of one prototype have equal fields, closures aside where a key and version stand for them. */
export const sameFields = (a: object, b: object): boolean => {
  if (a === b) return true
  const [x, y] = [fields(a), fields(b)]
  if (x.length !== y.length) return false
  const other = new Map(y)
  return Array.every(x, ([key, value]) => other.has(key) && Equal.equals(value, other.get(key)))
}

/**
 * A hash of an object's fields, consistent with `sameFields`: each field's key and value hashed together, the fields
 * mixed by xor, so the order they were added in (a modifier before or after another) does not count, as it does not
 * for `sameFields`.
 */
export const fieldsHash = (o: object): number => {
  let mixed = 0
  for (const [key, value] of fields(o)) mixed ^= Hash.combine(Hash.string(key), Hash.hash(value))
  return Hash.optimize(Hash.combine(Hash.string(o.constructor === Object ? "object" : "node"), mixed))
}

// A pure memo: a node is immutable, so its hash never changes; with or without it the hash is the same.
const hashes = /*#__PURE__*/ new WeakMap<object, number>()

/** Two nodes of one kind with equal fields. */
export const nodeEquals = (a: object, b: object): boolean =>
  a === b || (Predicate.hasProperty(a, "_tag") && Predicate.hasProperty(b, "_tag") && a._tag === b._tag &&
    nodeHash(a) === nodeHash(b) && sameFields(a, b))

/** A node's structural hash. */
export const nodeHash = (node: object): number => {
  const known = hashes.get(node)
  if (known !== undefined) return known
  const h = fieldsHash(node)
  hashes.set(node, h)
  return h
}
