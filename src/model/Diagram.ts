/**
 * A diagram as data: its types, and `make`, which types every id. The types are the Schemas' in
 * `DiagramSchema.ts`, taken as types only, so a page that draws a diagram loads none of the Schemas and their
 * descriptions (MAP.md's rule 3). Whatever decodes a diagram imports `DiagramSchema.ts`.
 */
import type * as S from "../internal/model/DiagramSchema.ts"

/**
 * A word the page's CSS and node view can match, such as person or money, as a kind is named by.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ClassName = typeof S.ClassName.Type
/**
 * A node's width and height in CSS pixels, either of which can be left out.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Size = S.Size
/**
 * Where a pinned layout puts a node's center, in pixels from the drawing's left and top edges.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Pin = S.Pin
/**
 * Inline CSS for one part, by property, kept to what the allow-list passes: fill, stroke, colour, widths and dashes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Style = S.Style
/**
 * One line inside a node, such as a class's member or an entity's attribute, as its cells in order.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type NodeRow = S.NodeRow
/**
 * A node of the diagram: its id and label, the lane, band and group it sits in, its outline and rows, and an icon, an
 * image or a link.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node = S.Node
/**
 * How a line is drawn: solid, dashed or dotted, thick, or invisible, which places its ends but draws nothing.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Line = S.Line
/**
 * Which ends of a line carry an arrowhead: the end at `to`, as when left out, neither, or both.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Arrow = S.Arrow
/**
 * What an end of a line is drawn as: a head, nothing, a cross or circle, a class's triangle or diamond, or a
 * relation's count.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type End = S.End
/**
 * A line from one node or group to another, with its words, its source, its kind and how it's drawn.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Edge = S.Edge
/**
 * One of the lanes or bands a diagram's nodes sit in, by its id, with the label written over its lane or beside its
 * band.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lane = S.Lane
/**
 * The layout that puts each node's center at the point it gives, by the node's id.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Pinned = S.Pinned
/**
 * Where a columns layout puts its rows: from the top, or each column's nodes in the middle of the drawing.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Align = S.Align
/**
 * The layout that draws each lane as a column with its nodes in rows, and each band as a row across the columns.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Columns = S.Columns
/**
 * The way a flow reads: right, down, left or up.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = S.Direction
/**
 * How the lines bend: curved, square at one of three places from one step to the next, or straight.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lines = S.Lines
/**
 * The layout that places each node from its edges, in steps that read one way, with lanes as bands along it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Flow = S.Flow
/**
 * What an along layout puts the nodes on: a row, a column or a ring.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Track = S.Track
/**
 * The layout that puts the nodes along a row, a column or a ring, lane by lane, in the order they're written.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Along = S.Along
/**
 * How the drawing places the diagram's nodes: pinned, in columns, by flow or along a track.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Layout = S.Layout
/**
 * A frame drawn around the nodes and groups that name it in their group, which can be drawn collapsed as one box.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Group = S.Group
/**
 * A kind of node, line or group, said once so the legend can tell a reader what it means.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = S.Kind
/**
 * One step of a walk through the diagram, the nodes it's about and what happens, or one stop of a route.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Step = S.Step
/**
 * Whether every edge and step must name its source: required draws a node with none as dashed.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Sources = S.Sources
export type Diagram = S.Diagram

/** The mark `make` puts on a diagram, the type checker's alone: a private field, which a spread copies no more than a check. */
declare class MadeMark {
  private readonly _made: true
}

