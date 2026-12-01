/**
 * The flowchart: the library's graph, `Diagram`, as a type. Its check is the model's checks and the drawing's,
 * its draw the layout the diagram names, and its words `Describe.markdown`. State, class, er and the rest of the
 * graph family draw through it.
 *
 * Drawn here, with no page to measure its cards, each node is sized by its own words, as Mermaid sizes them:
 * a node whose layout gives it no size takes the room its label and note need, up to a wrapping width, and
 * its shape grows that room. A layout's `node` or `sizes` still sets a node's room.
 *
 * As Mermaid draws them, a collapsed group is one box with its label, its nodes left out and their lines
 * ending at it; a group with nothing in it is a box; and a line to a group runs to the first node inside it,
 * as the layout places it, and stops at the group's frame. A line between a group and a part inside it is
 * drawn in a flow as a composite state's is: from under the group's title to the part, or from the part to
 * the far side of the group's frame. Off a flow it still runs to the group's first node.
 *
 * @since 0.1.0
 */
import { Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Algorithm from "../draw/Algorithm.ts"
import * as Arrange from "../internal/draw/Arrange.ts"
import * as Data from "../internal/draw/graph/Data.ts"
import * as Foresighted from "../internal/draw/graph/Foresighted.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Check from "../internal/check/Check.ts"
import * as ModelCheck from "../internal/check/ModelCheck.ts"
import { type Diagram, type Edge, type Flow, type Group, holders, type Kind, type Layout as LayoutSpec, type Node, type Size } from "../model/Diagram.ts"
import * as DiagramSchema from "../internal/model/DiagramSchema.ts"
import * as Ends from "../internal/picture/Ends.ts"
import * as Paint from "../picture/Paint.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import type { Box, Curve } from "../internal/model/Geometry.ts"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Loops from "../internal/scene/Loops.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Layout from "../internal/layout/Layout.ts"
import * as Mark from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as Picture from "../picture/Picture.ts"
import * as Rows from "../internal/layout/Rows.ts"
import * as RailMarks from "../internal/scene/RailMarks.ts"
import * as Rails from "../internal/layout/Rail.ts"
import * as Problem from "../model/Problem.ts"
import * as Scene from "../internal/scene/Scene.ts"
import * as Describe from "../internal/text/Describe.ts"
import * as Type from "../draw/Type.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = DiagramSchema.Diagram
export type Model = Diagram

export { make } from "../model/Diagram.ts"

export type {
  Align,
  Along,
  Arrow,
  ClassName,
  Columns,
  Direction,
  Edge,
  End,
  Flow,
  Group,
  Kind,
  Lane,
  Layout as Placing,
  Line,
  Lines,
  Made,
  Node,
  NodeRow,
  Pin,
  Pinned,
  Size,
  Sources,
  Spec,
  Step,
  Style,
  Track
} from "../model/Diagram.ts"

export { moves } from "../internal/types/FlowchartMoves.ts"

/**
 * The flowchart laid out, as `drawing` gives it: the diagram as placed, and the scene of its boxes, its lines'
 * curves and arrowheads and its words, which a page that draws its own figure reads, before `type.draw` makes it
 * the marks of a picture.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Drawing = Scene.Drawing

/**
 * A picture drawn before, as a flowchart's layout reads it for the diagram drawn near it: what `near` makes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Near = Arrange.Near

/**
 * A picture drawn before, read for a drawing near it, which `Type.At`'s `near` takes. Of the orders of its
 * flow with the fewest crossings, a flowchart drawn near the picture keeps the one nearest it, so an edit moves
 * what it must and a diagram written in another order draws as it stood. The same picture gives the same `Near`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const near = (picture: Mark.Picture): Near => Arrange.near(picture)

/**
 * The flowchart's rail as data, which its `rail` form draws and a page that draws its own rail reads: the stops
 * before its first fork, in order, each node a stop drawn once. A fork is a stop with a way on to each of its ends,
 * which a reader takes one at a time; a stop the flow ends at, or a line to a stop drawn somewhere else, sits beside
 * the stop it leaves, and where the ways meet again the rail carries on from the stop they share.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Rail = Rails.Rail

/**
 * A stop on the rail: its node, the lines into it, whether the ways before it meet there, what sits beside it, and the ways on.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type RailStep = Rails.Step

/**
 * A way on from a fork: the stop it runs to, its lines, its stops, and the lines from its last stop to where the ways meet.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type RailWay = Rails.Way

/**
 * The flowchart read down one rail. A line that closes a loop, in the order the diagram lists its lines, leads back.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const rail = (diagram: Diagram): Rail => Rails.of(diagram)

/**
 * Whether the rail names a stop it draws somewhere else, which a drawing joins to it with a line: a line to a stop
 * further on or back, or a stop beside the rail whose way on meets the others past the next stop. A page draws
 * such a flowchart narrow as a flow rather than as a rail.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const leaps = (rail: Rail): boolean => Rails.leaps(rail)

/**
 * Each line between two of the flowchart's nodes as a sentence, in the diagram's order: its own `sentence` where it
 * has one, or where it runs and its words, as `describe` lists its lines. A page that draws its own figure says its
 * lines by these to a reader who can't see them. A line to a node the diagram lacks says nothing.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const sentences = (diagram: Diagram): ReadonlyArray<string> => Describe.lines(diagram).map(Describe.said)

/**
 * How a node is sized by its words: the widest a line runs before it wraps, the room around the words, and the least a box takes.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const WORDS = { wrap: Layout.TEXT.wrap, padX: 18, padY: 12, least: { width: 48, height: 40 } } as const

/**
 * The room a node's label and note take, set as the drawing sets them.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const wordsSize = (node: Node, measure?: Measure.Measure, wrap: number = WORDS.wrap, resolve: Label.Resolve = {}): Size => {
  const label = Label.layout(node.label, { size: GraphMarks.TEXT.label, maxWidth: wrap, measure, ...resolve, weight: 600 })
  const note = node.note === undefined ? undefined : Label.layout(node.note, { size: GraphMarks.TEXT.note, maxWidth: wrap, measure, ...resolve })
  // A picture goes over the words, as wide as its square at least; a label left empty under it takes no line.
  const pictured = GraphMarks.imageOf(node) !== undefined
  const said = !pictured || node.label.trim() !== ""
  const picture = GraphMarks.imageBoxOf(node)
  const above = !pictured ? 0 : picture.height + (said ? GraphMarks.IMAGE.gap : 0)
  const width = Math.max(label.width, note?.width ?? 0, pictured ? picture.width : 0)
  const height = (said ? label.height : 0) + (note?.height ?? 0) + above
  const words = {
    width: Math.max(WORDS.least.width, Math.ceil(width + WORDS.padX * 2)),
    height: Math.max(WORDS.least.height, Math.ceil(height + WORDS.padY * 2))
  }
  // Layout grows a node for its rows as plain text; rows with a page's icons and formulas are sized here with them.
  if (node.rows === undefined || node.rows.length === 0 || (resolve.icons === undefined && resolve.math === undefined)) return words
  const rows = Rows.size(node.rows, node.label, { measure, size: GraphMarks.TEXT.label, ...resolve })
  return { width: Math.max(words.width, rows.width), height: Math.max(words.height, rows.height) }
}

const sizesOf = (layout: LayoutSpec): Readonly<Record<string, Size>> | undefined => layout.sizes

/**
 * The diagram with each node its layout gives no size sized by its words, and in every layout, each line's label
 * whose words aren't its text alone given the room its marks draw it in. A columns layout keeps its own rows, and
 * a layout that sizes every node keeps that size.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const sized = (diagram: Diagram, measure?: Measure.Measure, resolve: Label.Resolve = {}): Diagram => {
  const labelled = GraphMarks.labelled(diagram, measure, resolve)
  const layout = labelled.layout ?? Layout.DEFAULT
  if (layout.type === "columns" || ("node" in layout && layout.node !== undefined)) return labelled
  const own = sizesOf(layout) ?? {}
  const sizes: Record<string, Size> = { ...own }
  diagram.nodes.forEach((node) => {
    if (own[node.id] === undefined) sizes[node.id] = wordsSize(node, measure, layout.type === "flow" ? layout.words : undefined, resolve)
  })
  const next: LayoutSpec =
    layout.type === "pinned"
      ? { ...layout, sizes }
      : layout.type === "flow"
      ? { ...layout, sizes }
      : { ...layout, sizes }
  return { ...labelled, layout: next }
}

/**
 * Where a line meets a group rather than a node: the group at its start, its end, or both.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Framed = Readonly<{ from?: string | undefined; to?: string | undefined }>

/**
 * The diagram as the layout places it. `framed` says, line by line, which ends are groups, and `of` which line
 * of the diagram given each one is, where a collapsed group left some out; with none left out, it's left out.
 * `into` says, by id, the outermost collapsed group around each node and group one holds, whose box is drawn in
 * their place; where no group is collapsed, it's left out.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Placed = Readonly<{
  diagram: Diagram
  framed: ReadonlyArray<Framed | undefined>
  of?: ReadonlyArray<number> | undefined
  into?: ReadonlyMap<string, string> | undefined
}>

/**
 * The diagram as the layout places it: each collapsed group a box in its place, with what was inside it left
 * out and their lines ending at it (a line that then joins the box to itself left out too); each group with
 * nothing in it a box; and each line to a group drawn to the first node inside it. `framed` says, line by line
 * of the diagram placed, which ends are groups. In a flow, a line between a group and a part inside it keeps
 * the group as its end, for `grounded`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const placed = (diagram: Diagram): Placed => {
  const groups = diagram.groups ?? []
  if (groups.length === 0) return { diagram, framed: [] }
  const byId = new Map(groups.map((group) => [group.id, group]))
  const chainOf = (id: string | undefined): ReadonlyArray<string> => {
    const chain: Array<string> = []
    for (let at = id; at !== undefined && byId.has(at) && !chain.includes(at); at = byId.get(at)?.group) chain.push(at)
    return chain
  }
  // The outermost collapsed group around each thing, if any.
  const collapsedAround = (chain: ReadonlyArray<string>): string | undefined => chain.filter((id) => byId.get(id)?.collapsed === true).at(-1)
  const into = new Map<string, string>()
  diagram.nodes.forEach((node) => {
    const around = collapsedAround(chainOf(node.group))
    if (around !== undefined) into.set(node.id, around)
  })
  groups.forEach((group) => {
    const around = collapsedAround(chainOf(group.group))
    if (around !== undefined) into.set(group.id, around)
  })
  const boxed = (group: Group, shape: string | undefined): Node => ({
    id: group.id,
    label: group.label ?? "",
    ...(shape === undefined ? {} : { shape }),
    ...(group.kind === undefined ? {} : { kind: group.kind }),
    ...(group.group === undefined ? {} : { group: group.group }),
    ...(group.style === undefined ? {} : { style: group.style })
  })
  // A collapsed group's box sits in the lanes of what it holds, from the first to the last, as the group does open:
  // its nodes' lanes, and the lane of each group with nothing in it that it holds, or that it is, where one names a
  // lane. A group that holds something sits in the lanes of what it holds, and its own isn't read.
  const laneAt = new Map((diagram.lanes ?? []).map((lane, at) => [lane.id, at]))
  const holding = holders(diagram)
  const lanesOf = (group: string): Pick<Node, "lane" | "through"> => {
    const held = [
      ...diagram.nodes.flatMap((node) => (into.get(node.id) === group ? [node.lane, node.through] : [])),
      ...groups.flatMap((each) => ((each.id === group || into.get(each.id) === group) && !holding.has(each.id) ? [each.lane] : []))
    ]
      .flatMap((lane) => (lane === undefined || !laneAt.has(lane) ? [] : [lane]))
      .sort((a, b) => (laneAt.get(a) ?? 0) - (laneAt.get(b) ?? 0))
    const [first, last] = [held[0], held.at(-1)]
    return first === undefined || last === undefined ? {} : first === last ? { lane: first } : { lane: first, through: last }
  }
  const nodes: Array<Node> = [
    ...diagram.nodes.filter((node) => !into.has(node.id)),
    ...groups.filter((group) => group.collapsed === true && !into.has(group.id)).map((group) => ({ ...boxed(group, "collapsedGroup"), ...lanesOf(group.id) }))
  ]
  let kept: Array<Group> = groups.filter((group) => group.collapsed !== true && !into.has(group.id))
  // A group with no node and no group inside it is a box, from the innermost out, in its own lane where it names one.
  for (let changed = true; changed; ) {
    changed = false
    const held = new Set(nodes.flatMap((node) => chainOf(node.group)))
    const parents = new Set(kept.flatMap((group) => (group.group === undefined ? [] : [group.group])))
    const empty = kept.filter((group) => !held.has(group.id) && !parents.has(group.id))
    if (empty.length > 0) {
      changed = true
      nodes.push(...empty.map((group) => ({ ...boxed(group, undefined), ...(group.lane === undefined ? {} : { lane: group.lane }) })))
      kept = kept.filter((group) => !empty.includes(group))
    }
  }
  const groupOf = new Map(nodes.map((node) => [node.id, node.group]))
  const keptIds = new Set(kept.map((group) => group.id))
  const firstIn = (group: string): string | undefined => nodes.find((node) => chainOf(node.group).includes(group))?.id
  const isFlow = (diagram.layout ?? Layout.DEFAULT).type === "flow"
  /** Whether the group holds the node or the group with the id. */
  const holds = (group: string, id: string): boolean => chainOf(groupOf.has(id) ? groupOf.get(id) : byId.get(id)?.group).includes(group)
  /**
   * The group a line's end names, where its first node stands in for it. In a flow a line between a group and
   * a part inside it keeps the group as its end, and `grounded` gives it a point in the group.
   */
  const groupAt = (end: string, other: string): string | undefined => (!groupOf.has(end) && keptIds.has(end) && !(isFlow && holds(end, other)) ? end : undefined)
  const edges: Array<Edge> = []
  const framed: Array<Framed | undefined> = []
  const of: Array<number> = []
  diagram.edges.forEach((edge, index) => {
    const from = into.get(edge.from) ?? edge.from
    const to = into.get(edge.to) ?? edge.to
    if (from === to && (into.has(edge.from) || into.has(edge.to))) return
    const fromGroup = groupAt(from, to)
    const toGroup = groupAt(to, from)
    edges.push({ ...edge, from: fromGroup === undefined ? from : (firstIn(fromGroup) ?? from), to: toGroup === undefined ? to : (firstIn(toGroup) ?? to) })
    framed.push(fromGroup === undefined && toGroup === undefined ? undefined : { from: fromGroup, to: toGroup })
    of.push(index)
  })
  const { groups: _, ...rest } = diagram
  return {
    diagram: { ...rest, nodes, edges: GraphMarks.namedAsWritten(edges, (at) => framed[at]), ...(kept.length === 0 ? {} : { groups: kept }) },
    framed,
    ...(of.length === diagram.edges.length ? {} : { of }),
    ...(into.size === 0 ? {} : { into })
  }
}

