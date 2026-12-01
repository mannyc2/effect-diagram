/**
 * Where a flowchart's node can go that its Schema doesn't say (REDESIGN.md at f57f40e5a, "Drag and motion for every type"):
 * each other place among the nodes of its lane and band, each other lane at each place among the nodes there with
 * its span kept, each other band, and in a columns layout each other row. A drag derived from the Schema reorders
 * the nodes and reconnects each reference, a node's group and a line's ends among them; these keep a node among its
 * mates, which no Schema says. The flowchart's and the swimlane's `moves` give them in words. None is checked here.
 */
import type * as Type from "../../draw/Type.ts"
import type { Columns, Diagram, Node } from "../../model/Diagram.ts"
import type { Of } from "../../model/Mark.ts"

const withNodes = (diagram: Diagram, nodes: ReadonlyArray<Node>): Diagram => ({ ...diagram, nodes })

/** The node taken out of the list and put before the node at `before` in what's left, or at the end. */
const reinserted = (nodes: ReadonlyArray<Node>, node: Node, before: number | undefined): ReadonlyArray<Node> => {
  const rest = nodes.filter((each) => each.id !== node.id)
  const at = before === undefined ? rest.length : before
  return [...rest.slice(0, at), node, ...rest.slice(at)]
}

/** Each place among the nodes `isMate` picks: before each of them, and after the last. */
const placesAmong = (nodes: ReadonlyArray<Node>, node: Node, isMate: (other: Node) => boolean): ReadonlyArray<ReadonlyArray<Node>> => {
  const rest = nodes.filter((each) => each.id !== node.id)
  const mates = rest.flatMap((each, index) => (isMate(each) ? [index] : []))
  const last = mates.at(-1)
  if (last === undefined) return [reinserted(nodes, node, undefined)]
  return [...mates.map((index) => reinserted(nodes, node, index)), reinserted(nodes, node, last + 1)]
}

/** The places among its mates other than the one the node has: putting it back where it is makes no new order. */
const otherPlaces = (nodes: ReadonlyArray<Node>, node: Node, isMate: (other: Node) => boolean): ReadonlyArray<ReadonlyArray<Node>> => {
  const at = nodes.findIndex((each) => each.id === node.id)
  return placesAmong(nodes, node, isMate).filter((order) => order.findIndex((each) => each.id === node.id) !== at)
}

const columnsOf = (diagram: Diagram): Columns | undefined => (diagram.layout?.type === "columns" ? diagram.layout : undefined)

const sameCell = (node: Node) => (other: Node): boolean => other.lane === node.lane && other.band === node.band

const withoutRow = (diagram: Diagram, id: string): Diagram => {
  const columns = columnsOf(diagram)
  if (columns?.rows?.[id] === undefined) return diagram
  const { [id]: _, ...rows } = columns.rows
  return { ...diagram, layout: { ...columns, rows } }
}

/**
 * Every order of a node among the nodes in its lane, and band where it has one: the diagram with the node before
 * each of them and after the last. Where a columns layout gives the node a row, each row instead: the node at
 * it, and the node that had it at the node's old one. The diagram as it stands is the first.
 */
const orders = (diagram: Diagram, id: string): ReadonlyArray<Diagram> => {
  const node = diagram.nodes.find((each) => each.id === id)
  if (node === undefined) return []
  const columns = columnsOf(diagram)
  const row = columns?.rows?.[id]
  if (columns !== undefined && row !== undefined) {
    const rows = columns.rows ?? {}
    const mates = diagram.nodes.filter((other) => other.id !== id && sameCell(node)(other))
    const taken = mates.flatMap((other) => {
      const at = rows[other.id]
      return at === undefined ? [] : [at]
    })
    const most = Math.max(row, ...taken) + 1
    const candidates = Array.from({ length: most + 1 }, (_, to): ReadonlyArray<Diagram> => {
      if (to === row) return []
      const swapped = mates.find((other) => rows[other.id] === to)
      const next = { ...rows, [id]: to, ...(swapped === undefined ? {} : { [swapped.id]: row }) }
      return [{ ...diagram, layout: { ...columns, rows: next } }]
    })
    return [diagram, ...candidates.flat()]
  }
  return [diagram, ...otherPlaces(diagram.nodes, node, sameCell(node)).map((nodes) => withNodes(diagram, nodes))]
}

