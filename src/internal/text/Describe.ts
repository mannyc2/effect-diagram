/**
 * The diagram said in words, for a reader who doesn't see the drawing: its nodes, lines and steps, each as a sentence,
 * and the whole as Markdown, the one text an agent reads and a screen reader hears.
 */
import { Option } from "effect"
import type { Diagram, Edge, Lane, Node, Step } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import * as Prose from "./Prose.ts"

export type Line = Readonly<{
  index: number
  edge: Edge
  from: Node
  to: Node
  sentence: Option.Option<string>
  source: Option.Option<string>
}>

export type StepLine = Readonly<{
  number: number
  step: Step
  nodes: ReadonlyArray<Node>
  lane: Option.Option<Lane>
  band: Option.Option<Lane>
  source: Option.Option<string>
}>

export type NodeLine = Readonly<{
  index: number
  node: Node
  lane: Option.Option<Lane>
  band: Option.Option<Lane>
  source: Option.Option<string>
}>

const nodesById = (diagram: Diagram): ReadonlyMap<string, Node> => new Map(diagram.nodes.map((node) => [node.id, node]))

/** Each node, in the order the diagram lists them, with the lane and band it sits in and its source. */
export const nodes = (diagram: Diagram): ReadonlyArray<NodeLine> =>
  diagram.nodes.map((node, index) => ({
    index,
    node,
    lane: Option.fromUndefinedOr((diagram.lanes ?? []).find((lane) => lane.id === node.lane)),
    band: Option.fromUndefinedOr((diagram.bands ?? []).find((band) => band.id === node.band)),
    source: Option.fromUndefinedOr(node.source)
  }))

export const lines = (diagram: Diagram): ReadonlyArray<Line> => {
  const byId = nodesById(diagram)
  return diagram.edges.flatMap((edge, index) => {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    return from === undefined || to === undefined ? [] : [{
      index,
      edge,
      from,
      to,
      sentence: Option.fromUndefinedOr(edge.sentence),
      source: Option.fromUndefinedOr(edge.source)
    }]
  })
}

/** The lane a step happens in: its own, or the lane of its one node. */
const laneOf = (diagram: Diagram, step: Step, nodes: ReadonlyArray<Node>): Option.Option<Lane> => {
  const id = step.lane ?? (nodes.length === 1 ? nodes[0]?.lane : undefined)
  return Option.fromUndefinedOr((diagram.lanes ?? []).find((lane) => lane.id === id))
}

/** The band a step happens in: the band of its one node. */
const bandOf = (diagram: Diagram, nodes: ReadonlyArray<Node>): Option.Option<Lane> => {
  const id = nodes.length === 1 ? nodes[0]?.band : undefined
  return Option.fromUndefinedOr((diagram.bands ?? []).find((band) => band.id === id))
}

/** Each step, numbered, with the nodes it's about and the lane and band it happens in. */
export const steps = (diagram: Diagram): ReadonlyArray<StepLine> => {
  const byId = nodesById(diagram)
  return (diagram.steps ?? []).map((step, index) => {
    const nodes = step.nodes.flatMap((id) => Option.toArray(Option.fromUndefinedOr(byId.get(id))))
    return {
      number: index + 1,
      step,
      nodes,
      lane: laneOf(diagram, step, nodes),
      band: bandOf(diagram, nodes),
      source: Option.fromUndefinedOr(step.source)
    }
  })
}

