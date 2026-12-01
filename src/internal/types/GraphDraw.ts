/**
 * What the graph family's types add to `Diagram`'s drawing: a model converted to a `Diagram` is placed by
 * `Arrange.draw`, by its flow layout as a flowchart's graph or by an arrangement of the type's own, such as a
 * grid, then drawn with what the flowchart's marks don't hold, such as a class's compartments of rows, the ends
 * of a relation (a triangle, a diamond, a crow's foot), a line from a part back to itself, a line between a group
 * and a part inside it, and the marks a type paints of its own. The marks' `of` paths are mapped back into the model.
 */
import { Function, Result } from "effect"
import * as Algorithm from "../../draw/Algorithm.ts"
import * as Arrange from "../draw/Arrange.ts"
import * as Check from "../check/Check.ts"
import type { Checked } from "../model/Checked.ts"
import type { Diagram, Edge, Flow, Node, Size } from "../../model/Diagram.ts"
import * as Ends from "../picture/Ends.ts"
import * as Geometry from "../model/Geometry.ts"
import * as GraphMarks from "../scene/GraphMarks.ts"
import * as Loops from "../scene/Loops.ts"
import * as Label from "../../text/Label.ts"
import * as Layout from "../layout/Layout.ts"
import * as Mark from "../../model/Mark.ts"
import type { Box, Mark as MarkType, Of, Point, Words as MarkWords } from "../../model/Mark.ts"
import type * as Measure from "../text/Measure.ts"
import * as Picture from "../../picture/Picture.ts"
import { errors, InvalidDiagram, type Problem } from "../../model/Problem.ts"
import * as Scene from "../scene/Scene.ts"
import * as Type from "../../draw/Type.ts"
import * as Flowchart from "../../types/Flowchart.ts"
import * as Data from "../draw/graph/Data.ts"
import * as FlowAlgorithm from "../draw/graph/Flow.ts"

/**
 * What an arrangement of a type's own places: the diagram, each label given the room it's drawn in and its loops
 * taken out; the loops; the lifts of the edges that stay; and the most room a line's words take across and down, as
 * the pills they're drawn in, for the room between two boxes.
 */
type Placing = Readonly<{ diagram: Diagram; loops: ReadonlyArray<Loops.Loop>; lifts: ReadonlyArray<Flowchart.Framed>; pill: Readonly<{ width: number; height: number }> | undefined }>

/**
 * Where each part of the diagram is in the model it was made from: a path for each node and edge, and each group
 * where it has some. A part with none keeps the graph's own.
 */
export type Paths = Readonly<{
  nodes: ReadonlyArray<Of | undefined>
  edges: ReadonlyArray<Of | undefined>
  groups?: ReadonlyArray<Of | undefined> | undefined
  /**
   * The model's path for a place in a part that the graph names its own way, where the model names it otherwise:
   * given the part's path and then the graph's `label`, `note` or `rows` and its places, the field the words come
   * from, such as a class's method for a row of its second compartment. Left out, the graph's names are the model's.
   */
  fields?: ((of: Of) => Of) | undefined
}>

