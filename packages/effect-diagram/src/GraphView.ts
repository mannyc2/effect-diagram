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

/**
 * The model's graph: vertex data and edge data are the parts' refs.
 * @stability unstable
 */
export const of = <M, E>(self: Diagram.Diagram<M, E>) => {
  const colls = Keys.collsOf(self.catalog)
  const targets = new Set(self.catalog.refs.flatMap((r) => r.to))
  const memo = new WeakMap<object, Graph.DirectedGraph<Part.Ref, Part.Ref>>()
  return (model: M): Graph.DirectedGraph<Part.Ref, Part.Ref> => {
    const known = typeof model === "object" && model !== null ? memo.get(model) : undefined
    if (known !== undefined) return known
    const graph = Graph.directed<Part.Ref, Part.Ref>((g) => {
      const at = new Map<string, number>()
      for (const c of colls) {
        if (!targets.has(c.key)) continue
        for (const id of Keys.keysOf(Keys.elementsOf(model, c.key), c)) {
          at.set(`${c.key}/${id}`, Graph.addNode(g, { collection: c.key, id }))
        }
      }
      for (const c of colls) {
        const sites = (["from", "to"] as const).map((end) =>
          self.catalog.refs.find((r) => r.from === c.key && r.end === end && r.at.length === 1)
        )
        if (c.ends === undefined) continue
        const elements = Keys.elementsOf(model, c.key)
        Keys.keysOf(elements, c).forEach((id, i) => {
          const [a, b] = sites.map((site, k) => {
            const end = Keys.valueAt(elements[i], [c.ends?.[k] ?? ""])
            return site?.to.map((key) => at.get(`${key}/${String(end)}`)).find((n) => n !== undefined)
          })
          if (a !== undefined && b !== undefined) Graph.addEdge(g, a, b, { collection: c.key, id })
        })
      }
      return undefined
    })
    if (typeof model === "object" && model !== null) memo.set(model, graph)
    return graph
  }
}
