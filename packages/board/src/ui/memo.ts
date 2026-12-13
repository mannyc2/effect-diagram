/** The views' memo tables: a value made once for a key, and a number for an object. */

export const memo = <K, V>(map: { get(k: K): V | undefined; set(k: K, v: V): unknown }, key: K, make: () => V): V => {
  let v = map.get(key)
  if (v === undefined) map.set(key, v = make())
  return v
}

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const objIds = /*#__PURE__*/ new WeakMap<object, number>()
// pattern-exception: PAT-14 — a count over the whole process by design: no two objects the views key share a number
// oxlint-disable-next-line effect-diagram/no-module-let
let nextObjId = 1
export const objectId = (o: object): number => memo(objIds, o, () => nextObjId++)