/** The text as a sentence: a full stop after it, unless it already ends in one, a question or an exclamation. */
const ended = (text: string): string => (/[.?!…][)"'’”\]]*$/.test(text.trimEnd()) ? text.trimEnd() : `${text.trimEnd()}.`)

/** A kind by its label, with its note after it. */
const named = (part: Readonly<{ label: string; note?: string | undefined }>): string => (part.note === undefined ? part.label : `${part.label} (${part.note})`)

/**
 * Each kind a node, a line or a group names, in the order `kinds` gives them, as the legend under a flowchart shows
 * it: its label and its note, and the parts it marks, which the tones show and a reader who can't see them can't tell.
 * Its nodes, its groups and its lines, each line by its ends, in the diagram's order.
 *
 * NOTE: the other way was each kind by its label and its note alone, as the legend writes them. Then a screen reader
 * would hear what each kind is and not which parts are of it, such as which of a package's records are kept only when
 * it carries a barcode. To take it, give each kind `named(kind)` alone here.
 */
const kindsOf = (diagram: Diagram): ReadonlyArray<string> => {
  const groups = diagram.groups ?? []
  const labels = new Map<string, string>([...diagram.nodes.map((node) => [node.id, node.label] as const), ...groups.map((group) => [group.id, group.label ?? group.id] as const)])
  const end = (id: string): string => labels.get(id) ?? id
  return (diagram.kinds ?? []).flatMap((kind) => {
    const parts = [
      ...diagram.nodes.filter((node) => node.kind === kind.id).map((node) => node.label),
      ...groups.filter((group) => group.kind === kind.id).map((group) => end(group.id)),
      ...diagram.edges.filter((edge) => edge.kind === kind.id).map((edge) => `${end(edge.from)} to ${end(edge.to)}`)
    ]
    return parts.length === 0 ? [] : [`${named(kind)}: ${parts.join("; ")}`]
  })
}

export const said = (line: Line): string =>
  Option.getOrElse(
    line.sentence,
    () => ended(`${line.from.label} to ${line.to.label}${line.edge.label === undefined ? "" : `: ${line.edge.label}`}`)
  )

const cited = (source: Option.Option<string>): string => Option.match(source, { onNone: () => "", onSome: (text) => ` [${text}]` })

/** A step as a line of text: on a route, the node it reaches, in its band, and its lane before the note. */
const stepSaid = (diagram: Diagram) => (line: StepLine): string => {
  if (diagram.route !== true) return `${line.number}. ${line.step.note}${cited(line.source)}`
  const band = Option.match(line.band, { onNone: () => "", onSome: (band) => `, in ${band.label ?? band.id}` })
  const where = Option.match(line.lane, { onNone: () => "", onSome: (lane) => ` (${lane.label ?? lane.id})` })
  return `${line.number}. ${line.nodes.map((node) => node.label).join(", ")}${band}${where}: ${line.step.note}${cited(line.source)}`
}

/** A node as a line of text: its label, the band and lane it sits in, and its note. */
const nodeSaid = (line: NodeLine): string => {
  const band = Option.match(line.band, { onNone: () => "", onSome: (band) => `, in ${band.label ?? band.id}` })
  const where = Option.match(line.lane, { onNone: () => "", onSome: (lane) => ` (${lane.label ?? lane.id})` })
  const note = line.node.note === undefined ? "" : `: ${line.node.note}`
  return `${line.node.label}${band}${where}${note}${cited(line.source)}`
}

/**
 * A part's name as its words say it: its label with its codes read, or its id where the label says no word, as one of
 * an icon alone or none, so no list says an empty item.
 */
const nameOf = (label: string | undefined, id: string): string => (label === undefined || Label.blank(label) ? id : Label.decode(label))

/** A lane or band under the name its words say. */
const readLane = (lane: Lane): Lane => ({ ...lane, label: nameOf(lane.label, lane.id) })

/**
 * The diagram with each text its words say read as a label is drawn, a character code as its character.
 * `markdown` says this one. `nodes`, `lines`, `steps` and `said` give each text as the diagram holds it: a page
 * that shows a drawing the build drew calls them, and loads no table of codes.
 */
const read = (diagram: Diagram): Diagram => ({
  ...diagram,
  title: Label.decode(diagram.title),
  nodes: diagram.nodes.map((node) => ({
    ...node,
    label: nameOf(node.label, node.id),
    ...(node.note === undefined ? {} : { note: Label.decode(node.note) }),
    ...(node.source === undefined ? {} : { source: Label.decode(node.source) })
  })),
  // A line's label with no words, such as one of an icon alone, is no label: the line is said by its ends.
  edges: diagram.edges.map(({ label, ...edge }) => ({
    ...edge,
    ...(label === undefined || Label.blank(label) ? {} : { label: Label.decode(label) }),
    ...(edge.sentence === undefined ? {} : { sentence: Label.decode(edge.sentence) }),
    ...(edge.source === undefined ? {} : { source: Label.decode(edge.source) })
  })),
  ...(diagram.lanes === undefined ? {} : { lanes: diagram.lanes.map(readLane) }),
  ...(diagram.bands === undefined ? {} : { bands: diagram.bands.map(readLane) }),
  ...(diagram.steps === undefined
    ? {}
    : { steps: diagram.steps.map((step) => ({ ...step, note: Label.decode(step.note), ...(step.source === undefined ? {} : { source: Label.decode(step.source) }) })) }),
  ...(diagram.groups === undefined ? {} : { groups: diagram.groups.map((group) => ({ ...group, label: nameOf(group.label, group.id) })) }),
  ...(diagram.kinds === undefined
    ? {}
    : { kinds: diagram.kinds.map((kind) => ({ ...kind, label: nameOf(kind.label, kind.id), ...(kind.note === undefined ? {} : { note: Label.decode(kind.note) }) })) })
})

/** How many nodes, lines and steps the diagram has, as a sentence: "4 nodes, 2 edges and a route of 2 steps." */
const counted = (diagram: Diagram, edges: number, walk: number): string => {
  const counts = [
    `${diagram.nodes.length} ${diagram.nodes.length === 1 ? "node" : "nodes"}`,
    ...(edges === 0 ? [] : [`${edges} ${edges === 1 ? "edge" : "edges"}`]),
    ...(walk === 0 ? [] : [`${diagram.route === true ? "a route of " : ""}${walk} ${walk === 1 ? "step" : "steps"}`])
  ]
  return `${counts.length === 1 ? counts[0] : `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}`}.`
}

