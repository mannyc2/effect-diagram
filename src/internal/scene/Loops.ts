/**
 * A line from a part back to itself. No layout runs one: a type takes its loops out of the diagram before its
 * layout places it, and puts each back here after, as one more line of the scene. A loop is then a line like
 * any other, so its marks, the marks at its ends and its words are drawn by what draws every line's. The
 * diagrams drawn as graphs, such as the class and state diagrams, put theirs after their other lines; the
 * flowchart and the block diagram put each at its own place among them, so it keeps the index its edge has.
 */
import type { Edge, Node, Size } from "../../model/Diagram.ts"
import * as Geometry from "../model/Geometry.ts"
import * as Mark from "../../model/Mark.ts"
import type { Box, Point } from "../../model/Mark.ts"
import * as Ends from "../picture/Ends.ts"
import type * as Label from "../../text/Label.ts"
import type * as Measure from "../text/Measure.ts"
import * as Layout from "../layout/Layout.ts"
import * as GraphMarks from "./GraphMarks.ts"
import type * as Scene from "./Scene.ts"

/** The length of a loop's straight leg under a mark of the relation's own: the longest, a crow's foot with its ring, is 27.5. */
export const LEG = 28

/**
 * The side of its part a loop is drawn on. The graphs draw theirs on top; a flowchart draws its on the side no
 * line of its flow runs to, the bottom where the flow reads across and the right where it reads down, as Mermaid
 * does, and a block diagram on the bottom.
 */
export type Side = "top" | "right" | "bottom"

/** Where a side's loop starts and the ways it runs: along the side from that start, and out of the part. */
const sideOf = (box: Box, side: Side): Readonly<{ length: number; corner: Point; along: Point; out: Point }> => {
  const right = box.x + box.width
  if (side === "right") return { length: box.height, corner: { x: right, y: box.y }, along: { x: 0, y: 1 }, out: { x: 1, y: 0 } }
  return { length: box.width, corner: { x: right, y: side === "top" ? box.y : box.y + box.height }, along: { x: -1, y: 0 }, out: { x: 0, y: side === "top" ? -1 : 1 } }
}

/** How far out of its part a loop rises: farther over a leg under a mark of the relation's own. */
const riseOf = (edge: Edge): Readonly<{ leg: number; rise: number }> => {
  const leg = Ends.isOwn(edge.ends?.start) || Ends.isOwn(edge.ends?.end) ? LEG : 0
  return { leg, rise: leg + 22 }
}

/** Where a loop's words go: on top, up and right from a corner by the loop's top, and on the other sides past the loop. */
const wordsAt = (box: Box, side: Side, rise: number, start: Point, span: number, words: Box): Point => {
  const right = box.x + box.width
  if (side === "top") return { x: right - 8, y: box.y - rise + 10 - words.height }
  if (side === "bottom") return { x: right - 8, y: box.y + box.height + rise - 10 }
  return { x: right + rise - 2, y: start.y + span / 2 - words.height / 2 }
}

/**
 * A line from a part back to itself as the scene holds a line: a loop on a side of the part, by its corner, with
 * its words beside it. The layout runs a line between two parts, so it is given none of these.
 */
const line = (edge: Edge, part: Readonly<{ node: Node | undefined; box: Box }>, room: Size | undefined, side: Side): Scene.Edge => {
  const { node, box } = part
  const { leg, rise } = riseOf(edge)
  const { length, corner, along, out } = sideOf(box, side)
  // The loop's two ends are 24 apart by the side's corner, and closer on a part too narrow for that.
  const span = Math.min(24, length / 2)
  const inset = Math.min(10, (length - span) / 2)
  const b: Point = { x: corner.x + along.x * inset, y: corner.y + along.y * inset }
  const a: Point = { x: b.x + along.x * span, y: b.y + along.y * span }
  // Over a leg the loop turns straight out of it, and with none it leans out from the part.
  const lean = leg === 0 ? span / 3 : 0
  const over = {
    start: { x: b.x + out.x * leg, y: b.y + out.y * leg },
    c1: { x: b.x + out.x * rise - along.x * lean, y: b.y + out.y * rise - along.y * lean },
    c2: { x: a.x + out.x * rise + along.x * lean, y: a.y + out.y * rise + along.y * lean },
    end: { x: a.x + out.x * leg, y: a.y + out.y * leg }
  }
  const flat = leg === 0 ? [over] : [Geometry.straight(b, over.start), over, Geometry.straight(over.end, a)]
  // The loop is finished as the layout finishes a line: each end on the outline drawn in the part's box, and the line cut at a head.
  const on = node === undefined ? undefined : { node, box }
  const words = edge.label === undefined || edge.label.trim() === "" ? undefined : Layout.labelBox(edge.label, { x: 0, y: 0 }, room)
  return {
    from: edge.from,
    to: edge.to,
    ...Layout.withArrows(edge, Layout.toOutlines(flat, on, on)),
    // The words grow away from the part from the loop's far side, so words on more lines stay off the part.
    ...(words === undefined ? {} : { label: { ...words, ...wordsAt(box, side, rise, b, span, words) } })
  }
}