// ---------------------------------------------------------------------------------------------- loops

/**
 * The places, among the lines placed, of each line from a node or a group of the diagram back to itself, where
 * the node or the group is in no group and the diagram has no lanes or bands. A loop is drawn beside its part,
 * and a frame, a lane or a band leaves no room for it there, so one inside any of them is refused as it was. A
 * line from a group to the first node inside it runs from that node to itself once placed, and isn't one: the
 * layout refuses it as it did.
 */
const loopsAt = (diagram: Diagram, laid: Placed): ReadonlyArray<number> => {
  if (!diagram.edges.some((edge) => edge.from === edge.to) || (diagram.lanes ?? []).length > 0 || (diagram.bands ?? []).length > 0) return []
  const parts = new Set([...diagram.nodes, ...(diagram.groups ?? [])].flatMap((part) => (part.group === undefined ? [part.id] : [])))
  return laid.diagram.edges.flatMap((_, at) => {
    const edge = diagram.edges[laid.of?.[at] ?? at]
    return edge !== undefined && edge.from === edge.to && parts.has(edge.from) ? [at] : []
  })
}

/** A layout's label rooms, each by its line's place once the loops are out. A loop's own is left out. */
const labelsWithout = (layout: LayoutSpec | undefined, looping: ReadonlySet<number>): LayoutSpec | undefined => {
  if (layout?.labels === undefined) return layout
  const before = (index: number): number => [...looping].filter((at) => at < index).length
  const labels = Object.entries(layout.labels).flatMap(([key, size]) => {
    const index = Number(key)
    if (!Number.isInteger(index)) return [[key, size] as const]
    return looping.has(index) ? [] : [[String(index - before(index)), size] as const]
  })
  return { ...layout, labels: Object.fromEntries(labels) }
}

/** The side a flowchart's loop goes on: the one no line of its flow runs to, the right where it reads down or up, and else the bottom. */
const loopSide = (layout: LayoutSpec | undefined): Loops.Side =>
  layout?.type === "flow" && (layout.direction === "down" || layout.direction === "up") ? "right" : "bottom"

/**
 * A flow with room between two parts side by side for the loop that needs the most beside its part, and, where
 * the loops are under their parts, room between one step and the next for their words, which grow right.
 */
const roomFor = (layout: LayoutSpec | undefined, loops: ReadonlyArray<Edge>, measure: Measure.Measure | undefined, resolve: Label.Resolve): LayoutSpec | undefined => {
  if (layout !== undefined && layout.type !== "flow") return layout
  const side = loopSide(layout)
  const wrap = layout?.words ?? Layout.TEXT.wrap
  const gap = Math.max(layout?.gap ?? Layout.FLOW.gap, ...loops.map((edge) => Loops.room(edge, side, wrap, measure, resolve)))
  const rankGap = Math.max(layout?.rankGap ?? Layout.FLOW.rankGap, ...loops.map((edge) => Loops.past(edge, side, wrap, measure, resolve)))
  return { ...(layout ?? { type: "flow" as const }), gap, rankGap }
}

/**
 * The diagram placed without its loops, for the layout, which runs a line between two parts, and each loop to
 * put back at its place after, on its side. A loop on a group is drawn on the group's frame, so it keeps the
 * group's id. The flow leaves room beside each part for a loop.
 */
const unlooped = (given: Diagram, laid: Placed, measure: Measure.Measure | undefined, resolve: Label.Resolve): Readonly<{ laid: Placed; loops: ReadonlyArray<Loops.Loop> }> => {
  const at = loopsAt(given, laid)
  if (at.length === 0) return { laid, loops: [] }
  const looping = new Set(at)
  const kept = <Item>(list: ReadonlyArray<Item>): ReadonlyArray<Item> => list.filter((_, index) => !looping.has(index))
  const side = loopSide(laid.diagram.layout)
  const layout = roomFor(labelsWithout(laid.diagram.layout, looping), at.flatMap((index) => laid.diagram.edges[index] ?? []), measure, resolve)
  return {
    laid: {
      diagram: { ...laid.diagram, edges: kept(laid.diagram.edges), ...(layout === undefined ? {} : { layout }) },
      framed: kept(laid.framed),
      ...(laid.of === undefined ? {} : { of: kept(laid.of) })
    },
    loops: at.flatMap((index) => {
      const edge = laid.diagram.edges[index]
      const own = given.edges[laid.of?.[index] ?? index]
      return edge === undefined || own === undefined ? [] : [{ at: index, edge: Ends.arrowed({ ...edge, from: own.from, to: own.to }), side }]
    })
  }
}