/**
 * The diagram in Markdown, the one text of its words: what a flowchart's `describe` gives an agent and the command
 * line, and its picture's description, which a still board writes for a screen reader as elements of their own and
 * an SVG's `<desc>` says as plain words. Its title as a heading, as its type titles it (the diagram's own, or the type's name
 * where that says nothing), how many nodes, lines and steps it has, then each node
 * with its band, lane, note and source, each line, each step in order, numbered, and each kind its parts name, as the
 * legend under the drawing says them: each list after the paragraph that names it.
 *
 * NOTE: the other way was the nodes only where no line or step says them, as this said them before. Then a node's
 * note, which no line says, and a node no line reaches were in no words, such as which of a case's people were
 * charged. To take it, give the nodes to a diagram with no lines or steps alone.
 */
export const markdown = (given: Diagram, title: string): string => {
  const diagram = read(given)
  const edges = lines(diagram)
  const walk = steps(diagram)
  const kinds = kindsOf(diagram)
  return [
    Prose.heading(title),
    "",
    counted(diagram, edges.length, walk.length),
    ...(diagram.nodes.length === 0 ? [] : ["", "Nodes:", ...nodes(diagram).map((line) => `- ${nodeSaid(line)}`)]),
    ...(edges.length === 0 ? [] : ["", "Edges:", ...edges.map((line) => `- ${said(line)}${cited(line.source)}`)]),
    ...(walk.length === 0 ? [] : ["", diagram.route === true ? "Route:" : "Steps:", ...walk.map(stepSaid(diagram))]),
    // Its kinds last, as its legend is drawn under it.
    ...(kinds.length === 0 ? [] : ["", "Kinds:", ...kinds.map((kind) => `- ${kind}`)])
  ].join("\n")
}