export type Options = Readonly<{
  measure?: Measure.Measure | undefined
  /** How much work a flow may do to find an order that crosses few lines, as `Type.Drawing`'s `effort` gives it. */
  effort?: number | undefined
  /** The page's icons, as a label lays them out. */
  icons?: Label.Icons | undefined
  /** The page's typesetter for a label's `$$...$$`. */
  math?: Label.Math | undefined
  /** A node's size where its label's isn't what sets it, such as a start state or a class with members. */
  size?: ((node: Node) => Readonly<{ width: number; height: number }> | undefined) | undefined
  /** Nodes drawn as a figure in place of a box, by id: the box is drawn as none, and the words at its foot, under what `over` draws. */
  figures?: ReadonlySet<string> | undefined
  /**
   * Marks a type draws over a node, by its id, after its box: from the box it's drawn in, its words' box and its
   * place in the model, such as an actor's figure.
   */
  over?: ReadonlyMap<string, (box: Box, words: Box | undefined, of: Of) => ReadonlyArray<MarkType>> | undefined
  /** Lines whose dashes march toward their end, by the index of their edge in the diagram, as Mermaid's animated lines. */
  marching?: ReadonlyMap<number, NonNullable<MarkType["march"]>> | undefined
  /** Words at the ends of a line, by the index of its edge in the diagram, such as a relation's counts. */
  labels?: ReadonlyArray<Readonly<{ edge: number; start?: string | undefined; end?: string | undefined }>> | undefined
  paths: Paths
  /** The least room each node's card takes, by its mark's id, as `Type.At`'s `sizes` gives it. */
  sizes?: Type.Drawing["sizes"]
  /**
   * The algorithm that places the graph as it is, such as a grid of the type's own, from what it places. Left out,
   * a graph's flow layout places it as a flowchart's: each line to a group cut at the group's frame, each line as
   * long as the counts at its ends, and each loop drawn after the rest.
   */
  arrange?: ((placing: Placing) => Algorithm.Graph) | undefined
  /**
   * The group each line is written to or from, by the index of its edge in the diagram, where the type runs it to a
   * part inside the group and the graph is placed as it is. The line joins the group, and is called by its words.
   */
  lifts?: ReadonlyArray<Flowchart.Framed> | undefined
  /**
   * The lines drawn as loops, by the index of their edge in the diagram, where the graph is placed as it is: each at
   * the part it is written to, on its side, after the arrangement places the rest.
   */
  loops?: ReadonlyArray<Omit<Loops.Loop, "edge">> | undefined
  /** The marks a type paints of its own over the picture, in the graph's terms, before each mark's `of` is the model's. */
  paint?: ((picture: Picture.Picture) => Picture.Picture) | undefined
}>

// ---------------------------------------------------------------------------------------------- sizes

/** The room a node's words take: the layout grows it for its rows and its shape. */
export const sizeOf = (node: Node, measure?: Measure.Measure, resolve: Label.Resolve = {}): Readonly<{ width: number; height: number }> => {
  const size = Flowchart.wordsSize(node, measure, undefined, resolve)
  return { width: size.width ?? 0, height: size.height ?? 0 }
}

// ---------------------------------------------------------------------------------------------- ends

/** The mark an arrowed edge's start is drawn as here: one of its own, or the head the layout drew none of. */
const startOf = (edge: Edge): string | undefined =>
  Ends.isOwn(edge.ends?.start) || (edge.ends?.start === "arrow" && edge.arrow === "none") ? edge.ends?.start : undefined

// ---------------------------------------------------------------------------------------------- counts

/**
 * How a count is set by its line's end, in pixels: the size of its words, how far it is off its own line, the
 * room it keeps from every other count and, where a place has it, from every part and line, and the least it
 * keeps from a part or a line where no place has the room.
 */
const COUNT = { size: 12, off: 8, room: 4, least: 1 } as const

/**
 * What a count keeps off: every line, as points along it, the parts and the lines' labels, the marks of their
 * own that relations have at their ends, such as a diamond, and the counts set before it.
 */
type Taken = Readonly<{ lines: ReadonlyArray<ReadonlyArray<Point>>; parts: ReadonlyArray<Box>; marks: ReadonlyArray<Box>; counts: Array<Box> }>

/** Points along a line from its start, no more than 2 pixels apart. */
const pointsAlong = (curves: ReadonlyArray<Geometry.Curve>): ReadonlyArray<Point> =>
  curves.flatMap((curve) => {
    const length = Math.hypot(curve.c1.x - curve.start.x, curve.c1.y - curve.start.y) + Math.hypot(curve.c2.x - curve.c1.x, curve.c2.y - curve.c1.y) + Math.hypot(curve.end.x - curve.c2.x, curve.end.y - curve.c2.y)
    return Geometry.sample(curve, Math.max(1, Math.ceil(length / 2)))
  })

/** The words of a count, laid out: none where an end has no count, or a blank one. */
const countWords = (text: string | undefined, measure: Measure.Measure | undefined, resolve: Label.Resolve): MarkWords | undefined =>
  text === undefined || text.trim() === "" ? undefined : Label.layout(text, { size: COUNT.size, measure, ...resolve, align: "start" })

