/**
 * Any diagram model as an `effect/Graph`, for graph algorithms (reachability, cycles, shortest paths) over a model's
 * parts: the parts other parts reference are vertices, the parts with two ends are edges, read from the catalog
 * (`Part.ref` with `end`). An edge whose end names no vertex is left out, as drawing leaves it out. Memoized per model.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Keys from "./internal/model/keys.ts"
import * as PartRef from "./internal/model/ref.ts"
import type * as Part from "./Part.ts"

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const memos = /*#__PURE__*/ new WeakMap<Part.Catalog, WeakMap<object, Graph.DirectedGraph<Part.Ref, Part.Ref>>>()

/**
 * The model's graph: vertex data and edge data are the parts' refs.
 * @stability unstable
 */
export const of = <M, E>(self: Part.Cataloged<M, E>) => {
  const colls = self.collections
  const targets = new Set(Array.flatMap(self.catalog.refs, (r) => r.to))
  const edgeColls = Array.flatMap(colls, (coll) => {
    const ends = coll.ends
    if (ends === undefined) return []
    const site = (end: "from" | "to") =>
      Array.findFirst(PartRef.fieldRefs(self.catalog, coll.key), (r) => r.end === end)
    return Option.match(Option.all([site("from"), site("to")]), {
      onNone: () => [],
      onSome: (sites) => [{ coll, ends, sites }]
    })
  })
  let memo = memos.get(self.catalog)
  if (memo === undefined) memos.set(self.catalog, memo = new WeakMap())
  return (model: M): Graph.DirectedGraph<Part.Ref, Part.Ref> => {
    const known = Predicate.isObjectOrArray(model) ? memo.get(model) : undefined
    if (known !== undefined) return known
    const graph = Graph.directed<Part.Ref, Part.Ref>((g) => {
      const at = new Map<string, number>()
      for (const c of colls) {
        if (!targets.has(c.key)) continue
        for (const id of Keys.keysOf(Keys.elementsOf(model, c.key), c)) {
          const key = PartRef.key({ collection: c.key, id })
          if (!at.has(key)) at.set(key, Graph.addNode(g, { collection: c.key, id }))
        }
      }
      for (const { coll, ends, sites } of edgeColls) {
        const elements = Keys.elementsOf(model, coll.key)
        Array.forEach(Keys.keysOf(elements, coll), (id, i) => {
          // The vertex an end names: the first of the collections it may point into that holds the id.
          const vertex = (k: 0 | 1) => {
            const field = ends[k]
            const end = field !== undefined ? Keys.valueAt(elements[i], [field]) : undefined
            return typeof end === "string"
              ? Array.findFirst(
                sites[k].to,
                (collection) => Option.fromUndefinedOr(at.get(PartRef.key({ collection, id: end })))
              )
              : Option.none()
          }
          const edge = Option.all([vertex(0), vertex(1)])
          if (Option.isSome(edge)) Graph.addEdge(g, edge.value[0], edge.value[1], { collection: coll.key, id })
        })
      }
      return undefined
    })
    if (Predicate.isObjectOrArray(model)) memo.set(model, graph)
    return graph
  }
}
