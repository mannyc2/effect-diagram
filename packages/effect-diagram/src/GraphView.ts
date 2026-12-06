/**
 * Any diagram model as an `effect/Graph`, for graph algorithms (reachability, cycles, shortest paths) over a model's
 * parts: the parts other parts reference are vertices, the parts with two ends are edges, read from the catalog
 * (`Part.ref` with `end`). An edge whose end names no vertex is left out, as drawing leaves it out. Memoized per model.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Graph from "effect/Graph"
import type * as Diagram from "./Diagram.ts"
import * as Keys from "./internal/keys.ts"
import type * as Part from "./Part.ts"

const memos = /*#__PURE__*/ new WeakMap<Part.Catalog, WeakMap<object, Graph.DirectedGraph<Part.Ref, Part.Ref>>>()

/**
 * The model's graph: vertex data and edge data are the parts' refs.
 * @stability unstable
 */
export const of = <M, E>(self: Diagram.Diagram<M, E>) => {
  const colls = Keys.collsOf(self.catalog)
  const targets = new Set(self.catalog.refs.flatMap((r) => r.to))
  const edgeColls = colls.flatMap((coll) => {
    if (coll.ends === undefined) return []
    const from = self.catalog.refs.find((r) => r.from === coll.key && r.end === "from" && r.at.length === 1)
    const to = self.catalog.refs.find((r) => r.from === coll.key && r.end === "to" && r.at.length === 1)
    return from !== undefined && to !== undefined ? [{ coll, ends: coll.ends, sites: [from, to] as const }] : []
  })
  let memo = memos.get(self.catalog)
  if (memo === undefined) memos.set(self.catalog, memo = new WeakMap())
  return (model: M): Graph.DirectedGraph<Part.Ref, Part.Ref> => {
    const known = typeof model === "object" && model !== null ? memo.get(model) : undefined
    if (known !== undefined) return known
    const graph = Graph.directed<Part.Ref, Part.Ref>((g) => {
      const at = new Map<string, number>()
      for (const c of colls) {
        if (!targets.has(c.key)) continue
        for (const id of Keys.keysOf(Keys.elementsOf(model, c.key), c)) {
          const key = `${c.key}/${id}`
          if (!at.has(key)) at.set(key, Graph.addNode(g, { collection: c.key, id }))
        }
      }
      for (const { coll, ends, sites } of edgeColls) {
        const elements = Keys.elementsOf(model, coll.key)
        Keys.keysOf(elements, coll).forEach((id, i) => {
          const [a, b] = sites.map((site, k) => {
            const field = ends[k]
            const end = field !== undefined ? Keys.valueAt(elements[i], [field]) : undefined
            return typeof end === "string"
              ? site.to.map((key) => at.get(`${key}/${end}`)).find((n) => n !== undefined)
              : undefined
          })
          if (a !== undefined && b !== undefined) Graph.addEdge(g, a, b, { collection: coll.key, id })
        })
      }
      return undefined
    })
    if (typeof model === "object" && model !== null) memo.set(model, graph)
    return graph
  }
}