/**
 * The gap between two steps of a flow that the counts at its lines' ends need, so that a line is as long as the
 * counts at its ends and a count's room before, between and after them. A flow read across runs a line along
 * its counts' widths, and one read down along their heights.
 */
const countsGap = (labels: NonNullable<Options["labels"]>, isAcross: boolean, measure: Measure.Measure | undefined, resolve: Label.Resolve): number => {
  // What a count takes of its line: its words and a count's room after them.
  const along = (text: string | undefined): number => {
    const words = countWords(text, measure, resolve)
    return words === undefined ? 0 : (isAcross ? words.width : words.height) + COUNT.room
  }
  return Math.max(0, ...labels.map((label) => COUNT.room + along(label.start) + along(label.end)))
}

/** How far apart two boxes are: nothing where they touch or overlap. */
const apart = (a: Box, b: Box): number =>
  Math.hypot(Math.max(0, a.x - Geometry.right(b), b.x - Geometry.right(a)), Math.max(0, a.y - Geometry.bottom(b), b.y - Geometry.bottom(a)))

/**
 * The box of a count at a line's end, the line given as points from that end, with the class at that end and
 * the class at the other: beside the line, on either side, as near the end as it has its room, and nearer its
 * own class than the other. A loop has one class at both ends, so a count has the half of it at its own end.
 * Where no place has the room, as by a line that leaves a class between two others, it takes the nearest with
 * the least room, and where there is none of those either, the nearest off the parts and counts.
 */
const countBox = (route: ReadonlyArray<Point>, own: Box, other: Box, size: Readonly<{ width: number; height: number }>, taken: Taken): Box | undefined => {
  const beside = route.flatMap((point, index): ReadonlyArray<Box> => {
    const before = route[index - 1] ?? point
    const length = Math.hypot(point.x - before.x, point.y - before.y)
    if (length === 0) return []
    const way = { x: (point.x - before.x) / length, y: (point.y - before.y) / length }
    const reach = COUNT.off + (size.width / 2) * Math.abs(way.y) + (size.height / 2) * Math.abs(way.x)
    return [1, -1].map((side) => ({ x: point.x + way.y * side * reach - size.width / 2, y: point.y - way.x * side * reach - size.height / 2, width: size.width, height: size.height }))
  })
  const places = own === other ? beside.slice(0, beside.length / 2) : beside.filter((box) => apart(box, own) < apart(box, other))
  // Only the lines' points by these places can be in the room of one.
  const reached = Geometry.shrink(Geometry.union(places), -COUNT.room)
  const near = taken.lines.flatMap((line) => line.filter((point) => Geometry.inside(reached, point)))
  const has = (room: number, lines: boolean) => (box: Box): boolean => {
    const around = Geometry.shrink(box, -room)
    return !taken.parts.some((part) => Geometry.overlaps(around, part)) &&
      !taken.counts.some((count) => Geometry.overlaps(Geometry.shrink(box, -COUNT.room), count)) &&
      !taken.marks.some((mark) => Geometry.overlaps(box, mark)) &&
      !(lines && near.some((point) => Geometry.inside(around, point)))
  }
  // A line too short for a count nearer its own class has the count at its end all the same.
  return places.find(has(COUNT.room, true)) ?? places.find(has(COUNT.least, true)) ?? places.find(has(COUNT.least, false)) ?? places[0] ?? beside[0]
}

// ---------------------------------------------------------------------------------------------- draw

/** The part of the model that one of the graph's nodes, edges or groups came from, where the type says. */
const partOf = (list: string | number | undefined, index: number, paths: Paths): Of | undefined =>
  (list === "nodes" ? paths.nodes : list === "edges" ? paths.edges : list === "groups" ? paths.groups : undefined)?.[index]

const remap = (of: Of, paths: Paths): Of => {
  const index = of[1]
  const to = typeof index === "number" ? partOf(of[0], index, paths) : undefined
  return to === undefined ? of : (paths.fields ?? Function.identity)([...to, ...of.slice(2)])
}