/** The curve from its start to t of the way along it. */
const until = (curve: Curve, t: number): Curve => {
  const lerp = (a: Geometry.Point, b: Geometry.Point): Geometry.Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const c1 = lerp(curve.start, curve.c1)
  const middle = lerp(curve.c1, curve.c2)
  const c2 = lerp(c1, middle)
  const end = lerp(c2, lerp(middle, lerp(curve.c2, curve.end)))
  return { start: curve.start, c1, c2, end }
}

/** The route as far as it first enters the box: as it is when it starts inside the box or never enters it. */
const toEntry = (route: ReadonlyArray<Curve>, box: Box): ReadonlyArray<Curve> => {
  const first = route[0]
  if (first === undefined || Geometry.inside(box, first.start)) return route
  for (let index = 0; index < route.length; index++) {
    const curve = route[index]
    if (curve === undefined) continue
    for (let step = 1, before = 0; step <= 32; before = step / 32, step++) {
      if (!Geometry.inside(box, Geometry.pointAt(curve, step / 32))) continue
      let low = before
      let high = step / 32
      for (let round = 0; round < 24; round++) {
        const middle = (low + high) / 2
        if (Geometry.inside(box, Geometry.pointAt(curve, middle))) high = middle
        else low = middle
      }
      return [...route.slice(0, index), until(curve, low)]
    }
  }
  return route
}

const backwards = (route: ReadonlyArray<Curve>): ReadonlyArray<Curve> => [...route].reverse().map(Geometry.reverse)

/**
 * Each line to a group stopped at the group's frame, its head set again at each end it now stops at, for a
 * layout that ran the line to the first node inside. A flow ends such a line at the frame itself.
 */
const framedLines = (drawing: Scene.Drawing, framed: ReadonlyArray<Framed | undefined>, measure?: Measure.Measure, resolve: Label.Resolve = {}): Scene.Drawing => {
  if (framed.every((ends) => ends === undefined)) return drawing
  const frameOf = (id: string | undefined): Box | undefined => (id === undefined ? undefined : drawing.scene.frames.find((frame) => frame.id === id)?.box)
  const edges = drawing.scene.edges.map((drawn, index) => {
    const ends = framed[index]
    const edge = drawing.diagram.edges[index]
    if (ends === undefined || edge === undefined) return drawn
    const start = frameOf(ends.from)
    const end = frameOf(ends.to)
    const reaching = end === undefined ? drawn.curves : toEntry(drawn.curves, end)
    const route = start === undefined ? reaching : backwards(toEntry(backwards(reaching), start))
    const isEndCut = reaching !== drawn.curves
    const isStartCut = route !== reaching
    if (!isEndCut && !isStartCut) return drawn
    // Only an end the frame cut loses a head's length again; the other end was trimmed when the line was run.
    const arrow = edge.arrow ?? "end"
    const hasEnd = arrow === "end" || arrow === "both"
    const hasStart = arrow === "both"
    const atEnd = isEndCut && hasEnd
    const atStart = isStartCut && hasStart
    // Cut as Layout.withArrows cuts a line, so a short last piece stops at the head's base rather than running back under it.
    const ended = atEnd ? Geometry.cutEnd(route, Geometry.ARROW.length) : route
    const curves = atStart ? Geometry.cutStart(ended, Geometry.ARROW.length) : ended
    const last = route[route.length - 1]
    const first = route[0]
    const endArrow = !hasEnd ? [] : atEnd ? (last === undefined ? [] : [Geometry.arrowAt(last)]) : drawn.arrows.slice(0, 1)
    const startArrow = !hasStart ? [] : atStart ? (first === undefined ? [] : [Geometry.arrowAt(Geometry.reverse(first))]) : drawn.arrows.slice(hasEnd ? 1 : 0, hasEnd ? 2 : 1)
    return { ...drawn, curves, arrows: [...endArrow, ...startArrow] }
  })
  const scene = { ...drawing.scene, edges }
  return { ...drawing, scene: { ...scene, marks: GraphMarks.marksOf(drawing.diagram, scene, measure, resolve) } }
}

/**
 * Each line to or from a group called for the group, "from Order to Packing", where the layout ran it to the
 * first node inside, whose words GraphMarks calls a line by. `all`, the diagram placed, says which groups a
 * line's ends stand for.
 */
const framedNames = (drawing: Scene.Drawing, all: Placed): Scene.Drawing => {
  if (all.framed.every((ends) => ends === undefined)) return drawing
  const marks = drawing.scene.marks.map((mark) => {
    const at = mark.role === "line" && mark.of[0] === "edges" && typeof mark.of[1] === "number" ? mark.of[1] : undefined
    const ends = at === undefined ? undefined : all.framed[at]
    const edge = at === undefined ? undefined : all.diagram.edges[at]
    return ends === undefined || edge === undefined ? mark : { ...mark, name: GraphMarks.lineName(all.diagram, edge, { from: ends.from ?? edge.from, to: ends.to ?? edge.to }) }
  })
  return { ...drawing, scene: { ...drawing.scene, marks } }
}

/** What a group's id gets where a line leaves the group: the point at the bottom of its frame the line starts from. */
const OUT = "::out"

/**
 * What `grounded` gives: the diagram as one `Diagram` can place, the points lines run to in groups, the lines cut at
 * a frame's border, the ends that meet a frame from outside, and the points' sizes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Grounded = Readonly<{
  diagram: Diagram
  /** Each point lines run to in a group, by the group it is in. `shown` takes the points out of the drawing. */
  stops: ReadonlyMap<string, string>
  /** Lines that run to a node inside a frame and are cut at the frame's border, by the index of the edge. */
  cuts: ReadonlyMap<number, Readonly<{ from?: string; to?: string }>>
  /**
   * Each line's ends that meet a frame from outside it, by the index of the edge, for a flow to end there
   * itself. An end at a point of a group that holds the line's other end isn't one: `onward` draws it.
   */
  meets: ReadonlyArray<Framed | undefined>
  sizes: Readonly<Record<string, Readonly<{ width: number; height: number }>>>
}>

/**
 * A diagram whose lines name groups as ends, made one `Diagram` can place. A line from outside a group runs to
 * the first node of what the group holds, or from the last, and stops at the frame's border. A group in which
 * nothing comes first or last gets a point in its place, drawn as nothing. So does a group with a line to or
 * from a part inside it, as Pele draws one: the line from the group starts at a point before all the group
 * holds, and the line to the group ends at a point after it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const grounded = (diagram: Diagram): Grounded => {
  const groups = diagram.groups
  const plain = (): Grounded => ({ diagram, stops: new Map(), cuts: new Map(), meets: [], sizes: {} })
  if (groups === undefined || groups.length === 0) return plain()
  const groupOf = new Map(diagram.nodes.map((node) => [node.id, node.group]))
  const groupIds = new Set(groups.filter((group) => !groupOf.has(group.id)).map((group) => group.id))
  if (!diagram.edges.some((edge) => groupIds.has(edge.from) || groupIds.has(edge.to))) return plain()
  const parent = new Map(groups.map((group) => [group.id, group.group]))
  /** Whether the node or the group with the id is inside the group. */
  const holds = (group: string, id: string): boolean => {
    const seen = new Set<string>()
    let at = groupOf.has(id) ? groupOf.get(id) : parent.get(id)
    while (at !== undefined && !seen.has(at)) {
      if (at === group) return true
      seen.add(at)
      at = parent.get(at)
    }
    return false
  }
  /** What a group holds, and the lines that stay inside it. */
  const heldBy = (id: string) => {
    const held = diagram.nodes.filter((node) => holds(id, node.id))
    const ids = new Set(held.map((node) => node.id))
    const real = diagram.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to))
    return {
      /** The nodes nothing inside the group leads to, and those that lead to nothing inside it. */
      first: held.filter((node) => !real.some((edge) => edge.to === node.id)),
      last: held.filter((node) => !real.some((edge) => edge.from === node.id))
    }
  }
  const cuts = new Map<number, { from?: string; to?: string }>()
  const cut = diagram.edges.map((edge, index) => {
    let out = edge
    if (groupIds.has(edge.to)) {
      const first = heldBy(edge.to).first[0]?.id
      if (holds(edge.to, edge.from)) out = { ...out, to: `${edge.to}${OUT}` }
      else if (first !== undefined) {
        cuts.set(index, { ...cuts.get(index), to: edge.to })
        out = { ...out, to: first }
      }
    }
    // A line from a group to a part inside it keeps the group's id, which names the point before all it holds.
    if (groupIds.has(edge.from) && !holds(edge.from, edge.to)) {
      const last = heldBy(edge.from).last.at(-1)?.id
      if (last !== undefined) {
        cuts.set(index, { ...cuts.get(index), from: edge.from })
        out = { ...out, from: last }
      } else out = { ...out, from: `${edge.from}${OUT}` }
    }
    return out
  })
  // A line cut at a frame is named for its group, as `placed` names a line it runs to a group's first node.
  const edges = GraphMarks.namedAsWritten(cut, (at) => cuts.get(at))
  const nodes: Array<Node> = [...diagram.nodes]
  const stops = new Map<string, string>()
  const sizes: Record<string, Readonly<{ width: number; height: number }>> = {}
  groups.forEach((group) => {
    if (!groupIds.has(group.id)) return
    const held = heldBy(group.id)
    const isEnd = (id: string): boolean => edges.some((edge) => edge.from === id || edge.to === id)
    const add = (id: string): void => {
      nodes.push({ id, label: "", group: group.id })
      groupOf.set(id, group.id)
      stops.set(id, group.id)
      sizes[id] = { width: 8, height: 8 }
    }
    const before = group.id
    const after = `${group.id}${OUT}`
    if (isEnd(before)) {
      add(before)
      held.first.forEach((node) => edges.push({ from: before, to: node.id, line: "invisible", arrow: "none" }))
    }
    if (isEnd(after)) {
      add(after)
      held.last.forEach((node) => edges.push({ from: node.id, to: after, line: "invisible", arrow: "none" }))
    }
  })
  const meets = edges.map((edge, index): Framed | undefined => {
    if (edge.line === "invisible") return undefined
    const to = stops.get(edge.to) ?? cuts.get(index)?.to
    const from = stops.get(edge.from) ?? cuts.get(index)?.from
    const met = { ...(to === undefined || holds(to, edge.from) ? {} : { to }), ...(from === undefined || holds(from, edge.to) ? {} : { from }) }
    return met.to === undefined && met.from === undefined ? undefined : met
  })
  return { diagram: { ...diagram, nodes, edges }, stops, cuts, meets, sizes }
}