/** The room a line's words take in a loop: for an icon or a formula of the page's, and for words that wrap. */
const roomOf = (edge: Edge, wrap: number | undefined, measure: Measure.Measure | undefined, resolve: Label.Resolve): Size | undefined =>
  edge.label === undefined ? undefined : GraphMarks.drawnSize(edge.label, measure, resolve, wrap)

/** How far a loop and its words reach out of the side they're on. */
const reach = (edge: Edge, side: Side, wrap: number | undefined, measure: Measure.Measure | undefined, resolve: Label.Resolve): number => {
  const { rise } = riseOf(edge)
  if (edge.label === undefined || edge.label.trim() === "") return rise
  const words = Layout.labelBox(edge.label, { x: 0, y: 0 }, roomOf(edge, wrap, measure, resolve))
  return side === "right" ? Math.max(rise, rise - 2 + words.width) : Math.max(rise, rise - 10 + words.height)
}

/** What a loop and its words keep clear of the part beside them, so they touch no other. */
const CLEAR = 8

/** The room a layout leaves beside a part for its loop on the side given: as far as the loop and its words reach, and clear of the part past them. */
export const room = (edge: Edge, side: Side, wrap: number | undefined, measure: Measure.Measure | undefined, resolve: Label.Resolve): number =>
  Math.ceil(reach(edge, side, wrap, measure, resolve)) + CLEAR

/**
 * The room a layout leaves past a part's right side for its loop's words on the top or the bottom, which start
 * 8 in from that corner and grow right, and clear of the part past them. On the right the words are the loop's
 * own reach, so none.
 */
export const past = (edge: Edge, side: Side, wrap: number | undefined, measure: Measure.Measure | undefined, resolve: Label.Resolve): number => {
  if (side === "right" || edge.label === undefined || edge.label.trim() === "") return 0
  return Math.ceil(Layout.labelBox(edge.label, { x: 0, y: 0 }, roomOf(edge, wrap, measure, resolve)).width - 8) + CLEAR
}

/** A loop to put back: its edge as the drawing's diagram holds it, its place among the drawing's lines, and its side, the top where none is given. */
export type Loop = Readonly<{ at: number; edge: Edge; side?: Side | undefined }>

/**
 * The drawing with each loop put back as a line at its place, in the order given, and its marks made again. A
 * place past the last line is the end. A loop on a part the scene has no box for, such as a node inside a
 * collapsed group, is left out.
 */
export const within = (drawing: Scene.Drawing, loops: ReadonlyArray<Loop>, measure: Measure.Measure | undefined, resolve: Label.Resolve): Scene.Drawing => {
  if (loops.length === 0) return drawing
  const wrap = Layout.wrapOf(drawing.diagram)
  const edges = [...drawing.diagram.edges]
  const lines = [...drawing.scene.edges]
  for (const { at, edge, side } of loops) {
    const box = drawing.scene.nodes.find((node) => node.id === edge.from)?.box ?? drawing.scene.frames.find((frame) => frame.id === edge.from)?.box
    if (box === undefined) continue
    const place = Math.min(at, edges.length)
    edges.splice(place, 0, edge)
    lines.splice(place, 0, line(edge, { node: drawing.diagram.nodes.find((node) => node.id === edge.from), box }, roomOf(edge, wrap, measure, resolve), side ?? "top"))
  }
  const diagram = { ...drawing.diagram, edges }
  const scene = { ...drawing.scene, edges: lines }
  return { diagram, scene: { ...scene, marks: GraphMarks.marksOf(diagram, scene, measure, resolve) } }
}

/** The drawing with each loop as one more line after the lines the layout ran, in the order given. */
export const after = (drawing: Scene.Drawing, loops: ReadonlyArray<Edge>, measure: Measure.Measure | undefined, resolve: Label.Resolve): Scene.Drawing =>
  within(drawing, loops.map((edge, index) => ({ at: drawing.diagram.edges.length + index, edge })), measure, resolve)

/**
 * The drawing wide and tall enough for the loops at the places given, where one reaches past its right side or
 * its bottom, as a loop on a part by the drawing's edge does.
 */
export const held = (drawing: Scene.Drawing, at: ReadonlySet<number>): Scene.Drawing => {
  const boxes = drawing.scene.marks.flatMap((mark) => (mark.of[0] === "edges" && typeof mark.of[1] === "number" && at.has(mark.of[1]) ? [Mark.bounds(mark)] : []))
  const width = Math.max(drawing.scene.width, ...boxes.map((box) => Math.ceil(box.x + box.width)))
  const height = Math.max(drawing.scene.height, ...boxes.map((box) => Math.ceil(box.y + box.height)))
  return width === drawing.scene.width && height === drawing.scene.height ? drawing : { ...drawing, scene: { ...drawing.scene, width, height } }
}