/**
 * A diagram's lines from a part back to itself, taken out of it as loops, each as the layout would draw its
 * heads. What the options say of an edge by its index follows the edges that stay, and then the loops, which
 * the drawing gets back after them.
 */
const looped = (diagram: Diagram, options: Options): Readonly<{ diagram: Diagram; options: Options; loops: ReadonlyArray<Edge> }> => {
  // A loop on a part the diagram doesn't have stays, for the layout to refuse as it refuses any line to one.
  const parts = new Set([...diagram.nodes, ...(diagram.groups ?? [])].map((part) => part.id))
  const isLoop = (edge: Edge): boolean => edge.from === edge.to && parts.has(edge.from)
  if (!diagram.edges.some(isLoop)) return { diagram, options, loops: [] }
  const indexes = (loop: boolean): ReadonlyArray<number> => diagram.edges.flatMap((edge, index) => (isLoop(edge) === loop ? [index] : []))
  const order = [...indexes(false), ...indexes(true)]
  return {
    diagram: { ...diagram, edges: diagram.edges.filter((edge) => !isLoop(edge)) },
    options: {
      ...options,
      labels: options.labels?.flatMap((label) => (order.includes(label.edge) ? [{ ...label, edge: order.indexOf(label.edge) }] : [])),
      marching: options.marching === undefined ? undefined : new Map([...options.marching].map(([edge, march]) => [order.indexOf(edge), march])),
      paths: { ...options.paths, edges: order.map((index) => remap(["edges", index], options.paths)) }
    },
    loops: diagram.edges.filter(isLoop).map(Ends.arrowed)
  }
}

const nodeOf = (id: string): string | undefined => /^node:(.+?)(?::(?:label|note|shape|detail:\d+))?$/.exec(id)?.[1]

/** A graph its layout can place: checked, with the arrangement that places it and what was taken out of it for the layout's sake. */
type Ready = Readonly<{ sound: Checked<Diagram>; ground: Flowchart.Grounded; given: Diagram; options: Options; loops: ReadonlyArray<Edge> }>

/**
 * The diagram made ready for its layout, the flow given, or the problems that keep the layout from placing it, each
 * at the part of the model it is about. Nodes with rows and the sizes a type gives are set in the flow, so the
 * layout places each box at the size it's drawn.
 */
const ready = (whole: Diagram, flow: Flow, all: Options): Result.Result<Ready, InvalidDiagram> => {
  const { diagram: given, options, loops } = looped(whole, all)
  const ground = Flowchart.grounded(given)
  const diagram = ground.diagram
  const sizes: Record<string, Readonly<{ width: number; height: number }>> = {}
  diagram.nodes.forEach((node) => {
    const own = ground.sizes[node.id] ?? options.size?.(node)
    if (own !== undefined) sizes[node.id] = own
  })
  const resolve: Label.Resolve = { icons: options.icons, math: options.math }
  // A line is as long as the counts at its two ends need, where that is more than the flow's own gap between two steps.
  // The loops come after the lines the flow runs, and their counts are by the loop.
  const isAcross = flow.direction !== "down" && flow.direction !== "up"
  const counts = (options.labels ?? []).filter((label) => label.edge < given.edges.length)
  const rankGap = Math.max(flow.rankGap ?? Layout.FLOW.rankGap, countsGap(counts, isAcross, options.measure, resolve))
  const drawn: Diagram = { ...diagram, edges: diagram.edges.map(Ends.arrowed), layout: { ...flow, sizes: { ...sizes, ...flow.sizes }, rankGap } }
  const sized = Flowchart.sized(drawn, options.measure, resolve)
  // A flow ends a line to a group at its frame, as Pele does, so the line crosses no frame and the group keeps its own direction.
  return Result.mapBoth(Arrange.checked(sized, FlowAlgorithm.algorithm), {
    // The layout refuses every loop, and the one it is handed here is refused for its part alone.
    onFailure: (failure) => InvalidDiagram.make({ problems: failure.problems.filter((problem) => problem.code !== "self-edge").map((problem) => Picture.inModel(problem, (list, index) => partOf(list, index, options.paths))) }),
    onSuccess: (sound) => ({ sound, ground, given, options, loops })
  })
}