/** Where a line from a point in the box, going the way given, leaves the box. */
const leave = (box: Box, from: Geometry.Point, way: Geometry.Point): Geometry.Point => {
  const reach = (at: number, low: number, high: number, by: number): number => (by > 0 ? (high - at) / by : by < 0 ? (low - at) / by : Infinity)
  const far = Math.min(reach(from.x, box.x, box.x + box.width, way.x), reach(from.y, box.y, box.y + box.height, way.y))
  return { x: from.x + way.x * far, y: from.y + way.y * far }
}

type Route = Readonly<{ curves: ReadonlyArray<Curve>; head: ReadonlyArray<Geometry.Point> | undefined }>

/** A route drawn straight on from its end to where it leaves the box, its head, where it has one, set at the new end. */
const drawnOn = (route: Route, box: Box): Route => {
  const last = route.curves[route.curves.length - 1]
  if (last === undefined) return route
  const on = Geometry.straight(last.end, leave(box, last.end, Ends.directionAt(last)))
  return route.head === undefined ? { curves: [...route.curves, on], head: undefined } : { curves: Geometry.cutEnd([...route.curves, on], Geometry.ARROW.length), head: Geometry.arrowAt(on) }
}

/**
 * The scene with each line between a group and a part inside it drawn on to the group's frame. The layout ran
 * such a line to a point in the group. From there it goes straight on to the frame's border, or as far as the
 * foot of the frame's title, where the title is in its way.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const onward = (drawing: Scene.Drawing, ground: Grounded): Scene.Scene => {
  if (ground.stops.size === 0) return drawing.scene
  const scene = drawing.scene
  const room = (group: string | undefined): Box | undefined => {
    const frame = scene.frames.find((item) => item.id === group)?.box
    if (frame === undefined) return undefined
    const title = scene.marks.find((mark) => mark.id === `frame:${group}:label`)
    const top = title === undefined ? frame.y : Mark.bounds(title).y + Mark.bounds(title).height
    return { x: frame.x, y: top, width: frame.width, height: frame.y + frame.height - top }
  }
  let isDrawnOn = false
  const edges = scene.edges.map((placed, index) => {
    const edge = drawing.diagram.edges[index]
    const to = edge === undefined || ground.meets[index]?.to !== undefined ? undefined : room(ground.stops.get(edge.to))
    const from = edge === undefined || ground.meets[index]?.from !== undefined ? undefined : room(ground.stops.get(edge.from))
    if (to === undefined && from === undefined) return placed
    // A line's heads are the one at its end, then the one at its start.
    const ended: Route = { curves: placed.curves, head: placed.arrows[0] }
    const reached = to === undefined ? ended : drawnOn(ended, to)
    const begun: Route = { curves: backwards(reached.curves), head: placed.arrows[1] }
    const left = from === undefined ? begun : drawnOn(begun, from)
    isDrawnOn = true
    return { ...placed, curves: backwards(left.curves), arrows: [reached.head, left.head].flatMap((head) => (head === undefined ? [] : [head])) }
  })
  return isDrawnOn ? { ...scene, edges } : scene
}

/**
 * The drawing without the points `grounded` added to the diagram given, their boxes and their marks, and without
 * the lines that held them in place. Both come after the diagram's own nodes and lines. A line that ran to a
 * point is named for the point's group, and joins the group: in the diagram, in the scene and in its marks. And
 * a screen reader calls it by the group's words.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const shown = (drawing: Scene.Drawing, own: Diagram): Scene.Drawing => {
  if (drawing.diagram.nodes.length <= own.nodes.length) return drawing
  const points = new Set(drawing.diagram.nodes.slice(own.nodes.length).map((node) => node.id))
  if (points.size === 0) return drawing
  const named = (id: string): string => id.split(OUT).join("")
  const ownOf = <Line extends Readonly<{ from: string; to: string }>>(lines: ReadonlyArray<Line>): ReadonlyArray<Line> =>
    lines.slice(0, own.edges.length).map((line) => ({ ...line, from: named(line.from), to: named(line.to) }))
  const isOfPoint = (of: Mark.Of): boolean => of[0] === "nodes" && typeof of[1] === "number" && of[1] >= own.nodes.length
  const groups = new Map((drawing.diagram.groups ?? []).map((group, index) => [group.id, index]))
  const groupOf = (of: Mark.Of): Mark.Of => {
    const group = isOfPoint(of) ? groups.get(named(drawing.diagram.nodes[Number(of[1])]?.id ?? "")) : undefined
    return group === undefined ? of : ["groups", group]
  }
  const diagram = { ...drawing.diagram, nodes: drawing.diagram.nodes.slice(0, own.nodes.length), edges: ownOf(drawing.diagram.edges) }
  // A line that ran to a point is called by the point's group's words, which GraphMarks hadn't for the point.
  const calledOf = (mark: Mark.Mark): Mark.Mark => {
    const edge = mark.role === "line" && mark.of[0] === "edges" && typeof mark.of[1] === "number" ? diagram.edges[mark.of[1]] : undefined
    return edge === undefined ? mark : { ...mark, name: GraphMarks.lineName(diagram, edge) }
  }
  const ownMark = (mark: Mark.Mark): Mark.Mark => {
    const joined = mark.joins?.some(isOfPoint) === true ? calledOf({ ...mark, joins: mark.joins.map(groupOf) }) : mark
    return joined.id.includes(OUT) ? { ...joined, id: named(joined.id) } : joined
  }
  return {
    diagram,
    scene: {
      ...drawing.scene,
      nodes: drawing.scene.nodes.filter((node) => !points.has(node.id)),
      edges: ownOf(drawing.scene.edges),
      marks: drawing.scene.marks.filter((mark) => !isOfPoint(mark.of)).map(ownMark)
    }
  }
}

/** Each end of a line that isn't an arrowhead, such as Mermaid's `x` and `o`, drawn after its line. */
const ownEnds = (drawing: Scene.Drawing): Scene.Drawing => {
  let ids: ReadonlyArray<string> | undefined
  let marks: Array<Mark.Mark> | undefined
  drawing.diagram.edges.forEach((edge, index) => {
    if (edge.line === "invisible" || !(Ends.isOwn(edge.ends?.start) || Ends.isOwn(edge.ends?.end))) return
    const curves = drawing.scene.edges[index]?.curves ?? []
    const first = curves[0]
    const last = curves[curves.length - 1]
    const id = (ids ??= GraphMarks.edgeIds(drawing.diagram.edges))[index] ?? `edge:${index}`
    const extra = [
      ...(last !== undefined && Ends.isOwn(edge.ends?.end) ? Ends.endMarks(id, "end", ["edges", index], edge.ends?.end ?? "", last.end, Ends.directionAt(last)) : []),
      ...(first !== undefined && Ends.isOwn(edge.ends?.start) ? Ends.endMarks(id, "start", ["edges", index], edge.ends?.start ?? "", first.start, Ends.directionAt(Geometry.reverse(first))) : [])
    ]
    const out = (marks ??= [...drawing.scene.marks])
    const at = out.findIndex((mark) => mark.id === id)
    // Mermaid's `o` is a filled dot, where a relation's ring is hollow.
    out.splice(at === -1 ? out.length : at + 1, 0, ...extra.map((mark) => (mark.shape.type === "ellipse" ? { ...mark, fill: "line" as const } : mark)))
  })
  return marks === undefined ? drawing : { ...drawing, scene: { ...drawing.scene, marks } }
}

/** The graph algorithms a flowchart is made with, its first the one it places by where its data names none it holds. */
type Own = readonly [Algorithm.Graph, ...ReadonlyArray<Algorithm.Graph>]

