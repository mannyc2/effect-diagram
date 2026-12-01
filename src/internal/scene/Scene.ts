import { Option } from "effect"
import type { Diagram } from "../../model/Diagram.ts"
import * as GraphMarks from "./GraphMarks.ts"
import * as Layout from "../layout/Layout.ts"
import type * as MarkTypes from "../../model/Mark.ts"
import * as Picture from "../../picture/Picture.ts"
import type { Placed } from "../layout/Layout.ts"
import type { Rail } from "../layout/Rail.ts"

// A scene is plain data: every box, line, label, frame and mark at the place and size it's drawn, what the checks
// and every view read. Its numbers are pixels.

export type Point = Readonly<{ x: number; y: number }>

export type Box = Readonly<{ x: number; y: number; width: number; height: number }>

/** A cubic Bézier curve, the piece every line is drawn from. */
export type Curve = Readonly<{ start: Point; c1: Point; c2: Point; end: Point }>

export type Node = Readonly<{
  id: string
  /** The box at the size it's drawn. */
  box: Box
}>

export type Edge = Readonly<{
  from: string
  to: string
  /** The line as drawn, ending where its arrowheads start. */
  curves: ReadonlyArray<Curve>
  /** Each arrowhead as the corners of a triangle. */
  arrows: ReadonlyArray<ReadonlyArray<Point>>
  /** The label's box at the size it's drawn. */
  label?: Box | undefined
}>

export type Frame = Readonly<{
  id: string
  box: Box
  /** Where the frame's label is written. */
  label?: Box | undefined
}>

export type Header = Readonly<{ id: string; label: string; box: Box }>

/** One of the diagram's bands, drawn as a row across the columns. */
export type Band = Readonly<{
  id: string
  label: string
  /** The row the band takes across the drawing, its label's cell included. */
  box: Box
  /** The cell its label is written in, on the left. */
  header: Box
}>

export type Divider = Readonly<{ x: number; top: number; bottom: number }>

export type Mark = Readonly<{
  /** The step's number, or a range such as 1–3 for steps in a row at one box. */
  label: string
  first: number
  last: number
  node: string
  box: Box
}>

/** The steps drawn as a route: a line through each step's box, numbered where it reaches it. */
export type Route = Readonly<{
  /** The line from each mark to the next. */
  legs: ReadonlyArray<ReadonlyArray<Curve>>
  marks: ReadonlyArray<Mark>
}>

/** A run of nodes a narrow screen stacks together, under its label. */
export type Section = Readonly<{
  /** What the section is, such as its lane's label. */
  label?: string | undefined
  /** The node ids in the order a reader takes them. */
  nodes: ReadonlyArray<string>
}>

/** Every box, line, label, frame and mark at the place and size it's drawn: what the checks and every view read. */
export type Scene = Readonly<{
  /** The name of what placed it, such as columns, along or pin. */
  arrangement: string
  width: number
  height: number
  /** In the order of the diagram's nodes. */
  nodes: ReadonlyArray<Node>
  /** In the order of the diagram's edges. */
  edges: ReadonlyArray<Edge>
  frames: ReadonlyArray<Frame>
  headers: ReadonlyArray<Header>
  bands: ReadonlyArray<Band>
  dividers: ReadonlyArray<Divider>
  route?: Route | undefined
  /** How many rows a flow that wraps takes. */
  rows?: number | undefined
  rail?: Rail | undefined
  /** The node ids in reading order, in the sections a narrow screen stacks them in. */
  order: ReadonlyArray<Section>
  /** Everything drawn, as marks in paint order: what both presenters and the blend read. The lists above are views of it. */
  marks: ReadonlyArray<MarkTypes.Mark>
}>

/** A diagram and the scene it was drawn as. */
export type Drawing = Readonly<{ diagram: Diagram; scene: Scene }>

export const lit = (scene: Scene): ReadonlySet<string> => new Set((scene.route?.marks ?? []).map((mark) => mark.node))

/**
 * Each of the drawing's steps as the parts of the model it is about, by the paths its marks carry: the nodes it
 * names, and where the drawing has a route, the run of steps at one box it is in, whose mark and the leg into it
 * GraphMarks numbers by the run. Steps in a row at one box share a run where the drawing gives them one mark.
 */