/** The flow a graph is placed by as a flowchart's graph: its own, where its options give no arrangement. */
const flowchartOf = (graph: Diagram, options: Options): Flow | undefined => (options.arrange === undefined && graph.layout?.type === "flow" ? graph.layout : undefined)

/**
 * A graph's own layout as it is: for a type whose flow places its graph without the flowchart's preparation, and for
 * a graph whose layout isn't a flow, where its options give no arrangement.
 */
export const ownLayout = ({ diagram }: Readonly<{ diagram: Diagram }>): Algorithm.Graph => Algorithm.choose(Data.ALL, diagram.layout?.type)

/**
 * The graph placed as it is, by the arrangement its options give or its own layout, or the problems that keep it
 * from being placed. Its labels' icons are drawn as the flowchart draws them, so a line's words, and the room kept
 * for them, are what is drawn, and each node takes the size the type gives it where that is more than its own. Its
 * loops are taken out for the arrangement and put back after, each at its place among the lines.
 */
const arranged = (graph: Diagram, options: Options): Result.Result<Scene.Drawing, InvalidDiagram> => {
  const resolve: Label.Resolve = { icons: options.icons, math: options.math }
  const whole = GraphMarks.iconed(graph, options.icons)
  const lifts = options.lifts ?? []
  const loops = (options.loops ?? []).flatMap(({ at, side }): ReadonlyArray<Loops.Loop> => {
    const edge = whole.edges[at]
    return edge === undefined ? [] : [{ at, edge: { ...edge, from: lifts[at]?.from ?? edge.from, to: lifts[at]?.to ?? edge.to }, side }]
  })
  const looping = new Set(loops.map((loop) => loop.at))
  const diagram = GraphMarks.labelled(loops.length === 0 ? whole : { ...whole, edges: whole.edges.filter((_, at) => !looping.has(at)) }, options.measure, resolve)
  const own: Record<string, Size> = {}
  for (const node of diagram.nodes) {
    const size = options.size?.(node)
    if (size !== undefined) own[node.id] = size
  }
  // Each line's words as drawn, with the page's icons and formulas and on the lines they wrap onto, in its pill.
  const pills = [...diagram.edges, ...loops.map((loop) => loop.edge)].flatMap((edge) =>
    edge.label === undefined || edge.label.trim() === "" ? [] : [Layout.labelBox(edge.label, { x: 0, y: 0 }, GraphMarks.drawnSize(edge.label, options.measure, resolve, Layout.wrapOf(diagram)))]
  )
  const pill = pills.length === 0 ? undefined : { width: Math.max(...pills.map((each) => each.width)), height: Math.max(...pills.map((each) => each.height)) }
  const algorithm = (options.arrange ?? ownLayout)({ diagram, loops, lifts: loops.length === 0 ? lifts : lifts.filter((_, at) => !looping.has(at)), pill })
  const placed = Arrange.draw(diagram, algorithm, { effort: options.effort, sizes: Arrange.cardSizes(diagram, options.sizes, own) })
  return loops.length === 0 ? placed : Result.map(placed, (drawing) => Loops.held(Loops.within(drawing, loops, options.measure, resolve), looping))
}

/**
 * The drawing as the type's picture: the marks it paints of its own over it, and each mark's `of`, and each line's
 * `joins`, in the model. A line the type ran between other parts than it is written between, as `lift` says by its
 * edge's index, joins the parts it is written between, and a screen reader calls it by their words, where
 * GraphMarks called it by the parts it's drawn to.
 */
