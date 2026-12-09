/** The views' memo tables: a value made once for a key, and a number for an object. */

export const memo = <K, V>(map: { get(k: K): V | undefined; set(k: K, v: V): unknown }, key: K, make: () => V): V => {
  let v = map.get(key)
  if (v === undefined) map.set(key, v = make())
  return v
}

const objIds = /*#__PURE__*/ new WeakMap<object, number>()
let nextObjId = 1
export const objectId = (o: object): number => memo(objIds, o, () => nextObjId++)
