/**
 * How a diagram is drawn by the graph algorithm that places it: what an algorithm gives (`Placement`), the ways its
 * lines are run and their labels set, and `draw`, which makes the diagram a drawing.
 */
import { Option, Result } from "effect"
import * as Check from "../check/Check.ts"
import * as ModelCheck from "../check/ModelCheck.ts"
import type { Checked } from "../model/Checked.ts"
import * as Indexed from "../layout/Indexed.ts"
import type * as Algorithm from "../../draw/Algorithm.ts"
import type { Diagram, Size } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import type { Box, Curve, Point } from "../model/Geometry.ts"
import * as Layout from "../layout/Layout.ts"
import type { Placed } from "../layout/Layout.ts"
import type { Near as Nearby } from "../layout/Flow.ts"
import { InvalidDiagram, type Problem, errors } from "../../model/Problem.ts"
import { middle, type Picture } from "../../model/Mark.ts"
import * as FlowNear from "../layout/Near.ts"
import * as GraphMarks from "../scene/GraphMarks.ts"
import * as Scene from "../scene/Scene.ts"

/** Sizes by node id, such as the ones a page measured from its drawn cards. */
export type Sizes = Readonly<Record<string, Size>>

/** Sizes a page measured, by mark id, as `Type.At`'s `sizes` gives them. */
export type MarkSizes = Readonly<Record<string, Readonly<{ width?: number | undefined; height?: number | undefined }>>>

/**
 * The least room each node takes, by its id: `own`, grown to the size a page measured the node's card at, where
 * that is more. A page measures by mark id, and a node's card is the mark `node:` and its id.
 */
export const cardSizes = (diagram: Diagram, measured: MarkSizes | undefined, own: Sizes = {}): Sizes => {
  if (measured === undefined) return own
  const found: Record<string, Size> = { ...own }
  for (const node of diagram.nodes) {
    const size = measured[`node:${node.id}`]
    if (size === undefined) continue
    const width = Math.max(own[node.id]?.width ?? 0, size.width ?? 0)
    const height = Math.max(own[node.id]?.height ?? 0, size.height ?? 0)
    found[node.id] = { ...(width > 0 ? { width } : {}), ...(height > 0 ? { height } : {}) }
  }
  return found
}

export type Placement = Readonly<{
  width: number
  height: number
  nodes: ReadonlyArray<Scene.Node>
  frames: ReadonlyArray<Readonly<{ id: string; box: Box }>>
  headers: ReadonlyArray<Scene.Header>
  bands: ReadonlyArray<Scene.Band>
  dividers: ReadonlyArray<Scene.Divider>
  order: ReadonlyArray<Scene.Section>
  rows?: number | undefined
  rail?: Scene.Scene["rail"]
  routes: ReadonlyArray<Option.Option<ReadonlyArray<Curve>>>
  spots: ReadonlyArray<Option.Option<Point>>
  route: Option.Option<Layout.Route>
}>

export type Router = (placement: Placement, checked: Indexed.Indexed) => ReadonlyArray<ReadonlyArray<Curve>>

export type Labeler = (
  placement: Placement,
  routes: ReadonlyArray<ReadonlyArray<Curve>>,
  checked: Indexed.Indexed
) => ReadonlyArray<Option.Option<Point>>

const boxesOf = (placement: Placement): ReadonlyArray<Box> => placement.nodes.map((node) => node.box)

export const own: Router = (placement, checked) => {
  let fallback: ReadonlyArray<ReadonlyArray<Curve>> | undefined
  return placement.routes.map((route, i) =>
    Option.isSome(route) ? route.value : ((fallback ??= Layout.straightRoutes(checked, boxesOf(placement)))[i] ?? [])
  )
}

const hasLabel = (text: string | undefined): text is string => text !== undefined && text.trim() !== ""

export const midpoint: Labeler = (_, routes, checked) =>
  checked.diagram.edges.map((edge, index) =>
    hasLabel(edge.label) ? Option.some(Geometry.midpoint(routes[index] ?? [])) : Option.none()
  )