const pictured = (drawing: Scene.Drawing, options: Options, lift: (at: number) => Flowchart.Framed | undefined): Picture.Picture => {
  const liftOf = (mark: MarkType): Flowchart.Framed | undefined => (mark.role === "line" && mark.of[0] === "edges" && typeof mark.of[1] === "number" ? lift(mark.of[1]) : undefined)
  const named = drawing.scene.marks.map((mark) => {
    const ends = liftOf(mark)
    const edge = drawing.diagram.edges[Number(mark.of[1])]
    return ends === undefined || edge === undefined || (ends.from === undefined && ends.to === undefined) ? mark : { ...mark, name: GraphMarks.lineName(drawing.diagram, edge, { from: ends.from ?? edge.from, to: ends.to ?? edge.to }) }
  })
  const base = Scene.picture({ ...drawing, scene: { ...drawing.scene, marks: named } })
  const painted = options.paint === undefined ? base : options.paint(base)
  const groups = drawing.diagram.groups ?? []
  const joined = (mark: MarkType, joins: ReadonlyArray<Of>): ReadonlyArray<Of> => {
    const ends = liftOf(mark)
    return joins.map((end, index) => {
      const group = index === 0 ? ends?.from : index === 1 ? ends?.to : undefined
      const at = group === undefined ? -1 : groups.findIndex((each) => each.id === group)
      return remap(at < 0 ? end : ["groups", at], options.paths)
    })
  }
  return { ...painted, marks: painted.marks.map((mark) => ({ ...mark, of: remap(mark.of, options.paths), ...(mark.joins === undefined ? {} : { joins: joined(mark, mark.joins) }) })) }
}

/**
 * The diagram placed and drawn, with the marks its type adds, or the problems that keep it from being placed. Its
 * labels' icons are drawn as the flowchart draws them (`GraphMarks.iconed`), so a label of an icon the page gives
 * no drawing for is no label: no words, and no room for them.
 */