/**
 * The node moved to each other lane, at each place among the nodes there: before each, and after the last. A node
 * that stretches across lanes keeps its span, shifted with it, and loses it where the span would run off the end.
 * Its own row in a columns layout goes, so it takes the first row free.
 */
const lanes = (diagram: Diagram, id: string): ReadonlyArray<Diagram> => {
  const node = diagram.nodes.find((each) => each.id === id)
  const ids = (diagram.lanes ?? []).map((lane) => lane.id)
  if (node === undefined || ids.length < 2) return []
  const from = node.lane === undefined ? -1 : ids.indexOf(node.lane)
  const span = node.through === undefined || from === -1 ? undefined : ids.indexOf(node.through) - from
  return ids.flatMap((lane, index): ReadonlyArray<Diagram> => {
    if (lane === node.lane) return []
    const last = span === undefined ? undefined : ids[index + span]
    const { through: _, ...rest } = node
    const moved: Node = last === undefined ? { ...rest, lane } : { ...rest, lane, through: last }
    const base = withoutRow(diagram, id)
    return placesAmong(base.nodes, moved, sameCell(moved)).map((nodes) => withNodes(base, nodes))
  })
}

/** The node moved to each other band, after the nodes already in its new cell. */
const bands = (diagram: Diagram, id: string): ReadonlyArray<Diagram> => {
  const node = diagram.nodes.find((each) => each.id === id)
  const ids = (diagram.bands ?? []).map((band) => band.id)
  if (node === undefined || ids.length < 2) return []
  return ids.flatMap((band): ReadonlyArray<Diagram> => {
    if (band === node.band) return []
    const moved: Node = { ...node, band }
    const base = withoutRow(diagram, id)
    return placesAmong(base.nodes, moved, sameCell(moved)).slice(-1).map((nodes) => withNodes(base, nodes))
  })
}

// ---------------------------------------------------------------------------------------------- words

const nameOf = (diagram: Diagram, id: string): string => `“${diagram.nodes.find((node) => node.id === id)?.label || id}”`

const laneName = (diagram: Diagram, id: string | undefined): string => `“${(diagram.lanes ?? []).find((lane) => lane.id === id)?.label || id || ""}”`

const bandName = (diagram: Diagram, id: string | undefined): string => `“${(diagram.bands ?? []).find((band) => band.id === id)?.label || id || ""}”`

/** Where a node stands among the nodes in its lane and band: before the next of them, or last. */
const placeOf = (diagram: Diagram, node: Node): string => {
  const mates = diagram.nodes.filter(sameCell(node))
  const next = mates[mates.findIndex((other) => other.id === node.id) + 1]
  return next === undefined ? "last" : `before ${nameOf(diagram, next.id)}`
}

/** What a node's move makes, in words: the lane or band it goes to, and where it stands among its mates or the row it takes. */
const movedTo = (was: Diagram, is: Diagram, id: string): string => {
  const before = was.nodes.find((node) => node.id === id)
  const after = is.nodes.find((node) => node.id === id)
  if (before === undefined || after === undefined) return id
  const row = columnsOf(is)?.rows?.[id]
  const where = row === undefined ? placeOf(is, after) : `in row ${row + 1}`
  if (after.lane !== before.lane) return `Into lane ${laneName(is, after.lane)}, ${where}`
  if (after.band !== before.band) return `Into band ${bandName(is, after.band)}`
  return `${where.charAt(0).toUpperCase()}${where.slice(1)}`
}

/**
 * A node's moves that keep it among its mates, each in words: into each other lane and band, and to each other
 * place in its own, or each other row where a columns layout gives it one. The flowchart's and the swimlane's own
 * moves, which a drag offers before those their Schema gives.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const moves = (diagram: Diagram, part: Of): ReadonlyArray<Type.Moved<Diagram>> => {
  const index = part[1]
  const node = part.length === 2 && part[0] === "nodes" && typeof index === "number" ? diagram.nodes[index] : undefined
  if (node === undefined) return []
  const made = (move: Type.Move, states: ReadonlyArray<Diagram>): ReadonlyArray<Type.Moved<Diagram>> =>
    states.map((state) => ({ move, label: movedTo(diagram, state, node.id), state }))
  return [...made("move", lanes(diagram, node.id)), ...made("move", bands(diagram, node.id)), ...made("reorder", orders(diagram, node.id).slice(1))]
}