const spotted: Labeler = (placement, routes, checked) =>
  routes.map((route, i) => {
    const ownRoute = placement.routes[i]
    if (ownRoute !== undefined && Option.isSome(ownRoute) && ownRoute.value === route) return placement.spots[i] ?? Option.none()
    const edge = checked.diagram.edges[i]
    return edge !== undefined && hasLabel(edge.label) ? Option.some(Geometry.midpoint(route)) : Option.none()
  })

export const placementOf = (placed: Placed): Placement => {
  let cachedOrder: Placement["order"] | undefined
  const base: Placement = {
    width: placed.width,
    height: placed.height,
    nodes: placed.nodes.map(({ node, box }) => ({ id: node.id, box })),
    frames: placed.groups.map(({ group, box }) => ({ id: group.id, box })),
    headers: placed.headers.map(({ lane, box }) => ({ id: lane.id, label: lane.label ?? lane.id, box })),
    bands: placed.bands.map(({ band, box, header }) => ({ id: band.id, label: band.label ?? band.id, box, header })),
    dividers: placed.dividers,
    get order() {
      return (cachedOrder ??= Scene.sectionsOf(placed))
    },
    rows: placed.rows,
    get rail() {
      return placed.rail
    },
    routes: placed.edges.map((edge) => Option.some(edge.route)),
    spots: placed.edges.map((edge) => edge.label),
    route: placed.route
  }
  return base
}

/** The placement drawn as the diagram's scene and marks. */
export const finish = (
  name: string,
  placement: Placement,
  routes: ReadonlyArray<ReadonlyArray<Curve>>,
  spots: ReadonlyArray<Option.Option<Point>>,
  diagram: Diagram
): Scene.Drawing => ({ diagram, scene: sceneOf(name, placement, routes, spots, diagram) })

type Arrows = Readonly<{ curves: ReadonlyArray<Curve>; arrows: ReadonlyArray<ReadonlyArray<Point>> }>
const arrowsCache = new WeakMap<ReadonlyArray<Curve>, Partial<Record<"end" | "both" | "none", Arrows>>>()

const arrowsOf = (edge: Diagram["edges"][number], route: ReadonlyArray<Curve>): Arrows => {
  const kind = edge.arrow ?? "end"
  const cached = arrowsCache.get(route)
  const hit = cached?.[kind]
  if (hit !== undefined) return hit
  const built = Layout.withArrows(edge, route)
  arrowsCache.set(route, { ...cached, [kind]: built })
  return built
}

const makeScene = (
  name: string,
  placement: Placement,
  lists: Omit<Scene.Scene, "arrangement" | "width" | "height" | "rows" | "rail" | "order" | "marks">,
  marks: Scene.Scene["marks"]
): Scene.Scene => ({
  arrangement: name,
  width: placement.width,
  height: placement.height,
  ...lists,
  ...(placement.rows === undefined ? {} : { rows: placement.rows }),
  get rail() { return placement.rail },
  get order() { return placement.order },
  marks
})