export const draw = ({ diagram: graph, options: all }: Readonly<{ diagram: Diagram; options: Options }>): Result.Result<Picture.Picture, InvalidDiagram> => {
  const flow = flowchartOf(graph, all)
  if (flow === undefined) return Result.map(arranged(graph, all), (drawing) => pictured(GraphMarks.remarked(drawing, all.measure, { icons: all.icons, math: all.math }), all, (at) => all.lifts?.[at]))
  return Result.map(ready(GraphMarks.iconed(graph, all.icons), flow, all), ({ sound, ground, given, options, loops }) => {
    const diagram = ground.diagram
    const measure = options.measure
    const resolve: Label.Resolve = { icons: options.icons, math: options.math }
    const resolving = options.icons !== undefined || options.math !== undefined
    const laid = Arrange.drawChecked(sound, FlowAlgorithm.algorithm, { effort: options.effort, sizes: Arrange.cardSizes(diagram, options.sizes), meets: ground.meets })
    const scene = Flowchart.onward(laid, ground)
    // The marks are made again for labels with the page's icons and formulas, as the flowchart does, and for a line drawn on.
    const drawing = Loops.after(Flowchart.shown(resolving || scene !== laid.scene ? { ...laid, scene: { ...scene, marks: GraphMarks.marksOf(laid.diagram, scene, measure, resolve) } } : laid, given), loops, measure, resolve)
    // A line cut at a frame joins the group the frame is, as `grounded` names it for it.
    const base = pictured(drawing, options, (at) => ground.cuts.get(at))
    const boxes = new Map(drawing.scene.nodes.map((node) => [node.id, node.box]))
    const marks: Array<MarkType> = []
    base.marks.forEach((mark) => {
      const owner = nodeOf(mark.id)
      if (owner !== undefined && options.figures?.has(owner) === true) {
        const box = boxes.get(owner)
        if (mark.id === `node:${owner}`) {
          const { card: _card, ...rest } = mark
          marks.push({ ...rest, fill: "none", stroke: "none" })
          return
        }
        if (mark.role === "node-label" && box !== undefined && mark.shape.type === "text") {
          marks.push({ ...mark, shape: { ...mark.shape, y: box.y + box.height - mark.shape.height - 2 } })
          return
        }
      }
      const small = mark.role === "node" && mark.press === true && (Mark.bounds(mark).width < Picture.TARGET || Mark.bounds(mark).height < Picture.TARGET)
      if (small) {
        const { press: _press, card: _card, ...rest } = mark
        marks.push(rest)
      } else marks.push(mark)
    })
    diagram.nodes.forEach((node, index) => {
      const box = boxes.get(node.id)
      const drawn = options.over?.get(node.id)
      if (box === undefined || drawn === undefined) return
      const at = marks.findIndex((mark) => mark.id === `node:${node.id}`)
      const words = marks.find((mark) => mark.id === `node:${node.id}:label`)
      marks.splice(at + 1, 0, ...drawn(box, words === undefined ? undefined : Mark.bounds(words), remap(["nodes", index], options.paths)))
    })
    const ids = GraphMarks.edgeIds(drawing.diagram.edges)
    drawing.diagram.edges.forEach((edge, index) => {
      const curves = drawing.scene.edges[index]?.curves ?? []
      const first = curves[0]
      const last = curves[curves.length - 1]
      const id = ids[index] ?? `edge:${index}`
      const of = remap(["edges", index], options.paths)
      const at = marks.findIndex((mark) => mark.id === id)
      const [line, march] = [marks[at], options.marching?.get(index)]
      if (line !== undefined && march !== undefined) marks[at] = { ...line, march }
      const extra: Array<MarkType> = []
      if (last !== undefined && Ends.isOwn(edge.ends?.end)) extra.push(...Ends.endMarks(id, "end", of, edge.ends?.end ?? "", last.end, Ends.directionAt(last)))
      const start = startOf(edge)
      if (first !== undefined && start !== undefined) extra.push(...Ends.endMarks(id, "start", of, start, first.start, Ends.directionAt(Geometry.reverse(first))))
      if (extra.length > 0) marks.splice(at === -1 ? marks.length : at + 1, 0, ...extra)
    })
    const taken: Taken = {
      lines: (options.labels ?? []).length === 0 ? [] : drawing.scene.edges.map((edge) => pointsAlong(edge.curves)),
      parts: marks.flatMap((mark) => (mark.role === "node" || mark.role === "label" ? [Mark.bounds(mark)] : [])),
      marks: marks.flatMap((mark) => (mark.role === "end" ? [Mark.bounds(mark)] : [])),
      counts: []
    }
    options.labels?.forEach(({ edge: index, start, end }) => {
      const id = ids[index] ?? `edge:${index}`
      const of = remap(["edges", index], options.paths)
      const route = pointsAlong(drawing.scene.edges[index]?.curves ?? [])
      const from = boxes.get(drawing.diagram.edges[index]?.from ?? "")
      const to = boxes.get(drawing.diagram.edges[index]?.to ?? "")
      if (from === undefined || to === undefined) return
      const place = (name: string, text: string | undefined, route: ReadonlyArray<Point>, own: Box, other: Box): void => {
        const words = countWords(text, measure, resolve)
        if (words === undefined) return
        const box = countBox(route, own, other, words, taken)
        if (box === undefined) return
        taken.counts.push(box)
        marks.push({ id: `${id}:${name}`, role: "end-label", of: [...of, name === "start-label" ? "startLabel" : "endLabel"], shape: { type: "text", ...box }, fill: "muted", words })
      }
      place("start-label", start, route, from, to)
      place("end-label", end, [...route].reverse(), to, from)
    })
    const boxesOf = marks.map((mark) => Mark.bounds(mark))
    const left = Math.min(0, ...boxesOf.map((box) => box.x))
    const top = Math.min(0, ...boxesOf.map((box) => box.y))
    const right = Math.max(base.width - left, ...boxesOf.map((box) => box.x + box.width - left))
    const bottom = Math.max(base.height - top, ...boxesOf.map((box) => box.y + box.height - top))
    const placed = left < 0 || top < 0 ? Picture.move({ ...base, marks }, -left, -top) : { ...base, marks }
    return { ...placed, width: right, height: bottom }
  })
}

/**
 * The problems that keep the graph from being drawn, each at the part of the model it is about: those its layout
 * finds, and where the graph is placed as it is, what its drawing shows, such as a line through a box, words on a
 * line or frames that touch.
 */