export const steps = ({ diagram, scene }: Drawing): ReadonlyArray<ReadonlyArray<MarkTypes.Of>> =>
  (diagram.steps ?? []).map((step, index) => [
    ...step.nodes.map((id): MarkTypes.Of => ["nodes", diagram.nodes.findIndex((node) => node.id === id)]),
    ...(scene.route?.marks ?? []).flatMap((mark, run): ReadonlyArray<MarkTypes.Of> => (mark.first <= index + 1 && index + 1 <= mark.last ? [["steps", run]] : []))
  ])

const idsOf = (placed: Placed, indices: ReadonlyArray<number>): ReadonlyArray<string> =>
  indices.flatMap((index) => Option.toArray(Option.fromUndefinedOr(placed.nodes[index]?.node.id)))

/** The sections of a placed drawing, by node id. */
export const sectionsOf = (placed: Placed): ReadonlyArray<Section> =>
  placed.order.map((section) => ({
    ...(section.label === undefined ? {} : { label: section.label }),
    nodes: idsOf(placed, section.nodes)
  }))

/** A scene built without its marks, given them from its own lists. */
export const withMarks = (diagram: Diagram, scene: Omit<Scene, "marks">): Scene => ({
  ...scene,
  marks: GraphMarks.marksOf(diagram, scene)
})

/** The drawing as a picture: its marks at its size, under the diagram's title. */
export const picture = (drawing: Drawing): MarkTypes.Picture => ({
  title: drawing.diagram.title,
  width: drawing.scene.width,
  height: drawing.scene.height,
  marks: drawing.scene.marks
})

/** Two drawings' scenes part of the way from one to the other, mark by mark: a tween's frame. */
export const lerp = (a: MarkTypes.Picture, b: MarkTypes.Picture, t: number): MarkTypes.Picture => Picture.lerp(a, b, t)

/** Pictures blended by weight, mark by mark, as a drag's preview between states shows them. */
export const blend = (pictures: ReadonlyArray<MarkTypes.Picture>, weights: ReadonlyArray<number>): MarkTypes.Picture =>
  Picture.blend(pictures, weights)

/** The scene a placement draws, without its marks: all Check.scene reads, so its redraws skip them. */
export const unmarked = (placed: Placed): Omit<Scene, "marks"> => ({
  arrangement: placed.arrangement,
  width: placed.width,
  height: placed.height,
  nodes: placed.nodes.map(({ node, box }) => ({ id: node.id, box })),
  edges: placed.edges.map(({ edge, index, curves, arrows, label }) => ({
    from: edge.from,
    to: edge.to,
    curves,
    arrows,
    ...(Option.isSome(label) && edge.label !== undefined
      ? { label: Layout.labelBox(edge.label, label.value, Layout.labelSize(placed.diagram.layout, index) ?? Layout.wrappedSize(edge.label, Layout.wrapOf(placed.diagram))) }
      : {})
  })),
  frames: placed.groups.map(({ group, box }) => ({
    id: group.id,
    box,
    ...Option.match(Layout.frameLabelBox(box, group), { onNone: () => ({}), onSome: (label) => ({ label }) })
  })),
  headers: placed.headers.map(({ lane, box }) => ({ id: lane.id, label: lane.label ?? lane.id, box })),
  bands: placed.bands.map(({ band, box, header }) => ({ id: band.id, label: band.label ?? band.id, box, header })),
  dividers: placed.dividers,
  ...Option.match(placed.route, {
    onNone: () => ({}),
    onSome: (route) => ({
      route: {
        legs: route.legs,
        marks: route.markers.map((marker) => ({
          label: marker.label,
          first: marker.first,
          last: marker.last,
          node: marker.node,
          box: Layout.markerBox(marker.label, marker.at)
        }))
      }
    })
  }),
  ...(placed.rows === undefined ? {} : { rows: placed.rows }),
  ...(placed.rail === undefined ? {} : { rail: placed.rail }),
  order: sectionsOf(placed)
})