/** The algorithm that places the diagram: the options', a host's, else the type's own its data names, else its first (`Algorithm.choose`). */
const algorithmOf = (diagram: Diagram, options: Type.Drawing | undefined, own: Own): Algorithm.Graph => Algorithm.choose(own, diagram.layout?.type, options?.algorithm)

/** The diagram with its nodes' pictures left out, for a page that loads nothing from elsewhere. */
const withoutImages = (diagram: Diagram): Diagram =>
  diagram.nodes.some((node) => node.image !== undefined) ? { ...diagram, nodes: diagram.nodes.map(({ image: _image, ...node }) => node) } : diagram

/** The diagram placed, sized by its words and laid out as it's written, and its marks set with the measure given. */
/** The diagram as its algorithm places it: iconed, its loops taken out, its points grounded and its nodes sized by their words. */
const prepared = (diagram: Diagram, options: Type.Drawing | undefined) => {
  const given = GraphMarks.iconed(options?.images === false ? withoutImages(diagram) : diagram, options?.icons)
  const all = placed(given)
  // An icon drawn as a path or markup, and a formula, stay in the label for its layout to draw them.
  const resolve: Label.Resolve = { icons: options?.icons, math: options?.math }
  // The layout runs a line between two parts, so each loop is taken out for it and put back at its place after.
  const { laid, loops } = unlooped(given, all, options?.measure, resolve)
  const ground = grounded(laid.diagram)
  const isOwn = options?.measure !== undefined || options?.icons !== undefined || options?.math !== undefined
  const layout = ground.diagram.layout ?? Layout.DEFAULT
  // A point takes the little room `grounded` gives it, where a node with no size takes the room of its words.
  const roomed = layout.type === "flow" && ground.stops.size > 0 ? { ...ground.diagram, layout: { ...layout, sizes: { ...ground.sizes, ...layout.sizes } } } : ground.diagram
  const headed = sized({ ...roomed, edges: roomed.edges.map(Ends.arrowed) }, options?.measure, resolve)
  return { all, resolve, laid, loops, ground, isOwn, headed }
}

/**
 * The diagram placed and no more, as a drag's probe reads it: each group's frame and each node's card where `written`
 * puts them, by its ids and shapes, with no line run where its algorithm places without, and no words set.
 */
const placedBy = (diagram: Diagram, options: Type.Drawing | undefined, own: Own): Drawn => {
  const { all, laid, headed } = prepared(diagram, options)
  const algorithm = algorithmOf(headed, options, own)
  return Result.map(Arrange.checked(headed, algorithm), (sound) =>
    shown(Arrange.placeChecked(sound, algorithm, { near: options?.near, effort: options?.effort, sizes: Arrange.cardSizes(headed, options?.sizes), meets: laid.framed }), all.diagram))
}

/** The diagram placed, sized by its words and laid out as it's written, and its marks set with the measure given. */
const written = (diagram: Diagram, options: Type.Drawing | undefined, own: Own): Drawn => {
  const { all, resolve, laid, loops, ground, isOwn, headed } = prepared(diagram, options)
  return Result.map(Arrange.draw(headed, algorithmOf(headed, options, own), { near: options?.near, effort: options?.effort, sizes: Arrange.cardSizes(headed, options?.sizes), meets: laid.framed }), (drawn) => {
    const scene = onward(drawn, ground)
    const marked = !isOwn && scene === drawn.scene ? drawn : { ...drawn, scene: { ...scene, marks: GraphMarks.marksOf(drawn.diagram, scene, options?.measure, resolve) } }
    const looped = loops.length === 0 ? marked : Loops.held(Loops.within(marked, loops, options?.measure, resolve), new Set(loops.map((loop) => loop.at)))
    const isFlow = (headed.layout ?? Layout.DEFAULT).type === "flow"
    // A loop on a group starts and ends on the group's frame and runs out of it, so the frame cuts none of it.
    return framedNames(shown(ownEnds(isFlow ? looped : framedLines(looped, all.framed, options?.measure, resolve)), all.diagram), all)
  })
}

type Drawn = Result.Result<Scene.Drawing, Problem.InvalidDiagram>

// How a flow takes its forms: the spacing of a flow turned down with narrowed boxes, the narrowest a box gets, the
// fewest boxes a row holds, and the share of its room a flow written down takes before it's no narrow column.
const NARROWED = { gap: 12, rankGap: 40, margin: 4 } as const

const LEAST = 128

const ROW = 3

const COLUMN = 0.5

const isDown = (direction: Flow["direction"]): boolean => direction === "down" || direction === "up"

const widthOf = (drawn: Drawn): number => (Result.isSuccess(drawn) ? drawn.success.scene.width : 0)

/**
 * A flow drawn in one of its forms in the options' room: across; in rows that wrap at the room, every row but the
 * last holding three steps or more; down; or down with its boxes as narrow as the room needs, to 128 pixels and no
 * narrower, a gap of 12, a rank gap of 40 and a margin of 4, where that fits across, and at 128 where it doesn't. A box
 * is narrowed by the layout's `node.width`, and a box sized by its words by wrapping them, to that width less their
 * padding, and never so narrow that a word is split. A flow written right to left runs that way across, and one
 * written bottom to top runs up. With no room, the rows are one and the boxes are at 128. Each form is drawn as this
 * type draws, so its loops, its lines' label rooms and its lines that end on a group are drawn in every room.
 */
const inForm = (diagram: Diagram, layout: Flow, form: string, options: Type.Drawing, own: Own, by: By): Drawn => {
  const byWords = layout.node === undefined
  const wrap = layout.words ?? WORDS.wrap
  const padded = wrap + WORDS.padX * 2
  const base: Omit<Flow, "type"> = byWords ? { ...layout, node: { width: padded } } : layout
  let widest: number | undefined
  const widestWord = (): number => {
    const said = { measure: options.measure, icons: options.icons, math: options.math }
    return (widest ??= Math.ceil(Math.max(
      ...diagram.nodes.map((node) => Label.widestWord(node.label, { ...said, size: GraphMarks.TEXT.label, weight: 600 })),
      ...diagram.nodes.map((node) => (node.note === undefined ? 0 : Label.widestWord(node.note, { ...said, size: GraphMarks.TEXT.note }))),
      ...diagram.edges.map((edge) => (edge.label === undefined ? 0 : Label.widestWord(edge.label, { ...said, size: GraphMarks.TEXT.small })))
    )))
  }
  const rung = ({ node, ...flow }: Omit<Flow, "type">): Drawn => {
    const boxed = node?.width ?? padded
    const spec: Flow = byWords ? { ...flow, type: "flow", words: boxed >= padded ? wrap : Math.max(Math.min(widestWord(), wrap), boxed - WORDS.padX * 2) } : { ...flow, node, type: "flow" }
    return by({ ...diagram, layout: spec }, options, own)
  }
  const room = options.room
  const along = layout.direction === "left" ? "left" : "right"
  const turn = layout.direction === "up" ? "up" : "down"
  if (form === "across") return rung({ ...base, direction: along })
  if (form === "rows") return rung({ ...base, direction: along, ...(room === undefined ? {} : { wrap: room, wrapAtLeast: ROW }) })
  if (form === "down") return rung({ ...base, direction: turn })
  const box = base.node?.width ?? Layout.FLOW.node.width
  const least = Math.min(box, LEAST)
  const narrowed = (boxes: number): Drawn => rung({
    ...base,
    gap: Math.min(base.gap ?? Layout.FLOW.gap, NARROWED.gap),
    rankGap: Math.min(base.rankGap ?? Layout.FLOW.rankGap, NARROWED.rankGap),
    margin: Math.min(base.margin ?? Layout.FLOW.margin, NARROWED.margin),
    direction: turn,
    node: { ...base.node, width: boxes }
  })
  const tight = narrowed(least)
  if (room === undefined) return tight
  const first = (): Drawn => rung({ ...base, direction: isDown(layout.direction) ? turn : along })
  if (Result.isFailure(tight)) return first()
  const spare = room - widthOf(tight)
  if (spare < 0) return isDown(layout.direction) ? tight : first()
  const loose = narrowed(box)
  const columns = Math.max(1, Math.round((widthOf(loose) - widthOf(tight)) / Math.max(1, box - least)))
  const boxes = Math.min(box, least + Math.floor(spare / columns))
  const narrow = boxes === box ? loose : narrowed(boxes)
  return Result.isSuccess(narrow) && widthOf(narrow) <= room ? narrow : tight
}

/** The forms a flow draws by `inForm`, by their names. */
const FLOWING: ReadonlySet<string> = new Set(["across", "rows", "down", "narrow"])

/**
 * The drawing the type makes: the diagram placed, sized by its words and laid out, and its marks set with the measure
 * given. A flow is drawn in the form the options name (`Type.At`'s `form`), in their room, as `forms` lists its
 * forms, and otherwise as it's written, placed by the flowchart's own algorithms: the flow, columns, pinned and along.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const drawing = (diagram: Diagram, options?: Type.Drawing): Drawn => drawingBy(diagram, options, Data.ALL)

/** How a form's rung is made: drawn, or placed and no more. */
type By = (diagram: Diagram, options: Type.Drawing | undefined, own: Own) => Drawn

const drawingBy = (diagram: Diagram, options: Type.Drawing | undefined, own: Own, by: By = written): Drawn => {
  const layout = diagram.layout ?? Layout.DEFAULT
  return layout.type === "flow" && options?.form !== undefined && FLOWING.has(options.form) ? inForm(diagram, layout, options.form, options, own, by) : by(diagram, options, own)
}