/**
 * A diagram `make` wrote: the type checker held each of its ids to its nodes, and `effect-diagram check` holds
 * it to the rest at build, so a board draws it with no check. A diagram a reader or a person gave is a plain
 * `Diagram`, which the flowchart's `checked` checks before a board will take it, and so is one spread from a
 * made diagram with parts changed, since the changes went through no `make`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Made = Diagram & MadeMark

export type NodeSpec<Lid extends string, Gid extends string, Kid extends string = string, Bid extends string = never> = Omit<
  Node,
  "id" | "group" | "kind" | "lane" | "through" | "band"
> & Readonly<{
  group?: Gid
  kind?: Kid
  lane?: Lid
  through?: Lid
  band?: Bid
}>

export type GroupSpec<Gid extends string, Kid extends string = string, Lid extends string = string> = Omit<Group, "id" | "group" | "kind" | "lane"> & Readonly<{
  group?: Gid
  kind?: Kid
  lane?: Lid
}>

export type LaneSpec = Omit<Lane, "id">

export type EdgeSpec<Id extends string, Kid extends string = string> = Omit<Edge, "from" | "to" | "kind"> & Readonly<{
  from: Id
  to: Id
  kind?: Kid
}>

export type KindSpec = Omit<Kind, "id">

export type StepSpec<Id extends string, Lid extends string = string> = Omit<Step, "nodes" | "lane"> & Readonly<{
  nodes: ReadonlyArray<Id>
  lane?: Lid
}>

type SizesSpec<Id extends string> = { readonly [K in Id]?: Size }

export type PinnedSpec<Id extends string> = Omit<Pinned, "at" | "sizes"> & Readonly<{
  at: { readonly [K in Id]: Pin }
  sizes?: SizesSpec<Id>
}>

export type ColumnsSpec<Id extends string, Lid extends string> = Omit<Columns, "widths" | "rows" | "sizes"> & Readonly<{
  widths?: { readonly [K in Lid]?: number }
  rows?: { readonly [K in Id]?: number }
  sizes?: SizesSpec<Id>
}>

export type FlowSpec<Id extends string> = Omit<Flow, "sizes"> & Readonly<{ sizes?: SizesSpec<Id> }>

export type AlongSpec<Id extends string> = Omit<Along, "hub" | "sizes"> & Readonly<{ hub?: Id; sizes?: SizesSpec<Id> }>

export type LayoutSpec<Id extends string, Lid extends string> = PinnedSpec<Id> | ColumnsSpec<Id, Lid> | FlowSpec<Id> | AlongSpec<Id>

/** A route's step, which is about one node. */
export type RouteStepSpec<Id extends string, Lid extends string = string> = Omit<StepSpec<Id, Lid>, "nodes"> & Readonly<{
  nodes: readonly [Id]
}>

/** Steps to walk, or with `route: true` a route through one node a step, which needs a step at least. */
export type RoutedSpec<Id extends string, Lid extends string> =
  | Readonly<{ route?: false; steps?: ReadonlyArray<StepSpec<Id, Lid>> }>
  | Readonly<{ route: true; steps: readonly [RouteStepSpec<Id, Lid>, ...ReadonlyArray<RouteStepSpec<Id, Lid>>] }>

/**
 * The layouts a diagram can take: a columns layout only where there are lanes to be its columns, and with bands
 * only a columns layout, the one that draws them, given outright.
 */
export type LaidSpec<Id extends string, Lid extends string, Bid extends string> = [Bid] extends [never]
  ? Readonly<{ layout?: [Lid] extends [never] ? Exclude<LayoutSpec<Id, Lid>, Readonly<{ type: "columns" }>> : LayoutSpec<Id, Lid> }>
  : Readonly<{ layout: ColumnsSpec<Id, Lid> & Readonly<{ type: "columns" }> }>