const sceneOf = (
  name: string,
  placement: Placement,
  routes: ReadonlyArray<ReadonlyArray<Curve>>,
  spots: ReadonlyArray<Option.Option<Point>>,
  diagram: Diagram
): Scene.Scene => {
  const groups = diagram.groups ?? []
  const nodeIndex = diagram.nodes.some((n) => n.shape !== undefined) ? new Map(diagram.nodes.map((n, i) => [n.id, i])) : undefined
  const emptyBox: Box = { x: 0, y: 0, width: 0, height: 0 }
  const wrap = Layout.wrapOf(diagram)
  const endOf = (id: string) => {
    const i = nodeIndex?.get(id), node = i === undefined ? undefined : diagram.nodes[i]
    return node === undefined ? undefined : { node, box: placement.nodes[i ?? 0]?.box ?? emptyBox }
  }
  const edges = diagram.edges.map((edge, index): Scene.Edge => {
    let route = routes[index] ?? []
    if (nodeIndex !== undefined && route.length > 0) route = Layout.toOutlines(route, endOf(edge.from), endOf(edge.to))
    const { curves, arrows } = arrowsOf(edge, route)
    const spot = spots[index], label = edge.label
    return {
      from: edge.from,
      to: edge.to,
      curves,
      arrows,
      ...(hasLabel(label) && spot !== undefined && Option.isSome(spot) ? { label: Layout.labelBox(label, spot.value, Layout.labelSize(diagram.layout, index) ?? Layout.wrappedSize(label, wrap)) } : {})
    }
  })
  const groupById = placement.frames.length > 0 ? new Map(groups.map((g) => [g.id, g])) : undefined
  const frames: ReadonlyArray<Scene.Frame> = placement.frames.map((frame) => {
    const group = groupById?.get(frame.id)
    const label = group === undefined ? Option.none() : Layout.frameLabelBox(frame.box, group)
    return Option.match(label, { onNone: () => frame, onSome: (box) => ({ ...frame, label: box }) })
  })
  const routeValue = Option.match(placement.route, {
    onNone: () => undefined,
    onSome: (route) => ({
      legs: route.legs,
      marks: route.markers.map((m) => ({ label: m.label, first: m.first, last: m.last, node: m.node, box: Layout.markerBox(m.label, m.at) }))
    })
  })
  const lists: Omit<Scene.Scene, "arrangement" | "width" | "height" | "rows" | "rail" | "order" | "marks"> = {
    nodes: placement.nodes, edges, frames, headers: placement.headers, bands: placement.bands, dividers: placement.dividers,
    ...(routeValue === undefined ? {} : { route: routeValue })
  }
  return makeScene(name, placement, lists, GraphMarks.marksOf(diagram, lists))
}

export type Options = Readonly<{
  /** The least size each box takes, such as the height a page measured its card at. A box is drawn at the larger of this and its own. */
  sizes?: Sizes | undefined
  /**
   * The drawing before this one, such as the one on screen before an edit, as `near` reads its picture. Of the
   * orders with the fewest crossings, a flow keeps the one nearest it, so an edit moves what it must and a diagram
   * written in another order isn't mirrored. Without it, the drawing is the diagram's alone.
   */
  near?: Near | undefined
  /** How much work a flow may do to find an order that crosses few lines, as `Limits`' `effort` says. Without it, the flow's own. */
  effort?: number | undefined
  /** Which ends of the lines meet a group's frame, line by line, as `Algorithm.Placing` says. */
  meets?: Algorithm.Placing["meets"]
}>

/** A drawing before, as a layout reads it for the diagram drawn near it: what `near` makes of a picture. */
export type Near = (diagram: Diagram) => Nearby

// NOTE: each picture keeps the `near` made for it, so a page that asks for it each time it draws, as
// `Flowchart.near(model.before)`, gets the same one back, and can tell by reference that it draws near what it did.
// No caller can tell a kept `near` from one made fresh by what it reads: it reads the picture as one made for a copy
// of it does.
const nears = new WeakMap<Picture, Near>()

/**
 * A picture drawn before, as Options' `near` takes it. For each of a diagram's nodes, groups and lines, found by the
 * ids their marks take, it reads where the mark of the node and of the group's frame has its middle, and the points
 * the line's mark runs through. It's made here and not in `drawChecked`, so a page that never draws near loads none
 * of it. The same picture gives the same `near`.
 */
export const near = (picture: Picture): Near => {
  const known = nears.get(picture)
  if (known !== undefined) return known
  const marks = new Map(picture.marks.map((mark) => [mark.id, mark]))
  const at = (id: string): Point | undefined => {
    const mark = marks.get(id)
    return mark === undefined ? undefined : middle(mark)
  }
  const made: Near = (diagram) =>
    FlowNear.of({
      nodes: diagram.nodes.map((node) => at(`node:${node.id}`)),
      groups: (diagram.groups ?? []).map((group) => at(`frame:${group.id}`)),
      lines: GraphMarks.edgeIds(diagram.edges).map((id) => {
        const shape = marks.get(id)?.shape
        return shape?.type !== "path" ? undefined : shape.segments.flatMap((segment) => (segment[0] === "Z" ? [] : segment[0] === "C" ? [{ x: segment[5], y: segment[6] }] : [{ x: segment[1], y: segment[2] }]))
      })
    })
  nears.set(picture, made)
  return made
}