/** The rail, a reader's form: it fits a room with no height, as it reads down whatever room it's given. */
const RAIL: Forming.Form = Forming.fallback({ name: "rail", set: {}, reader: true })

/** Whether a picture fits the room by its size: no wider, and no taller where the room has a height. */
const within = (picture: Mark.Picture, room: Forming.Room): boolean => picture.width <= room.width && (room.height === undefined || picture.height <= room.height)

/**
 * Down first, for a flow written down or up: it fits where its drawing fits the room and is more than half of it
 * across, or where neither across nor rows fits, or where the first of them that fits is no shorter.
 */
const DOWN: Forming.Form = {
  name: "down",
  set: {},
  fits: (picture, room, other) => {
    if (!within(picture, room)) return false
    if (picture.width > COLUMN * room.width) return true
    const across = other("across")
    const flat = across !== undefined && within(across, room) ? across : other("rows")
    return flat === undefined || !within(flat, room) || picture.height <= flat.height
  }
}

const FLOW_FORMS: ReadonlyArray<Forming.Form> = [{ name: "across", set: {} }, { name: "rows", set: {} }, { name: "down", set: {} }, { name: "narrow", set: {} }]

/**
 * The flowchart's forms by room, in order, which its draw takes the first of that holds and fits (`Form.choose`):
 * its rail below 600 pixels, where it fits a room with no height and names no stop it draws elsewhere (`leaps`); for
 * a flow written down or up, down, where that's more than half the room across or across and rows are no shorter;
 * across; in rows; down; down with narrow boxes; and the rail, which fits any room with no height. A layout other
 * than a flow has the rail below 600, its drawing as written, and the rail. A reader reads the rail, so a board draws
 * it again with the ways it picked.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const forms = (diagram: Diagram): ReadonlyArray<Forming.Form> => {
  const layout = diagram.layout ?? Layout.DEFAULT
  // NOTE: the other way was the rail below 600 in a room with a height too, as on a page. Then `draw --room 400x250`
  // would draw a rail taller than 250 where a drawing fits both ways. To take it, drop `room.height === undefined`.
  const phone: Forming.Form = { ...RAIL, when: { below: 600 }, fits: (_, room) => room.height === undefined && !RailMarks.leaps(diagram) }
  const drawn = layout.type !== "flow" ? [{ name: "drawn", set: {} }] : isDown(layout.direction) ? [DOWN, ...FLOW_FORMS] : FLOW_FORMS
  return [phone, ...drawn, RAIL]
}

/**
 * The picture with each mark's `of` naming the part of the diagram given that the mark draws, and each line's `joins`
 * the parts at its two ends. `placed` draws a collapsed group, and a group with nothing in it, as a node after the
 * diagram's own, keeps the other groups in their order, leaves out each line a collapsed group swallows, and runs a
 * line to a group to the group's first node, so a drawing's marks name the diagram placed, as the board reads them.
 * A picture's are read as the diagram's own, by a drag, a problem and a pin, and a line to a group joins the group.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const owned = (diagram: Diagram, picture: Mark.Picture): Mark.Picture => {
  const groups = diagram.groups
  if (groups === undefined || groups.length === 0) return picture
  const all = placed(diagram)
  const partOf = partsOf(diagram, all)
  if (partOf === undefined && all.framed.every((ends) => ends === undefined)) return picture
  const ownOf = (of: Mark.Of): Mark.Of => {
    const [list, at, ...rest] = of
    const named = typeof at === "number" ? partOf?.(list, at) : undefined
    return named === undefined ? of : [...named, ...rest]
  }
  // A line's ends are parts too, and named the same way: the group, where the layout ran the line to a node in it.
  const joinsOf = (mark: Mark.Mark, joins: ReadonlyArray<Mark.Of>): ReadonlyArray<Mark.Of> => {
    const ends = mark.role === "line" && mark.of[0] === "edges" && typeof mark.of[1] === "number" ? all.framed[mark.of[1]] : undefined
    return joins.map((end, index): Mark.Of => {
      const group = index === 0 ? ends?.from : index === 1 ? ends?.to : undefined
      return group === undefined ? ownOf(end) : ["groups", groups.findIndex((each) => each.id === group)]
    })
  }
  return { ...picture, marks: picture.marks.map((mark) => ({ ...mark, of: ownOf(mark.of), ...(mark.joins === undefined ? {} : { joins: joinsOf(mark, mark.joins) }) })) }
}

/**
 * The part of the diagram given that a part of the diagram placed is, by the placed part's list and index: a node
 * is one of the diagram's own, or a group drawn as one. None where each part placed is at its own place.
 */
const partsOf = (diagram: Diagram, all: Placed): ((list: string | number | undefined, at: number) => Mark.Of | undefined) | undefined => {
  const groups = diagram.groups ?? []
  const own = new Map<unknown, number>(diagram.nodes.map((node, index) => [node, index]))
  const nodes = all.diagram.nodes.map((node): Mark.Of => {
    const at = own.get(node)
    return at === undefined ? ["groups", groups.findIndex((group) => group.id === node.id)] : ["nodes", at]
  })
  const frames = (all.diagram.groups ?? []).map((group) => groups.indexOf(group))
  if (all.of === undefined && frames.every((at, index) => at === index) && nodes.every(([part, at], index) => part === "nodes" && at === index)) return undefined
  return (list, at) => (list === "nodes" ? nodes[at] : list === "groups" ? ["groups", frames[at] ?? at] : list === "edges" ? ["edges", all.of?.[at] ?? at] : undefined)
}

/** The problems found on the diagram placed, each at the part of the diagram given that it's about. */
const givenOf = (diagram: Diagram, all: Placed): ((problems: ReadonlyArray<Problem.Problem>) => ReadonlyArray<Problem.Problem>) => {
  const partOf = partsOf(diagram, all)
  return (problems) => (partOf === undefined ? problems : problems.map((problem) => Picture.inModel(problem, partOf)))
}

/** Each node's picture whose address the allow-list refuses, which the drawing leaves out. */
const imageProblems = (diagram: Diagram): ReadonlyArray<Problem.Problem> =>
  diagram.nodes.flatMap((node, index): ReadonlyArray<Problem.Problem> =>
    node.image === undefined || GraphMarks.imageOf(node) !== undefined
      ? []
      : [Problem.make({
        code: "image-not-allowed",
        severity: "warning",
        path: `nodes[${index}].image`,
        what: `The picture "${node.image}" of node ${node.id} isn't drawn`,
        why: `A picture's address must be relative or use ${Sanitize.IMAGE_SCHEMES.join(" or ")}, so a diagram can't make a page load what it shouldn't`,
        fix: "Point to the picture by an https address, or leave it out"
      })]
  )

/** Each node's link whose address the allow-list refuses, which the drawing leaves out. */
const linkProblems = (diagram: Diagram): ReadonlyArray<Problem.Problem> =>
  diagram.nodes.flatMap((node, index): ReadonlyArray<Problem.Problem> =>
    node.link === undefined || Sanitize.href(node.link) !== undefined
      ? []
      : [Problem.make({
        code: "link-not-allowed",
        severity: "warning",
        path: `nodes[${index}].link`,
        what: `The link "${node.link}" of node ${node.id} isn't drawn`,
        why: `A link's address must be relative or use ${Sanitize.LINK_SCHEMES.join(", ")}, so pressing a node can't run a script or leave by a way the page didn't allow`,
        fix: "Link to a page by its address, or leave the link out"
      })]
  )

/** Each property of a node's or a line's style that the allow-list refuses, which the drawing leaves out. */
const styleProblems = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const refused = (style: Readonly<Record<string, string>> | undefined, path: string, whose: string): ReadonlyArray<Problem.Problem> => {
    const kept = Sanitize.styles(style ?? {})
    return Object.keys(style ?? {})
      .filter((property) => !Object.hasOwn(kept, property.trim().toLowerCase()))
      .map((property): Problem.Problem => Problem.make({
        code: "style-not-allowed",
        severity: "warning",
        path: `${path}.style.${property}`,
        what: `The style ${property} of ${whose} isn't drawn`,
        why: "A style may set how a part is painted, its colours, widths, dashes and weight, and nothing a page would have to load or run",
        fix: `Use one of ${Object.keys(Sanitize.STYLES).join(", ")}, with a colour, a length or a number`
      }))
  }
  return [
    ...diagram.nodes.flatMap((node, index) => refused(node.style, `nodes[${index}]`, `node ${node.id}`)),
    ...diagram.edges.flatMap((edge, index) => refused(edge.style, `edges[${index}]`, `the line from ${edge.from} to ${edge.to}`))
  ]
}

/**
 * A step's problem as the flowchart says it: a step about a node that a collapsed group holds is about a node the
 * drawing has no box for, where the model's check, which reads the steps on the diagram placed, finds no node of its
 * id. Its change is the group, whose box the drawing has in the node's place.
 */
const stepOf = (diagram: Diagram, all: Placed) => (problem: Problem.Problem): Problem.Problem => {
  const at = problem.code === "missing-node" ? /^steps\[(\d+)\]\.nodes\[(\d+)\]$/.exec(problem.path) : null
  const step = Number(at?.[1])
  const id = at === null ? undefined : diagram.steps?.[step]?.nodes[Number(at[2])]
  const group = id === undefined || !diagram.nodes.some((node) => node.id === id) ? undefined : all.into?.get(id)
  if (group === undefined) return problem
  return Problem.make({
    code: "collapsed-node",
    path: problem.path,
    what: `Step ${step + 1} is about "${id}", which the collapsed group "${group}" holds`,
    why: "The drawing has no box for it: the group is drawn as one box, in the place of what it holds",
    fix: `Name the group, \`"${group}"\`, in the step, or open the group`,
    change: Problem.set(problem.path, group)
  })
}