/**
 * What `make` takes. Its types say what they can of what `Check` would find: every id names a node, lane,
 * group, band or kind the diagram has; a pinned layout pins every node; a group doesn't sit inside itself; a
 * columns layout has lanes, and bands have a columns layout; a route has steps, each about one node.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string, Lid extends string, Gid extends string, Kid extends string, Bid extends string = never> = Readonly<{
  title: string
  kinds?: { readonly [K in Kid]: KindSpec }
  lanes?: { readonly [K in Lid]: LaneSpec }
  bands?: { readonly [K in Bid]: LaneSpec }
  groups?: { readonly [K in Gid]: GroupSpec<NoInfer<Exclude<Gid, K>>, NoInfer<Kid>, NoInfer<Lid>> }
  nodes: { readonly [K in Id]: NodeSpec<NoInfer<Lid>, NoInfer<Gid>, NoInfer<Kid>, NoInfer<Bid>> }
  edges?: ReadonlyArray<EdgeSpec<NoInfer<Id>, NoInfer<Kid>>>
  sources?: Sources
}> & LaidSpec<NoInfer<Id>, NoInfer<Lid>, NoInfer<Bid>> & RoutedSpec<NoInfer<Id>, NoInfer<Lid>>

const entries = <K extends string, V>(record: { readonly [P in K]: V }): ReadonlyArray<readonly [string, V]> => Object.entries<V>(record)

const compact = <V>(record: { readonly [key: string]: V | undefined }): Readonly<Record<string, V>> =>
  Object.fromEntries(Object.entries(record).flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const])))

const sized = (sizes: { readonly [key: string]: Size | undefined } | undefined) => (sizes === undefined ? {} : { sizes: compact(sizes) })

const layoutOf = (spec: LayoutSpec<string, string>): Layout => {
  if (spec.type === "pinned") {
    const { sizes, ...rest } = spec
    return { ...rest, ...sized(sizes) }
  }
  if (spec.type === "columns") {
    const { sizes, widths, rows, ...rest } = spec
    return {
      ...rest,
      ...sized(sizes),
      ...(widths === undefined ? {} : { widths: compact(widths) }),
      ...(rows === undefined ? {} : { rows: compact(rows) })
    }
  }
  if (spec.type === "flow") {
    const { sizes, ...rest } = spec
    return { ...rest, ...sized(sizes) }
  }
  const { sizes, ...rest } = spec
  return { ...rest, ...sized(sizes) }
}

function markMade(_diagram: Diagram): asserts _diagram is Made {}

/**
 * A flowchart's diagram written in code, its nodes, lanes, bands, groups and kinds as records by id, so the type
 * checker holds every id the spec names to one of them. It gives the diagram as `Made`, which a board draws with
 * no check.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <
  const Id extends string,
  const Lid extends string = never,
  const Gid extends string = never,
  const Kid extends string = string,
  const Bid extends string = never
>(
  spec: Spec<Id, Lid, Gid, Kid, Bid>
): Made => {
  const diagram: Diagram = {
    title: spec.title,
    nodes: entries(spec.nodes).map(([id, node]) => ({ id, ...node })),
    edges: spec.edges ?? [],
    ...(spec.groups === undefined ? {} : { groups: entries<Gid, GroupSpec<string, Kid>>(spec.groups).map(([id, group]) => ({ id, ...group })) }),
    ...(spec.lanes === undefined ? {} : { lanes: entries(spec.lanes).map(([id, lane]) => ({ id, ...lane })) }),
    ...(spec.bands === undefined ? {} : { bands: entries(spec.bands).map(([id, band]) => ({ id, ...band })) }),
    ...(spec.kinds === undefined ? {} : { kinds: entries(spec.kinds).map(([id, kind]) => ({ id, ...kind })) }),
    ...(spec.steps === undefined ? {} : { steps: spec.steps }),
    ...(spec.route === undefined ? {} : { route: spec.route }),
    ...(spec.sources === undefined ? {} : { sources: spec.sources }),
    ...(spec.layout === undefined ? {} : { layout: layoutOf(spec.layout) })
  }
  markMade(diagram)
  return diagram
}

/**
 * The ids of the groups with something in them: each group a node or a group sits in. A group with nothing in it
 * sits in its own lane, where it names one, and any other in the lanes of what it holds.
 */
export const holders = (diagram: Diagram): ReadonlySet<string | undefined> =>
  new Set([...diagram.nodes.map((node) => node.group), ...(diagram.groups ?? []).map((group) => group.group)])
