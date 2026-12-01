/**
 * A checked diagram indexed for its layout: the diagram and each id's place, which every layout of a
 * flowchart reads. It's made from a `Checked` diagram alone, so a layout is never handed one nothing checked, and it
 * lives in layout because the layouts are what read it: the checked mark itself is internal/model/Checked.ts's, and is any
 * type's.
 */
import { Graph } from "effect"
import type { Checked } from "../model/Checked.ts"
import type { Diagram, Edge, Node } from "../../model/Diagram.ts"

/** A checked diagram with the indexes its layout reads: the place of each node, lane, band and group by id. */
export type Indexed = Readonly<{
  diagram: Checked<Diagram>
  nodeOf: ReadonlyMap<string, number>
  laneOf: ReadonlyMap<string, number>
  bandOf: ReadonlyMap<string, number>
  groupOf: ReadonlyMap<string, number>
}>

/**
 * The diagram's nodes and edges as Effect's Graph, each at the index it has in the diagram. An edge whose end no
 * node has is left out, so a diagram that checks has every edge at its own index.
 */
export const graphOf = (diagram: Diagram): Graph.DirectedGraph<Node, Edge> =>
  Graph.directed<Node, Edge>((mutable) => {
    const indexOf = new Map<string, number>()
    diagram.nodes.forEach((node) => {
      const index = Graph.addNode(mutable, node)
      if (!indexOf.has(node.id)) indexOf.set(node.id, index)
    })
    diagram.edges.forEach((edge) => {
      const from = indexOf.get(edge.from)
      const to = indexOf.get(edge.to)
      if (from !== undefined && to !== undefined) Graph.addEdge(mutable, from, to, edge)
    })
  })

const EMPTY_INDEX: ReadonlyMap<string, number> = new Map()
const indexCache = new WeakMap<ReadonlyArray<Readonly<{ id: string }>>, ReadonlyMap<string, number>>()

const placesOf = (items: ReadonlyArray<Readonly<{ id: string }>> | undefined): ReadonlyMap<string, number> => {
  if (items === undefined || items.length === 0) return EMPTY_INDEX
  let hit = indexCache.get(items)
  if (hit === undefined) indexCache.set(items, (hit = new Map(items.map((item, index) => [item.id, index]))))
  return hit
}

/** The checked diagram with its indexes, as a layout reads it. */
export const of = (diagram: Checked<Diagram>): Indexed => ({
  diagram,
  nodeOf: placesOf(diagram.nodes),
  laneOf: placesOf(diagram.lanes),
  bandOf: placesOf(diagram.bands),
  groupOf: placesOf(diagram.groups)
})
