/**
 * Any diagram model as an `effect/Graph`, for graph algorithms (reachability, cycles, shortest paths) over a model's
 * parts: the parts other parts reference are vertices, the parts with two ends are edges, read from the catalog
 * (`Part.ref` with `end`). An edge whose end names no vertex is left out, as drawing leaves it out. Memoized per model.
 * `tied` follows every reference of a model, for a page whose reader picks a part: what stays lit beside it.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Keys from "./internal/model/keys.ts"
import * as PartRef from "./internal/model/ref.ts"
import type * as Part from "./Part.ts"

/** `read` of a type and a model, kept per catalog and model. */
const perModel = <A>(read: <M, E>(self: Part.Cataloged<M, E>, model: M) => A) => {
  // Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
  const memos = new WeakMap<Part.Catalog, WeakMap<object, A>>()
  return <M, E>(self: Part.Cataloged<M, E>) => {
    let memo = memos.get(self.catalog)
    if (memo === undefined) memos.set(self.catalog, memo = new WeakMap())
    const kept = memo
    return (model: M): A => {
      if (!Predicate.isObjectOrArray(model)) return read(self, model)
      const known = kept.get(model)
      if (known !== undefined) return known
      const made = read(self, model)
      kept.set(model, made)
      return made
    }
  }
}

const graphOf = /*#__PURE__*/ perModel((self, model): Graph.DirectedGraph<Part.Ref, Part.Ref> => {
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
  return Graph.directed<Part.Ref, Part.Ref>((g) => {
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
})

/**
 * The model's graph: vertex data and edge data are the parts' refs.
 * @stability unstable
 */
export const of: <M, E>(self: Part.Cataloged<M, E>) => (model: M) => Graph.DirectedGraph<Part.Ref, Part.Ref> = graphOf

/** One part naming another, by their keys: as an end of the line it is, as what it sits in, or otherwise. */
interface Naming {
  readonly by: string
  readonly names: string
  readonly end: boolean
  readonly inside: boolean
}

/** A model's references that name a part it has, by the part that names and by the part named. */
const namingsOf = /*#__PURE__*/ perModel((self, model) => {
  const keys = new Map(
    Array.map(self.collections, (c) => [c.key, Keys.keysOf(Keys.elementsOf(model, c.key), c)] as const)
  )
  const held = new Set(
    Array.flatMap([...keys], ([collection, ids]) => Array.map(ids, (id) => PartRef.key({ collection, id })))
  )
  const all = Array.flatMap(Keys.references(self.catalog.refs, model), ({ i, site, v }): ReadonlyArray<Naming> => {
    const id = keys.get(site.from)?.[i]
    if (id === undefined || typeof v !== "string") return []
    const named = PartRef.resolveRef(site, v, (ref) => held.has(PartRef.key(ref)))
    const by = PartRef.key({ collection: site.from, id })
    return Array.map(
      Option.toArray(named),
      (ref) => ({ by, names: PartRef.key(ref), end: site.end !== undefined, inside: site.parent })
    )
  })
  return { by: Array.groupBy(all, (n) => n.by), of: Array.groupBy(all, (n) => n.names) }
})

/** The namings held under a key, none for one no part has (`constructor` too). */
const heldBy = (all: Readonly<Record<string, ReadonlyArray<Naming>>>, key: string): ReadonlyArray<Naming> =>
  Option.getOrElse(Record.get(all, key), () => [])

/**
 * What a picked part is tied to, by key, the part itself first: each part it names (its group, its parent, what a note
 * is for, a line's two ends), each part that names it, and where that is a line, the part at its other end; then all
 * that sits inside it, at any depth, with the lines between. A page draws the rest faint, as a board does for its
 * selection.
 *
 * ```ts
 * const lit = GraphView.tied(Flowchart)(model)("nodes/check") // the box, its arrows, and the boxes they lead to
 * ```
 *
 * @stability unstable
 */
export const tied = <M, E>(self: Part.Cataloged<M, E>): (model: M) => (part: string) => ReadonlyArray<string> => {
  const read = namingsOf(self)
  return (model) => (part) => {
    const { by, of } = read(model)
    const namers = (key: string) => heldBy(of, key)
    const ends = (line: string) => Array.flatMap(heldBy(by, line), (n) => n.end ? [n.names] : [])
    // Walked while it grows, so it holds every depth, and a part inside itself ends it.
    const inside = new Set([part])
    for (const at of inside) for (const n of namers(at)) if (n.inside) inside.add(n.by)
    const within = [...inside]
    const into = Array.flatMap(within, (at) => namers(at))
    return [
      ...new Set([
        part,
        ...Array.map(heldBy(by, part), (n) => n.names),
        ...Array.flatMap(namers(part), (n) => n.end ? [n.by, ...ends(n.by)] : [n.by]),
        ...Array.flatMap(within, (at) => [at, ...ends(at)]),
        ...Array.flatMap(into, (n) => n.end && Array.every(ends(n.by), (end) => inside.has(end)) ? [n.by] : [])
      ])
    ]
  }
}