/**
 * The flowchart's own rule of what its model may say, before it's drawn: what the model's checks find. What each part
 * says is read on the diagram as it's written, so a group is checked as a group, whether it's drawn as a frame or as
 * a box, and a node or a line inside a collapsed group, which isn't drawn, as it's written. What the lines join is
 * read on the diagram placed, with the points its groups' lines run to and the loops its drawing puts back excused,
 * each at the part of the diagram it's about, and a line a collapsed group leaves out is read as it's written, so a
 * loop there and a name it repeats are said as they are with the group open, and a step about a node there as one
 * about a node the drawing has no box for. A group with nothing in it is warned of as it's drawn, as a box, and
 * one with a node's id is refused, as a frame or as a box, since a line to that id could end at either. It
 * reads no layout. `type.check` is this, the layout's check, the warnings for pictures, links and styles, and what
 * the drawing shows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const rule = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const all = placed(diagram)
  const laid = all.diagram
  // The points `grounded` adds, and the lines that hold them in place, come after the diagram's own parts.
  const isOwn = (problem: Problem.Problem): boolean => {
    const part = /^(nodes|edges)\[(\d+)\]/.exec(problem.path)
    return part === null || Number(part[2]) < (part[1] === "nodes" ? laid.nodes : laid.edges).length
  }
  // A loop the drawing puts back after the layout is no line the layout refuses.
  const loops = new Set(loopsAt(diagram, all).map((at) => `edges[${at}]`))
  const isLoop = (problem: Problem.Problem): boolean => problem.code === "self-edge" && loops.has(problem.path)
  const given = givenOf(diagram, all)
  const drawn = new Set(all.of ?? diagram.edges.keys())
  const out = new Set(diagram.edges.flatMap((_, at) => (drawn.has(at) ? [] : [at])))
  const found = [
    ...ModelCheck.sharedIds(diagram),
    ...ModelCheck.placedAs(diagram, grounded(laid).diagram, (problems) => given(problems.filter((problem) => isOwn(problem) && !isLoop(problem)))),
    ...ModelCheck.leftOut(diagram, out)
  ]
  // A group with nothing in it is drawn as a box, so its warning says so, where the model's check says an empty frame,
  // and it is said once: the box no line reaches is that group, not a node with no edges. One a collapsed group holds
  // isn't drawn at all.
  const empty = new Set(found.flatMap((problem) => (problem.code === "empty-group" ? [problem.path] : [])))
  const folded = new Map<string, string>((diagram.groups ?? []).flatMap((group, index) => {
    const box = all.into?.get(group.id)
    return box === undefined ? [] : [[`groups[${index}]`, box] as const]
  }))
  const why = (path: string): string => {
    const box = folded.get(path)
    return box === undefined ? "The flowchart draws it as a box, as it draws a node" : `It isn't drawn: the collapsed group "${box}" around it is drawn as one box`
  }
  const stepped = stepOf(diagram, all)
  return found.flatMap((problem) =>
    problem.code === "empty-group" ? [{ ...problem, why: why(problem.path) }] : problem.code === "orphan-node" && empty.has(problem.path) ? [] : [stepped(problem)]
  )
}

/**
 * The flowchart's check: its own rule, the algorithm's, its images', links' and styles', then its drawing's, each at
 * the part of the diagram it's about. Its algorithm and its drawing are the ones `drawing` draws with the options
 * given, so a page that draws with its own measure, cards or algorithm checks what it draws: an algorithm such as
 * effect-diagram/layered's says what it leaves out, as its lanes, in place of what the layout the diagram names says.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (diagram: Diagram, options?: Type.Drawing): ReadonlyArray<Problem.Problem> => checkBy(diagram, options, Data.ALL)

const checkBy = (diagram: Diagram, options: Type.Drawing | undefined, own: Own): ReadonlyArray<Problem.Problem> => {
  const all = placed(diagram)
  const given = givenOf(diagram, all)
  const arranged = Arrange.arrangeProblems(algorithmOf(diagram, options, own), all.diagram)
  const found = [...rule(diagram), ...given(arranged), ...imageProblems(diagram), ...linkProblems(diagram), ...styleProblems(diagram)]
  if (Problem.errors(found).length > 0) return found
  return [...found, ...given(Result.match(drawingBy(diagram, options, own), { onFailure: (error) => error.problems, onSuccess: Check.scene }))]
}

/**
 * The flowchart in Markdown, for a reader who reads it as text: an agent, and a screen reader, as its picture's words.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (diagram: Diagram): string => Describe.markdown(diagram, titleOf(diagram))

/** The flowchart's title as words say it, or "Flowchart" where it has none that says something, as each type names one. */
const titleOf = (diagram: Diagram): string => Prose.titleOf("Flowchart", diagram.title)

/**
 * The steps of its own drawing, whose route shares its marks as the picture `draw` makes shares them: at any room, a
 * flow's rungs are all flows, and any other layout is drawn as it is.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const steps = (diagram: Diagram): ReadonlyArray<Type.Step> => stepsBy(diagram, Data.ALL)

const stepsBy = (diagram: Diagram, own: Own): ReadonlyArray<Type.Step> => Result.match(drawingBy(diagram, undefined, own), { onFailure: () => [], onSuccess: Scene.steps })

/** What a kind's swatch is drawn as: the first part that names it, a node, then a line, then a group. */
type Use = "node" | "line" | "group"

/** Each kind a node, a line or a group names, in the order `kinds` gives, with its place there and what its swatch is drawn as. */
const usesOf = (diagram: Diagram): ReadonlyArray<Readonly<{ kind: Kind; at: number; use: Use }>> => {
  const used = new Map<string, Use>()
  const note = (kind: string | undefined, use: Use): void => {
    if (kind !== undefined && !used.has(kind)) used.set(kind, use)
  }
  diagram.nodes.forEach((node) => note(node.kind, "node"))
  diagram.edges.forEach((edge) => note(edge.kind, "line"))
  ;(diagram.groups ?? []).forEach((group) => note(group.kind, "group"))
  return (diagram.kinds ?? []).flatMap((kind, at) => {
    const use = used.get(kind.id)
    return use === undefined ? [] : [{ kind, at, use }]
  })
}

/**
 * A legend's room: its gap under the drawing, a swatch's box and a line's length, the gap after a swatch and between
 * entries, and the least its rows run across, as a journey's legend's do.
 */
const LEGEND = { above: 16, swatch: { width: 16, height: 12 }, line: 22, gap: 6, apart: 16, least: 240 } as const

/** A kind's swatch, drawn as the first part that names it is: a node's box, a line with its head, or a group's frame. */
const swatchOf = (id: string, of: Mark.Of, kind: string, use: Use, x: number, middle: number): Mark.Mark => {
  const common = { id, role: "legend-swatch", of, kind }
  if (use === "line") {
    const end = x + LEGEND.line
    const line = Mark.Path.line([{ x, y: middle }, { x: end - 7, y: middle }])
    const head = Mark.Path.polygon(Geometry.arrowhead({ x: end, y: middle }, 1, 0, 8, 4))
    return { ...common, shape: { type: "path", segments: [...line.segments, ...head.segments] }, fill: "line", stroke: "line" }
  }
  const box = { type: "box", x, y: Mark.r(middle - LEGEND.swatch.height / 2), ...LEGEND.swatch, radius: 3 } as const
  return use === "node" ? { ...common, shape: box, fill: "bg", stroke: "line" } : { ...common, shape: box, fill: "frame-bg", stroke: "frame-line" }
}

/**
 * The picture with its kinds' legend under it, in marks after the drawing's. For each kind a node, a line or a group
 * names, it draws a swatch as the kind's parts are drawn, the kind's label and note, and over them the entry a
 * reader presses to pin the kind, which `Paint.lit` lights, at least 24 pixels across and down. The entries run in
 * rows as wide as the drawing, or 240 pixels where it's narrower, and the picture grows to hold them. A diagram whose
 * parts name none of its kinds is drawn as it is.
 *
 * NOTE: the other way was a legend each page writes beside its board, as the old board's `Pieces.legend` was. Then
 * a still, `draw` and MCP's `look` would show no key, and each presenter would write the legend again. To take it,
 * return the picture here and export `usesOf` for the pages.
 */