export const problems = ({ diagram: graph, options }: Readonly<{ diagram: Diagram; options: Options }>): ReadonlyArray<Problem> => {
  const flow = flowchartOf(graph, options)
  if (flow !== undefined) return Result.match(ready(graph, flow, options), { onFailure: (failure) => failure.problems, onSuccess: () => [] })
  return Result.match(arranged(graph, options), { onFailure: (failure) => failure.problems, onSuccess: Check.scene }).map((problem) => Picture.inModel(problem, (list, index) => partOf(list, index, options.paths)))
}

/**
 * A type of the graph family, from what it says of its model and the graph that draws it. Its check is the
 * type's own and, for a model that finds no error in, the problems that keep the layout from placing the graph.
 * So a model the check passes is drawn. A model drawn against its check comes out empty, as every type's does.
 */
export const type = <Model>(spec: Readonly<{
  name: string
  title: (model: Model) => string
  check: (model: Model) => ReadonlyArray<Problem>
  describe: (model: Model) => string
  graph: (model: Model, options: Type.Drawing | undefined) => Readonly<{ diagram: Diagram; options: Options }>
}>): Type.Type<Model> =>
  Type.make({
    name: spec.name,
    title: spec.title,
    check: (model) => {
      const own = spec.check(model)
      if (errors(own).length > 0) return own
      return [...own, ...problems(spec.graph(model, undefined))]
    },
    draw: (model, options) => {
      const graph = spec.graph(model, options)
      const sized = options?.sizes === undefined ? graph : { ...graph, options: { ...graph.options, sizes: options.sizes } }
      // The picture is under the type's title, drawn or not, as a screen reader calls the drawing: a class
      // diagram with none of its own is "Class diagram", where the graph has none. A drawn one says its type's words.
      const { title: _graph, ...drawn } = Result.match(draw(sized), {
        onFailure: () => Picture.empty(),
        onSuccess: (picture) => ({ ...picture, description: spec.describe(model) })
      })
      return { ...drawn, ...Picture.title(spec.title(model)) }
    },
    describe: spec.describe
  })

// ---------------------------------------------------------------------------------------------- direction

/** The way a diagram reads, as Mermaid says it: from the top down, bottom up, left to right or right to left. */
export type Direction = "TB" | "BT" | "LR" | "RL"

export const DIRECTIONS: ReadonlyArray<Direction> = ["TB", "BT", "LR", "RL"]

/** The way the flow layout places a diagram, or a group inside one, that reads in a direction. */
export const flowOf = (direction: Direction): "right" | "down" | "left" | "up" =>
  direction === "LR" ? "right" : direction === "RL" ? "left" : direction === "BT" ? "up" : "down"

/** Whether a direction reads across the page, so a part beside the flow sits above or below it. */
export const isAcross = (direction: Direction): boolean => direction === "LR" || direction === "RL"

export const directionWords = (direction: Direction): string =>
  direction === "LR" ? "left to right" : direction === "RL" ? "right to left" : direction === "BT" ? "bottom to top" : "top to bottom"

/** Mermaid's name for a direction, which writes both TB and TD for the top-down one. */
export const directionOf = (word: string | undefined): Direction | undefined => {
  const upper = (word ?? "").toUpperCase()
  return upper === "TD" ? "TB" : DIRECTIONS.find((direction) => direction === upper)
}

/**
 * A part's style: each class it names, in order, as the model's style classes define it, and then its own, each key
 * of a later one over an earlier one's; none where none of them sets a key. A class the model doesn't define adds
 * nothing.
 */
export const styled = (
  defs: ReadonlyArray<Readonly<{ id: string; style?: Readonly<Record<string, string>> | undefined }>>,
  classes: ReadonlyArray<string>,
  own: Readonly<Record<string, string>> | undefined
): Readonly<Record<string, string>> | undefined => {
  const merged: Record<string, string> = {}
  classes.forEach((name) => Object.assign(merged, defs.find((def) => def.id === name)?.style))
  Object.assign(merged, own)
  return Object.keys(merged).length === 0 ? undefined : merged
}

/** Keys of a style record in the order a stylesheet writes them, as `fill:#f00;stroke:#000`. */
export const styleText = (style: Readonly<Record<string, string>>): string =>
  Object.entries(style).map(([key, value]) => `${key}:${value}`).join(",")
