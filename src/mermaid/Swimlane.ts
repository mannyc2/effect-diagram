/**
 * Mermaid's `swimlane-beta` text as a diagram with lanes, and back. A swimlane diagram is a flowchart whose
 * top-level subgraphs are lanes: the syntax is the flowchart's, and the lanes run the way the diagram reads,
 * `swimlane-beta LR` as bands across and `swimlane-beta TB` as columns. Each top-level subgraph is a lane with
 * its title; a subgraph inside one stays a group inside its lane; a node outside every subgraph sits in one
 * lane with no title, after the others. A `direction` inside a subgraph has no effect, as in Mermaid. A line
 * that names a lane is drawn to the first node in it.
 *
 * Reading is the flowchart reader's, so it reads exactly the texts Pele reads and refuses the ones Pele
 * refuses, at the line and column; the header is the only line it changes, and keeps its length.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/swimlane/index.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Result } from "effect"
import { type Diagram, type Edge, type Group, holders, type Lane, type Node } from "../model/Diagram.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Flowchart from "./Flowchart.ts"
import * as Source from "./Source.ts"
import { type as swimlane } from "../types/Swimlane.ts"
import * as Grammar from "./Grammar.ts"

/** The lane Mermaid gives the nodes that sit outside every subgraph. */
export const LOOSE = "__swimlane_default__"

const HEADER = /^(\s*)swimlane-beta\b/m

/** The text's header as a flowchart's, the same length, so every line and column stays where it was. */
const asFlowchart = (text: string): string => text.replace(HEADER, (_, lead: string) => `${lead}flowchart    `)

/** The flowchart's diagram with its top-level subgraphs as lanes. */
export const lanesOf = (diagram: Diagram): Diagram => {
  const groups = diagram.groups ?? []
  const parent = new Map(groups.map((group) => [group.id, group.group] as const))
  const top = (id: string): string => {
    let at = id
    for (let up = parent.get(at); up !== undefined && parent.has(up); up = parent.get(at)) at = up
    return at
  }
  const isLane = (id: string): boolean => parent.has(id) && parent.get(id) === undefined
  const laneOf = (group: string | undefined): string => (group === undefined ? LOOSE : top(group))
  const nodes = diagram.nodes.map((node): Node => {
    const { group, ...rest } = node
    return { ...rest, lane: laneOf(group), ...(group === undefined || isLane(group) ? {} : { group }) }
  })
  const lanes: Array<Lane> = groups.filter((group) => group.group === undefined).map((group) => ({ id: group.id, ...(group.label === undefined ? {} : { label: group.label }) }))
  if (nodes.some((node) => node.lane === LOOSE)) lanes.push({ id: LOOSE })
  // A group with nothing in it sits in the lane it's written in, as Pele places it there; any other sits in the
  // lanes of what it holds.
  const holding = holders(diagram)
  const inner = groups.filter((group) => group.group !== undefined).map((group): Group => {
    const { direction: _direction, collapsed: _collapsed, group: parentGroup, ...rest } = group
    return {
      ...rest,
      ...(parentGroup === undefined || isLane(parentGroup) ? {} : { group: parentGroup }),
      ...(holding.has(group.id) ? {} : { lane: top(group.id) })
    }
  })
  const first = new Map<string, string>()
  for (const node of nodes) if (node.lane !== undefined && !first.has(node.lane)) first.set(node.lane, node.id)
  const end = (id: string): string => (isLane(id) ? first.get(id) ?? id : id)
  const edges = diagram.edges.map((edge): Edge => ({ ...edge, from: end(edge.from), to: end(edge.to) }))
  const { groups: _groups, ...rest } = diagram
  return { ...rest, nodes, edges, lanes, ...(inner.length === 0 ? {} : { groups: inner }) }
}

/**
 * The diagram as a flowchart's: each lane a subgraph, a group inside a lane inside it, and the loose lane no
 * subgraph. A group is written in the lane of the first node it holds, at any depth, or of the first group with
 * nothing in it that it holds, or where it holds nothing, in its own.
 */
export const flowchartOf = (diagram: Diagram): Diagram => {
  const lanes = (diagram.lanes ?? []).filter((lane) => lane.id !== LOOSE)
  const parentOf = new Map((diagram.groups ?? []).map((group) => [group.id, group.group] as const))
  const laneOf = new Map<string, string>()
  const lay = (group: string | undefined, lane: string | undefined): void => {
    const seen = new Set<string>()
    for (let at = group; at !== undefined && lane !== undefined && !seen.has(at); at = parentOf.get(at)) {
      seen.add(at)
      if (!laneOf.has(at)) laneOf.set(at, lane)
    }
  }
  for (const node of diagram.nodes) lay(node.group, node.lane)
  for (const group of diagram.groups ?? []) lay(group.id, group.lane)
  const groups: Array<Group> = [
    ...lanes.map((lane): Group => ({ id: lane.id, ...(lane.label === undefined ? {} : { label: lane.label }) })),
    ...(diagram.groups ?? []).map((group): Group => {
      const held = group.group ?? laneOf.get(group.id)
      return { ...group, ...(held === undefined || held === LOOSE ? {} : { group: held }) }
    })
  ]
  const nodes = diagram.nodes.map((node): Node => {
    const { lane, through: _through, ...rest } = node
    const group = node.group ?? (lane === undefined || lane === LOOSE ? undefined : lane)
    return { ...rest, ...(group === undefined ? {} : { group }) }
  })
  const { lanes: _lanes, bands: _bands, ...rest } = diagram
  return { ...rest, nodes, ...(groups.length === 0 ? {} : { groups }) }
}

export const decode = (text: string, options?: Reader.DecodeOptions): Result.Result<Diagram, Problem.InvalidDiagram> => {
  if (!Option.exists(Source.detect(text), (found) => found.type === "swimlane")) {
    const source = Source.read(text)
    return Reader.fail(Problem.make({
      code: "not-swimlane",
      what: "The text doesn't start with swimlane-beta",
      why: Reader.UNREAD,
      fix: "Start the first line with swimlane-beta, then write the lanes as subgraphs under it",
      at: Source.at(source, source.firstLine)
    }))
  }
  return Result.map(Flowchart.read(asFlowchart(text), options), ({ model }) => lanesOf(model))
}

export const encode = (diagram: Diagram): Result.Result<string, Problem.InvalidDiagram> => {
  const lanes = (diagram.lanes ?? []).filter((lane) => lane.id !== LOOSE)
  // The flowchart's first groups are the lanes, so a path to one of them is a path to its lane here.
  const pathOf = (path: string): string =>
    path.replace(/^groups\[(\d+)\]/, (_, index: string) => {
      const at = Number(index)
      return at < lanes.length ? `lanes[${(diagram.lanes ?? []).findIndex((lane) => lane === lanes[at])}]` : `groups[${at - lanes.length}]`
    })
  return Result.match(Flowchart.encode(flowchartOf(diagram)), {
    onFailure: (error) => Result.fail(Problem.InvalidDiagram.make({ problems: error.problems.map((problem) => ({ ...problem, path: pathOf(problem.path) })) })),
    onSuccess: (written) => Result.succeed(written.replace(/^(\s*)(?:flowchart|graph)\b/m, "$1swimlane-beta"))
  })
}

/**
 * Mermaid's `swimlane-beta`, read as a flowchart into the swimlane diagram's model and written back where its text
 * can say the model, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Diagram> = Grammar.make({ type: swimlane, keywords: [["swimlane", /^\s*swimlane-beta\b/]], decode, encode })