const legended = (diagram: Diagram, picture: Mark.Picture, measure?: Measure.Measure): Mark.Picture => {
  if (diagram.kinds === undefined || diagram.kinds.length === 0) return picture
  const uses = usesOf(diagram)
  if (uses.length === 0) return picture
  const drawn = Picture.bounds(picture)
  const room = Math.max(drawn.width, LEGEND.least)
  const top = drawn.y + drawn.height + LEGEND.above
  const marks: Array<Mark.Mark> = []
  let x = 0
  let y = 0
  let row = 0
  let widest = 0
  for (const { kind, at, use } of uses) {
    const before = (use === "line" ? LEGEND.line : LEGEND.swatch.width) + LEGEND.gap
    const words = (text: string): Mark.Words =>
      Label.layout(text, { size: GraphMarks.TEXT.small, measure, align: "start", maxWidth: room - before })
    const label = words(kind.label)
    const note = kind.note === undefined ? undefined : words(kind.note)
    const said = label.height + (note?.height ?? 0)
    const width = before + Math.max(label.width, note?.width ?? 0)
    const height = Math.max(Picture.TARGET, said)
    if (x > 0 && x + width > room) {
      x = 0
      y += row
      row = 0
    }
    const left = drawn.x + x
    const above = top + y + (height - said) / 2
    const id = `legend:${kind.id}`
    const of = ["kinds", at]
    marks.push(swatchOf(`${id}:swatch`, of, kind.id, use, left, above + label.height / 2))
    marks.push(Text.mark(`${id}:label`, "legend-label", of, label, { x: left + before, top: above, round: false, fill: "fg" }))
    if (note !== undefined) {
      marks.push(Text.mark(`${id}:note`, "legend-note", of, note, { x: left + before, top: above + label.height, round: false, fill: "muted" }))
    }
    // Last, so it's drawn over its swatch and words, and a press anywhere in its box reaches it.
    marks.push({ id, role: "legend", of, kind: kind.id, shape: { type: "box", x: left, y: top + y, width, height }, fill: "none", press: true })
    x += width + LEGEND.apart
    row = Math.max(row, height)
    widest = Math.max(widest, x - LEGEND.apart)
  }
  const right = Math.max(0, picture.width - (drawn.x + drawn.width))
  const bottom = Math.max(0, picture.height - (drawn.y + drawn.height))
  return { ...picture, width: Math.max(picture.width, drawn.x + widest + right), height: top + y + row + bottom, marks: [...picture.marks, ...marks] }
}

/**
 * The marks a kind's tone is drawn in: a node's outline and what its shape draws besides, a line and its heads, a
 * group's frame, a stop's dot on the rail, and a swatch in the legend, drawn as its kind's parts are. A line's words
 * and a node's keep their own tones.
 */
const TONED: ReadonlySet<string> = new Set(["node", "node-detail", "line", "arrow", "frame", "rail-dot", "legend-swatch"])

/** The tones those marks draw a part in, a line's, a frame's and a dot's, which the part's kind's tone takes the place of. */
const LINED: ReadonlySet<string> = new Set(["line", "frame-line", "muted"])

/**
 * The picture with each kind's parts drawn in the kind's own tone, the series tone at its place in `kinds`, so the
 * nodes, lines and groups of two kinds differ, and their swatches in the legend with them. A part's own style and a
 * page's `.ed-kind-<id>` styles outweigh it, as they do the drawing's own tones. A kind `kinds` doesn't list, as a
 * Mermaid class gives a node, has no tone, as it has no entry in the legend.
 *
 * NOTE: the other way was each kind's tone by its place among the kinds the parts name, so the legend's swatches run
 * through the series with no gap where a kind is unused. Then a kind's tone would move with what else a drawing
 * names, and two drawings of one `kinds` could draw a kind in two tones. To take it, number `usesOf(diagram)` here.
 */
const toned = (diagram: Diagram, picture: Mark.Picture): Mark.Picture => {
  const tones = new Map((diagram.kinds ?? []).map((kind, at) => [kind.id, Paint.series(at)] as const))
  if (tones.size === 0) return picture
  const own = (tone: Mark.Tone | undefined, kind: string): Mark.Tone | undefined => (typeof tone === "string" && LINED.has(tone) ? kind : tone)
  const marks = picture.marks.map((mark) => {
    const kind = mark.kind === undefined || !TONED.has(mark.role) ? undefined : tones.get(mark.kind)
    if (kind === undefined) return mark
    const fill = own(mark.fill, kind)
    const stroke = own(mark.stroke, kind)
    return { ...mark, ...(fill === undefined ? {} : { fill }), ...(stroke === undefined ? {} : { stroke }) }
  })
  return { ...picture, marks }
}

/** The rail, a phone's form of a flow, with its legend under it and its kinds' tones on it. */
const railOf = (diagram: Diagram, options: Type.Drawing): Mark.Picture =>
  ({ ...toned(diagram, legended(diagram, RailMarks.drawn(diagram, options), options.measure)), title: titleOf(diagram), description: describe(diagram) })

/**
 * The flowchart as a type placed by the graph algorithms given: the one a host gives, else the one of them the
 * diagram's layout names, else the first. A page that draws only with effect-diagram/layered's makes it of that one
 * alone, once, and ships none of the flow:
 *
 *   const LAYERED = Flowchart.withAlgorithms([Layered.algorithm()])
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const withAlgorithms = (own: Own): Type.Type<Diagram> => Type.make({
  name: "flowchart",
  title: titleOf,
  check: (diagram) => checkBy(diagram, undefined, own),
  draw: (diagram, options) => {
    // Its rail: a phone reads a flow down its stops, and picks a way at each fork (decision 4). Its legend is under
    // it, as under the drawing, and its kinds' tones are on it.
    if (options?.form === "rail") return railOf(diagram, options)
    return Result.match(drawingBy(diagram, options, own), {
      onFailure: () => Picture.empty(titleOf(diagram)),
      onSuccess: (drawn) => {
        const pic = toned(diagram, legended(diagram, owned(diagram, Scene.picture(drawn)), options?.measure))
        let desc: string | undefined
        return {
          ...pic,
          title: titleOf(diagram),
          ...(options?.form === undefined ? {} : { form: { name: options.form } }),
          get description() {
            return (desc ??= describe(diagram))
          }
        }
      }
    })
  },
  // Its rail is placed as it's drawn: its stops are its cards, read down whatever room it's given.
  place: (diagram, options) => {
    if (options?.form === "rail") return railOf(diagram, options)
    return Result.match(drawingBy(diagram, options, own, placedBy), {
      onFailure: () => Picture.empty(titleOf(diagram)),
      onSuccess: (drawn) => ({ ...Scene.picture(drawn), title: titleOf(diagram) })
    })
  },
  describe,
  steps: (diagram) => stepsBy(diagram, own),
  forms
})

/**
 * The flowchart as a type: its name, the functions over its model that title, check, draw and describe it, its steps,
 * and its forms, the rail among them, placed by its own algorithms, the flow, columns, pinned and along.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Diagram> = /* @__PURE__ */ withAlgorithms(Data.ALL)

/** The diagram placed by the flowchart's own algorithms and no more: each box, frame and head, with no line run. */
const placementBy = (diagram: Diagram, options: Type.Drawing, sizes: Arrange.Sizes): Result.Result<Arrange.Placement, Problem.InvalidDiagram> => {
  const { laid, headed } = prepared(diagram, options)
  const algorithm = algorithmOf(headed, undefined, Data.ALL)
  return Result.map(Arrange.checked(headed, algorithm), (sound) =>
    Arrange.placing(sound, algorithm, { near: options.near, effort: options.effort, sizes: Arrange.cardSizes(headed, options.sizes, sizes), meets: laid.framed }))
}

/**
 * A run of states laid out once, as a video builds a flowchart up part by part: a graph's algorithm to draw each of
 * them by, as `Type.At`'s `algorithm`. It places every part of the states together, each as the latest state that
 * holds it has it, by the flowchart's own algorithms, in the form each state is drawn in, and puts each state's cards,
 * frames and heads where that placement puts them, so no part shown moves from one state to the next. It runs each
 * state's lines again for it alone, between its cards' facing sides, so none goes round a part not yet shown. A state
 * with a node none of the states holds is placed by its own layout. The drawing options give the measure, icons and
 * formulas the states are drawn with, and a drawing to place the states near.
 *
 *   const once = Flowchart.foresighted(states)
 *   const pictures = states.map((state) => Flowchart.type.draw(state, { room: 1040, algorithm: once }))
 *
 * NOTE: the other way was the states placed together once, at the room the options give. Then a state drawn in a form
 * the union isn't would wrap its words to another width than its cards, and a room the union doesn't fit would draw
 * each state in its own form. Placed in each state's form, every state takes the first form the union fits in. And the
 * union is placed again for each state's sizes, as a page measured its cards; to place it once, key it by the layout
 * without its `sizes`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const foresighted = (states: ReadonlyArray<Diagram>, drawing: Type.Drawing = {}): Algorithm.Graph => {
  const union = Foresighted.unionOf(states)
  const placements = new Map<string, Arrange.Placement | undefined>()
  const unionAt = (layout: Diagram["layout"], sizes: Arrange.Sizes): Arrange.Placement | undefined => {
    if (union === undefined) return undefined
    const key = JSON.stringify([layout, sizes])
    if (!placements.has(key)) placements.set(key, Result.getOrUndefined(placementBy({ ...union, ...(layout === undefined ? {} : { layout }) }, drawing, sizes)))
    return placements.get(key)
  }
  const ownOf = (diagram: Diagram): Algorithm.Graph => algorithmOf(diagram, undefined, Data.ALL)
  return {
    family: "graph",
    name: "foresighted",
    check: (diagram) => Arrange.arrangeProblems(ownOf(diagram), diagram),
    place: (checked, placing) => {
      const placed = unionAt(checked.diagram.layout, placing.sizes)
      return (placed === undefined ? undefined : Foresighted.within(placed, checked)) ?? ownOf(checked.diagram).place(checked, placing)
    },
    route: Foresighted.route
  }
}

/**
 * The flowchart checked by its type, as a board takes one a reader or a person gave: the checked diagram where the
 * type's check finds no error, or those errors. The command line's `check`, a page's gate, runs the same check
 * and then the drawn picture's own, which find nothing more on any of Mermaid's documented flowcharts
 * (test/OneCheck.test.ts), so a page's board takes what its gate passes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const checked = (diagram: Diagram): Result.Result<Type.Checked<Diagram>, Problem.InvalidDiagram> => Type.check(type, diagram)