/**
 * What keeps the algorithm from placing the diagram: its own check, or, where it has none, the checks of the layout
 * the diagram names, when that is the algorithm's.
 */
export const arrangeProblems = (algorithm: Algorithm.Graph, diagram: Diagram): ReadonlyArray<Problem> => {
  if (algorithm.check !== undefined) return algorithm.check(diagram)
  const layout = diagram.layout ?? Layout.DEFAULT
  return layout.type === algorithm.name ? Check.layout(diagram, layout) : []
}

/** The diagram checked for the algorithm that is to place it, or the problems that keep it from being placed. */
export const checked = (diagram: Diagram, algorithm: Algorithm.Graph): Result.Result<Checked<Diagram>, InvalidDiagram> =>
  Result.flatMap(ModelCheck.diagram(diagram), (sound) => {
    const failed = errors(arrangeProblems(algorithm, diagram))
    return failed.length > 0 ? Result.fail(InvalidDiagram.make({ problems: failed })) : Result.succeed(sound)
  })

/**
 * The diagram drawn: checked, placed by the algorithm given, its lines run and its labels set, with every box at
 * the size it's drawn. Fails with the problems that keep it from being drawn.
 */
export const draw = (diagram: Diagram, algorithm: Algorithm.Graph, options: Options = {}): Result.Result<Scene.Drawing, InvalidDiagram> =>
  Result.map(checked(diagram, algorithm), (sound) => drawChecked(sound, algorithm, options))

/**
 * A checked diagram drawn, which can't fail. The flowchart's own check or `checked` gave the `Checked` value,
 * or `Type.trusted` for a diagram from `Diagram.make` that the build checks, and placing a checked diagram
 * can't fail, so a page that draws a diagram written in the program gets a drawing, never a problem list its
 * reader can do nothing about. What the drawing itself shows, such as two boxes on each other, is what
 * `effect-diagram check` finds at build, and the type checker and the lint rule find sooner. It loads no check.
 */
export const drawChecked = (diagram: Checked<Diagram>, algorithm: Algorithm.Graph, options: Options = {}): Scene.Drawing => {
  const checked = Indexed.of(diagram)
  const placement = algorithm.place(checked, { sizes: options.sizes ?? {}, near: options.near?.(diagram), effort: options.effort, meets: options.meets })
  const routes = (algorithm.route ?? own)(placement, checked)
  const spots = spotted(placement, routes, checked)
  return finish(algorithm.name, placement, routes, spots, diagram)
}

/** Where the algorithm puts each box, frame and head of a checked diagram, with no line run where it can place without. */
export const placing = (diagram: Checked<Diagram>, algorithm: Algorithm.Graph, options: Options = {}): Placement =>
  algorithm.place(Indexed.of(diagram), { sizes: options.sizes ?? {}, near: options.near?.(diagram), effort: options.effort, meets: options.meets, lines: false })

/**
 * A checked diagram placed and no more, as a drag's probe reads it: each group's frame and each node's card where
 * its drawing puts them, by the drawing's ids and shapes, with no line run, where the algorithm can place without,
 * and no words set. It can't fail, as `drawChecked` can't.
 */
export const placeChecked = (diagram: Checked<Diagram>, algorithm: Algorithm.Graph, options: Options = {}): Scene.Drawing => {
  const placement = placing(diagram, algorithm, options)
  const lists = {
    nodes: placement.nodes,
    edges: [],
    frames: placement.frames,
    headers: placement.headers,
    bands: placement.bands,
    dividers: placement.dividers
  }
  return { diagram, scene: makeScene(algorithm.name, placement, lists, GraphMarks.cardsOf(diagram, lists)) }
}
