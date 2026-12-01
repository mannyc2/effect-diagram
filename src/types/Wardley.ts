/**
 * The Wardley map: components placed by how visible they are to the user (up) and how far they have evolved
 * (right, from genesis to commodity), linked by what each needs. Both axes are percentages, from 0 to 100.
 *
 * Each part's marks are named by the part, never by its place in its list: a component by its id, a link by its
 * ends, a trend by the component it moves, a stage, a note and a force by their words, and an annotation by its
 * number, each numbered `#2` and on where two would share a name.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/render.ts, builder.ts, model.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Number as Num, Schema } from "effect"
import * as Geometry from "../internal/model/Geometry.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Point } from "../model/Mark.ts"
import * as MarkNs from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Fit from "../internal/kit/Fit.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Ranges from "../internal/types/Ranges.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Percent = Schema.Finite.check(Schema.isBetween(Ranges.PERCENT)).annotate({ description: "A percentage from 0 to 100" })
  const OnMap = { [Draggable.draggable]: { least: Ranges.PERCENT.minimum, most: Ranges.PERCENT.maximum } }
  const Visibility = Percent.annotate({ description: "How visible it is to the user, 0 at the bottom to 100 at the top", ...OnMap })
  const Evolution = Percent.annotate({ description: "How far it has evolved, 0 at the left (genesis) to 100 at the right (commodity)", ...OnMap })
  const Offset = Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({ description: "Moves the label by this many pixels across and down" })
  const FlowSchema = Schema.Literals(["forward", "backward", "bidirectional"]).annotate({ description: "Which way what the link carries moves: along it, against it, or both" })
  const NodeSchema = Schema.Struct({
    id: Schema.NonEmptyString.annotate({ description: "What links name it by. A part of a pipeline is Parent_Part" }),
    label: Schema.String,
    kind: Schema.Literals(["anchor", "component", "pipeline-component"]).annotate({ description: "An anchor is the user need the map starts from; a component is a thing the need depends on" }),
    evolution: Evolution,
    visibility: Visibility,
    labelOffset: Schema.optional(Offset),
    inertia: Schema.optional(Schema.Boolean.annotate({ description: "It resists change, which is drawn as a bar beside it" })),
    sourcing: Schema.optional(Schema.Literals(["build", "buy", "outsource", "market"]).annotate({ description: "How the component is sourced" }))
  }).annotate(Part.named("node", { steps: true }))
  const Place = { visibility: Visibility, evolution: Evolution }
  return Schema.Struct({
    title: Schema.optional(Schema.String),
    accTitle: Schema.optional(Schema.String.annotate({ description: "A short name a screen reader gives the drawing" })),
    accDescr: Schema.optional(Schema.String.annotate({ description: "A longer description a screen reader gives the drawing" })),
    size: Schema.optional(Schema.Struct({ width: Schema.Finite, height: Schema.Finite }).annotate({ description: "The map's size in pixels, margins included" })),
    stages: Schema.optional(
      Schema.Array(
        Schema.Struct({
          name: Schema.String.annotate({ description: "What the stage is called" }),
          boundary: Schema.optional(Schema.Finite.annotate({ description: "Where the stage ends, as a fraction of the width; used only when every stage has one" }))
        }).annotate(Part.named("stage", { key: "name" }))
      ).annotate({ description: "The stages of evolution across the bottom; genesis, custom built, product and commodity when left out" })
    ),
    nodes: Schema.Array(NodeSchema).annotate({ description: "The anchors, components and parts of pipelines" }),
    links: Schema.Array(
      Schema.Struct({
        source: Schema.String.annotate({ description: "The id of the node the link leaves", [Draggable.names]: ["nodes"] }),
        target: Schema.String.annotate({ description: "The id of the node the link reaches", [Draggable.names]: ["nodes"] }),
        dashed: Schema.optional(Schema.Boolean),
        label: Schema.optional(Schema.String),
        flow: Schema.optional(FlowSchema)
      }).annotate(Part.named("link"))
    ),
    trends: Schema.Array(
      Schema.Struct({ node: Schema.String.annotate({ description: "The id of the component that is evolving", [Draggable.names]: ["nodes"] }), evolution: Evolution }).annotate(Part.named("trend"))
    ).annotate({ description: "Where a component is heading as it evolves" }),
    pipelines: Schema.Array(
      Schema.Struct({
        node: Schema.String.annotate({ description: "The id of the component the pipeline belongs to", [Draggable.names]: ["nodes"] }),
        parts: Schema.Array(Schema.String.annotate({ description: "The id of a part, a node of kind pipeline-component" }))
      }).annotate(Part.named("pipeline"))
    ),
    annotations: Schema.Array(
      Schema.Struct({ number: Schema.Int, ...Place, text: Schema.optional(Schema.String) }).annotate(Part.named("annotation"))
    ),
    annotationsAt: Schema.optional(Schema.Struct(Place).annotate({ description: "Where the list of annotations is put; under the map when left out" })),
    notes: Schema.Array(Schema.Struct({ text: Schema.String, ...Place }).annotate(Part.named("note"))),
    accelerators: Schema.Array(Schema.Struct({ name: Schema.String, ...Place }).annotate(Part.named("accelerator", { key: "name" }))),
    deaccelerators: Schema.Array(Schema.Struct({ name: Schema.String, ...Place }).annotate(Part.named("deaccelerator", { key: "name" }))),
    showGrid: Schema.optional(Schema.Boolean)
  }).annotate({ title: "Wardley", description: "A Wardley map: components placed by visibility and evolution, with the links between them" })
})()
export type Model = typeof Model.Type

/**
 * How a component is sourced: build, buy, outsource or market, each drawn as a ring round it in its own shade, and
 * market with a triangle too.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Sourcing = NonNullable<Node["sourcing"]>

/**
 * Which way what a link carries moves: along it, against it, or both ways.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Flow = NonNullable<Link["flow"]>

/**
 * What a node is: an anchor, the user need the map starts from; a component, a thing the need depends on; or a part
 * of a pipeline.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = Node["kind"]

/**
 * An anchor, a component or a part of a pipeline, placed on the map by how far it has evolved and how visible it is.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node = Model["nodes"][number]

/**
 * A line from one node to another, which may be dashed, labelled and given a flow.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Link = Model["links"][number]

/**
 * Where a component is heading as it evolves.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Trend = Model["trends"][number]

/**
 * A box round a component's stages of evolution, whose parent is a square on its top edge.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Pipeline = Model["pipelines"][number]

/**
 * A number drawn in a circle at a place on the map, its text listed by number in a box where it has one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Annotation = Model["annotations"][number]

/**
 * Words written at a place on the map.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note = Model["notes"][number]

/**
 * An accelerator or a deaccelerator: an arrow at a place on the map, named for the force, that points right for an
 * accelerator and left for a deaccelerator.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Force = Model["accelerators"][number]

/**
 * One stage of evolution along the bottom: its name, and where it ends as a fraction of the width.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Stage = NonNullable<Model["stages"]>[number]

/**
 * The four stages of evolution a map that names none is drawn and described with: Genesis, Custom Built, Product and
 * Commodity.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const DEFAULT_STAGES: ReadonlyArray<string> = ["Genesis", "Custom Built", "Product", "Commodity"]

// ---------------------------------------------------------------------------------------------- make

type NodeSpec = Readonly<{
  kind?: "anchor" | "component"
  evolution: number
  visibility: number
  label?: string
  labelOffset?: Readonly<{ x: number; y: number }>
  inertia?: boolean
  sourcing?: Sourcing
}>

type PartSpec = Readonly<{ evolution: number; labelOffset?: Readonly<{ x: number; y: number }> }>

/**
 * What `make` takes: the nodes by id, each pipeline's parts by name, and the links and trends, which name them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string, Part extends string> = Readonly<{
  title?: string
  accTitle?: string
  accDescr?: string
  size?: Readonly<{ width: number; height: number }>
  stages?: ReadonlyArray<Stage>
  /** The anchors and components by id, each with its place. */
  nodes: Readonly<Record<Id, NodeSpec>>
  /** For a pipeline, the component it belongs to and its parts by name. A part's id is `Parent_Part`. */
  pipelines?: Readonly<Partial<Record<NoInfer<Id>, Readonly<Record<Part, PartSpec>>>>>
  links?: ReadonlyArray<Readonly<{ source: NoInfer<Id> | `${NoInfer<Id>}_${Part}`; target: NoInfer<Id> | `${NoInfer<Id>}_${Part}`; dashed?: boolean; label?: string; flow?: Flow }>>
  trends?: ReadonlyArray<Readonly<{ node: NoInfer<Id>; evolution: number }>>
  annotations?: ReadonlyArray<Annotation>
  annotationsAt?: Readonly<{ visibility: number; evolution: number }>
  notes?: ReadonlyArray<Note>
  accelerators?: ReadonlyArray<Force>
  deaccelerators?: ReadonlyArray<Force>
  showGrid?: boolean
}>

const entries = <K extends string, V>(record: Readonly<Partial<Record<K, V>>> | undefined): ReadonlyArray<readonly [K, V]> => {
  if (record === undefined) return []
  const out: Array<readonly [K, V]> = []
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const value = record[key]
      if (value !== undefined) out.push([key, value])
    }
  }
  return out
}

/**
 * A model from a spec, typed so a link, trend or pipeline that names an id the nodes don't have doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Part extends string = never>(spec: Spec<Id, Part>): Model => {
  const own: ReadonlyArray<Node> = entries<Id, NodeSpec>(spec.nodes).map(([id, node]) => ({
    id,
    label: node.label ?? id,
    kind: node.kind ?? "component",
    evolution: node.evolution,
    visibility: node.visibility,
    ...(node.labelOffset === undefined ? {} : { labelOffset: node.labelOffset }),
    ...(node.inertia === true ? { inertia: true } : {}),
    ...(node.sourcing === undefined ? {} : { sourcing: node.sourcing })
  }))
  const pipelines = entries<Id, Readonly<Record<Part, PartSpec>>>(spec.pipelines).map(([parent, parts]) => ({ parent, parts: entries<Part, PartSpec>(parts) }))
  const parts: ReadonlyArray<Node> = pipelines.flatMap(({ parent, parts }) => {
    const y = spec.nodes[parent]?.visibility ?? 0
    return parts.map(([name, part]): Node => ({
      id: `${parent}_${name}`,
      label: name,
      kind: "pipeline-component",
      evolution: part.evolution,
      visibility: y,
      ...(part.labelOffset === undefined ? {} : { labelOffset: part.labelOffset })
    }))
  })
  return {
    ...(spec.title === undefined ? {} : { title: spec.title }),
    ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
    ...(spec.accDescr === undefined ? {} : { accDescr: spec.accDescr }),
    ...(spec.size === undefined ? {} : { size: spec.size }),
    ...(spec.stages === undefined ? {} : { stages: spec.stages }),
    nodes: [...own.filter((node) => node.kind === "anchor"), ...own.filter((node) => node.kind !== "anchor"), ...parts],
    links: (spec.links ?? []).map((link) => ({ ...link })),
    trends: (spec.trends ?? []).map((trend) => ({ ...trend })),
    pipelines: pipelines.map(({ parent, parts }) => ({ node: parent, parts: parts.map(([name]) => `${parent}_${name}`) })),
    annotations: spec.annotations ?? [],
    ...(spec.annotationsAt === undefined ? {} : { annotationsAt: spec.annotationsAt }),
    notes: spec.notes ?? [],
    accelerators: spec.accelerators ?? [],
    deaccelerators: spec.deaccelerators ?? [],
    ...(spec.showGrid === undefined ? {} : { showGrid: spec.showGrid })
  }
}

// ---------------------------------------------------------------------------------------------- checks

const inRange = (value: number): boolean => Number.isFinite(value) && value >= Ranges.PERCENT.minimum && value <= Ranges.PERCENT.maximum

const range = (path: string, what: string, value: number): Problem.Problem => {
  const { minimum, maximum } = Ranges.PERCENT
  return Problem.make({
    code: "out-of-range",
    path,
    what: `${what} is ${value}, outside ${minimum} to ${maximum}`,
    why: "A place on the map is a percentage across and up, so this one is off the map",
    fix: `Give a number from ${minimum} to ${maximum}`,
    change: Problem.set(path, Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : 0)))
  })
}

/**
 * Everything wrong with the map, each problem with its fix: a place outside 0 to 100, a node named twice, a link to a
 * node that doesn't exist or to itself, a trend, a pipeline or a pipeline's part whose node doesn't exist, two
 * pipelines for one node, fewer than two stages, boundaries on some stages and not all, a size outside 200 to 10000,
 * and an annotation numbered twice.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const ids = model.nodes.map((node) => node.id)
  const known = new Set(ids)
  const seen = new Set<string>()
  model.nodes.forEach((node, index) => {
    if (seen.has(node.id)) {
      found.push(Problem.make({
        code: "node-twice",
        path: `nodes[${index}]`,
        what: `Two nodes are called "${node.id}"`,
        why: "A link can name only one of them, so the second can't be told from the first",
        fix: "Give each node its own id"
      }))
    }
    seen.add(node.id)
    if (!inRange(node.evolution)) found.push(range(`nodes[${index}].evolution`, `"${node.label}" evolution`, node.evolution))
    if (!inRange(node.visibility)) found.push(range(`nodes[${index}].visibility`, `"${node.label}" visibility`, node.visibility))
  })
  model.links.forEach((link, index) => {
    for (const side of ["source", "target"] as const) {
      const id = link[side]
      if (!known.has(id)) {
        const near = Problem.closest(id, ids)
        found.push(Problem.make({
          code: "link-to-nowhere",
          path: `links[${index}].${side}`,
          what: `A link ${side === "source" ? "leaves" : "reaches"} "${id}", which no node is called`,
          why: "The link has nothing to attach to, so it isn't drawn",
          fix: near._tag === "Some" ? `Name a node that exists, such as "${near.value}"` : `Name one of the nodes: ${Problem.quoted(ids)}`,
          ...(near._tag === "Some" ? { change: Problem.set(`links[${index}].${side}`, near.value) } : {})
        }))
      }
    }
    if (link.source === link.target && known.has(link.source)) {
      found.push(Problem.make({
        code: "link-to-itself",
        severity: "warning",
        path: `links[${index}]`,
        what: `"${link.source}" links to itself`,
        why: "A line from a point to the same point can't be drawn",
        fix: "Take the link out, or link to another node"
      }))
    }
  })
  // The fix and the change for a name no node is called: the nearest of `choices`, where one is near.
  const renamed = (path: string, name: string, choices: ReadonlyArray<string>, otherwise: string): Readonly<{ fix: string; change?: Problem.Edit }> => {
    const near = Problem.closest(name, choices)
    return near._tag === "Some" ? { fix: `Change it to \`"${near.value}"\``, change: Problem.set(path, near.value) } : { fix: otherwise }
  }
  model.trends.forEach((trend, index) => {
    if (!known.has(trend.node)) {
      found.push(Problem.make({
        code: "trend-of-nowhere",
        path: `trends[${index}].node`,
        what: `A trend is for "${trend.node}", which no node is called`,
        why: "There is no component to draw it from",
        ...renamed(`trends[${index}].node`, trend.node, ids, `Name one of the nodes: ${Problem.quoted(ids)}`)
      }))
    }
    if (!inRange(trend.evolution)) found.push(range(`trends[${index}].evolution`, `The trend of "${trend.node}"`, trend.evolution))
  })
  const hung = new Set<string>()
  model.pipelines.forEach((pipeline, index) => {
    if (hung.has(pipeline.node)) {
      found.push(Problem.make({
        code: "pipeline-twice",
        path: `pipelines[${index}]`,
        what: `Two pipelines belong to "${pipeline.node}"`,
        why: "A component sits on its one pipeline's box, so a second can't be told from the first, and Mermaid keeps only the last",
        fix: "Put the parts in one pipeline"
      }))
    }
    hung.add(pipeline.node)
    if (!known.has(pipeline.node)) {
      found.push(Problem.make({
        code: "pipeline-of-nowhere",
        path: `pipelines[${index}].node`,
        what: `A pipeline belongs to "${pipeline.node}", which no node is called`,
        why: "Its box hangs from the component it belongs to",
        // Not a node another pipeline belongs to, which would be `pipeline-twice`.
        ...renamed(
          `pipelines[${index}].node`,
          pipeline.node,
          ids.filter((id) => !model.pipelines.some((other, at) => at !== index && other.node === id)),
          `Name one of the nodes: ${Problem.quoted(ids)}`
        )
      }))
    }
    pipeline.parts.forEach((part, at) => {
      if (!known.has(part)) {
        found.push(Problem.make({
          code: "part-of-nowhere",
          path: `pipelines[${index}].parts[${at}]`,
          what: `A pipeline holds "${part}", which no node is called`,
          why: "There is nothing to draw in the box",
          // A part is a node of kind pipeline-component, and one the pipeline doesn't hold already.
          ...renamed(
            `pipelines[${index}].parts[${at}]`,
            part,
            model.nodes.filter((node) => node.kind === "pipeline-component" && !pipeline.parts.includes(node.id)).map((node) => node.id),
            `Add a pipeline-component node called "${part}", or take it out`
          )
        }))
      }
    })
  })
  const stages = model.stages
  if (stages !== undefined) {
    if (stages.length < 2) {
      found.push(Problem.make({
        code: "stages-few",
        path: "stages",
        what: `The map has ${stages.length} stage${stages.length === 1 ? "" : "s"} of evolution`,
        why: "A scale from one stage to the next needs at least two",
        fix: "Name two or more stages, or leave them out for the usual four"
      }))
    }
    const bounded = stages.filter((stage) => stage.boundary !== undefined).length
    if (bounded > 0 && bounded < stages.length) {
      found.push(Problem.make({
        code: "stage-boundaries-some",
        severity: "warning",
        path: "stages",
        what: `${bounded} of ${stages.length} stages say where they end`,
        why: "The widths are used only when every stage has one, so these are ignored and the stages are drawn equal",
        fix: "Give every stage a boundary, or none"
      }))
    }
  }
  if (model.size !== undefined && (!(model.size.width >= 200 && model.size.width <= 10000) || !(model.size.height >= 200 && model.size.height <= 10000))) {
    found.push(Problem.make({
      code: "size-clamped",
      severity: "warning",
      path: "size",
      what: `The map's size is ${model.size.width} by ${model.size.height}`,
      why: "A map is drawn from 200 to 10000 pixels each way, so this one is cut to that",
      fix: "Give a width and a height from 200 to 10000"
    }))
  }
  const numbers = new Set<number>()
  model.annotations.forEach((annotation, index) => {
    if (numbers.has(annotation.number)) {
      found.push(Problem.make({
        code: "annotation-twice",
        severity: "warning",
        path: `annotations[${index}]`,
        what: `Two annotations are numbered ${annotation.number}`,
        why: "A reader can't tell which of the two a number in the list means",
        fix: "Number each annotation once"
      }))
    }
    numbers.add(annotation.number)
    if (!inRange(annotation.evolution)) found.push(range(`annotations[${index}].evolution`, `Annotation ${annotation.number} evolution`, annotation.evolution))
    if (!inRange(annotation.visibility)) found.push(range(`annotations[${index}].visibility`, `Annotation ${annotation.number} visibility`, annotation.visibility))
  })
  model.notes.forEach((note, index) => {
    if (!inRange(note.evolution)) found.push(range(`notes[${index}].evolution`, `The note "${note.text}" evolution`, note.evolution))
    if (!inRange(note.visibility)) found.push(range(`notes[${index}].visibility`, `The note "${note.text}" visibility`, note.visibility))
  })
  for (const [list, name] of [[model.accelerators, "accelerators"], [model.deaccelerators, "deaccelerators"]] as const) {
    list.forEach((force, index) => {
      if (!inRange(force.evolution)) found.push(range(`${name}[${index}].evolution`, `"${force.name}" evolution`, force.evolution))
      if (!inRange(force.visibility)) found.push(range(`${name}[${index}].visibility`, `"${force.name}" visibility`, force.visibility))
    })
  }
  return found
}

// ---------------------------------------------------------------------------------------------- drawing

const R = 6
const SQUARE = 10
const LABEL_OFFSET = 8
const PIPELINE_PAD = 15
const FORCE_WIDTH = 60
const FORCE_HEIGHT = 30
const FORCE_HEAD = 20
const MARGIN = 48
const ARROW = 8
const PRESS = 24

type Placed = { x: number; y: number; node: Node }

const clamp = (value: number, minimum: number, maximum: number): number => Num.clamp(value, { minimum, maximum })

type Words = ReturnType<typeof Label.layout>

/** The tip of an arrow at a point, pointing along a unit vector, as a closed triangle. */
const head = (x: number, y: number, dx: number, dy: number): ReadonlyArray<Point> =>
  Geometry.arrowhead({ x, y }, dx, dy, ARROW, ARROW * 0.42)

type Drawing = Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }>

type TextFn = (raw: string, fontSize: number, maxWidth?: number, bold?: boolean) => Words
type StartingFn = (id: string, role: string, of: ReadonlyArray<string | number>, words: Words, x: number, baseline: number, ink: string) => Mark

const drawWardleyNodes = (
  positions: ReadonlyMap<string, Placed>,
  indexOfNode: ReadonlyMap<string, number>,
  parents: ReadonlySet<string>,
  partOf: ReadonlySet<string>,
  taken: ReadonlyMap<Placed, number>,
  anchorLabel: (node: Node) => Words,
  text: TextFn,
  starting: StartingFn,
  small: number
): ReadonlyArray<Mark> => {
  const nodes: Array<Mark> = []
  const tri = 1.2 * R
  const dot = 0.7 * R
  for (const at of positions.values()) {
    const node = at.node
    const { x, y } = at
    const index = indexOfNode.get(node.id) ?? 0
    const of = ["nodes", index] as const
    const anchor = node.kind === "anchor"
    const sourcing = node.sourcing
    const parent = parents.has(node.id)
    const base = `node:${node.id}`
    if (sourcing !== undefined) {
      const fill = sourcing === "outsource" ? "muted" : sourcing === "buy" ? Paint.series(0) : sourcing === "build" ? "raised" : "bg"
      nodes.push({ id: `${base}:sourcing`, role: "sourcing", kind: sourcing, of, shape: { type: "ellipse", cx: x, cy: y, rx: 2 * R, ry: 2 * R }, fill, stroke: "line", strokeWidth: 1.25 })
    }
    if (sourcing === "market") {
      const bx = tri * Math.cos(Math.PI / 6)
      const by = y + tri * Math.sin(Math.PI / 6)
      nodes.push({
        id: `${base}:market`,
        role: "market",
        of,
        shape: MarkNs.Path.polygon([{ x, y: y - tri }, { x: x - bx, y: by }, { x: x + bx, y: by }]),
        stroke: "line",
        strokeWidth: 1.25
      })
      const corners: ReadonlyArray<Point> = [{ x, y: y - tri }, { x: x - bx, y: by }, { x: x + bx, y: by }]
      corners.forEach((corner, at) =>
        nodes.push({ id: `${base}:market:${at}`, role: "market", of, shape: { type: "ellipse", cx: corner.x, cy: corner.y, rx: dot, ry: dot }, fill: "bg", stroke: "line", strokeWidth: 1.25 })
      )
    } else if (parent) {
      nodes.push({ id: `${base}:dot`, role: "dot", kind: "pipeline", of, shape: { type: "box", x: x - SQUARE / 2, y: y - SQUARE / 2, width: SQUARE, height: SQUARE }, fill: "bg", stroke: "line", strokeWidth: 1.25 })
    } else if (!anchor) {
      nodes.push({ id: `${base}:dot`, role: "dot", of, shape: { type: "ellipse", cx: x, cy: y, rx: R, ry: R }, fill: "bg", stroke: "line", strokeWidth: 1.25 })
    }
    if (node.inertia === true) {
      const offset = (parent ? SQUARE / 2 : R) + 10 + (sourcing === undefined ? 0 : R + 4)
      nodes.push({ id: `${base}:inertia`, role: "inertia", of, shape: { type: "box", x: x + offset, y: y - R, width: 4, height: 2 * R }, fill: "line" })
    }
    const ox = node.labelOffset === undefined ? undefined : clamp(node.labelOffset.x, -5000, 5000)
    const oy = node.labelOffset === undefined ? undefined : clamp(node.labelOffset.y, -5000, 5000)
    if (anchor) {
      const words = anchorLabel(node)
      const cx = x + (ox ?? 0)
      const cy = y + (oy ?? -3)
      // The label is the node, so it is the press target, padded to the least size.
      const width = Math.max(PRESS, words.width + 10)
      const height = Math.max(PRESS, words.height)
      nodes.push({
        id: base,
        role: "node",
        kind: "anchor",
        of,
        shape: { type: "box", x: r(cx - width / 2), y: r(cy - height / 2), width: r(width), height: r(height) },
        words,
        ink: "fg",
        press: true
      })
    } else {
      nodes.push({ id: base, role: "node", kind: node.kind, of, shape: { type: "box", x: x - PRESS / 2, y: y - PRESS / 2, width: PRESS, height: PRESS, radius: PRESS / 2 }, press: true, title: Label.decode(node.label) })
      const words = text(node.label, small)
      const lift = LABEL_OFFSET + (sourcing === undefined ? 0 : 10)
      const labelId = `${base}:label`
      const labelOf = [...of, "label"] as const
      if (ox !== undefined || oy !== undefined) {
        nodes.push(starting(labelId, "label", labelOf, words, x + (ox ?? lift), y + (oy ?? -lift), "fg"))
      } else if (partOf.has(node.id)) {
        nodes.push(Text.mark(labelId, "label", labelOf, words, { x: x, middle: y + 2 * R + 4 + words.height / 2, ink: "fg" }))
      } else {
        // The label goes up and to the right unless a link leaves that way; then the next free corner.
        const busy = taken.get(at) ?? 0
        const corner = (busy & 1) === 0 ? 1 : (busy & 2) === 0 ? 2 : (busy & 4) === 0 ? 4 : (busy & 8) === 0 ? 8 : 1
        const right = corner === 1 || corner === 2
        const up = corner === 1 || corner === 4
        nodes.push(starting(labelId, "label", labelOf, words, right ? x + lift : x - lift - words.width, up ? y - lift : y + lift + small * 0.75, "fg"))
      }
    }
  }
  return nodes
}

const drawWardleyLinksAndTrends = (
  model: Model,
  positions: ReadonlyMap<string, Placed>,
  members: ReadonlyMap<string, ReadonlySet<string>>,
  indexOfNode: ReadonlyMap<string, number>,
  reach: (at: Placed, ux: number, uy: number) => number,
  occupy: (at: Placed, ux: number, uy: number) => void,
  projectX: (value: number) => number,
  projectY: (value: number) => number,
  text: TextFn,
  tiny: number
): Readonly<{ links: ReadonlyArray<Mark>; trends: ReadonlyArray<Mark> }> => {
  const links: Array<Mark> = []
  const linkIds = Parts.numbered(model.links.map((link) => `${Parts.escaped(link.source)}>${Parts.escaped(link.target)}`))
  model.links.forEach((link, index) => {
    const from = positions.get(link.source)
    const to = positions.get(link.target)
    if (from === undefined || to === undefined || from === to) return
    // A part of a pipeline belongs to its parent already.
    if (members.get(link.target)?.has(link.source) === true) return
    const dx = to.x - from.x
    const dy = to.y - from.y
    const distance = Math.hypot(dx, dy)
    if (distance < 0.01) return
    const ux = dx / distance
    const uy = dy / distance
    const start = reach(from, ux, uy)
    const end = reach(to, ux, uy)
    if (start + end >= distance) return
    occupy(from, ux, uy)
    occupy(to, -ux, -uy)
    let x1 = from.x + ux * start
    let y1 = from.y + uy * start
    let x2 = to.x - ux * end
    let y2 = to.y - uy * end
    const heads: Array<ReadonlyArray<Point>> = []
    if (link.flow === "forward" || link.flow === "bidirectional") {
      heads.push(head(x2, y2, ux, uy))
      x2 -= ux * (ARROW - 1)
      y2 -= uy * (ARROW - 1)
    }
    if (link.flow === "backward" || link.flow === "bidirectional") {
      heads.push(head(x1, y1, -ux, -uy))
      x1 += ux * (ARROW - 1)
      y1 += uy * (ARROW - 1)
    }
    const id = `link:${linkIds[index]}`
    links.push({
      id,
      role: "line",
      of: ["links", index],
      shape: MarkNs.Path.line([{ x: x1, y: y1 }, { x: x2, y: y2 }]),
      stroke: "line",
      strokeWidth: 1.25,
      ...(link.dashed === true ? { dash: "dashed" as const } : {})
    })
    heads.forEach((points, at) => links.push({ id: `${id}:arrow:${at}`, role: "arrow", of: ["links", index], shape: MarkNs.Path.polygon(points), fill: "line" }))
    if (link.label !== undefined && link.label !== "") {
      const words = text(link.label, tiny + 1, 200)
      // Beside the middle of the line, on its upper side.
      const side = ux >= 0 ? 1 : -1
      const px = uy * side
      const py = -ux * side
      const away = 5 + (Math.abs(px) * words.width) / 2 + (Math.abs(py) * words.height) / 2
      links.push(Text.mark(`${id}:label`, "label", ["links", index, "label"], words, { x: (from.x + to.x) / 2 + px * away, middle: (from.y + to.y) / 2 + py * away, ink: "muted" }))
    }
  })

  // Evolution: a dashed arrow to where the component is heading, ending in an open circle.
  const trends: Array<Mark> = []
  const trendIds = Parts.named(model.trends.map((trend) => trend.node))
  model.trends.forEach((trend, index) => {
    const node = model.nodes[indexOfNode.get(trend.node) ?? -1]
    const origin = positions.get(trend.node)
    if (origin === undefined || node === undefined) return
    const tx = projectX(trend.evolution)
    const ty = projectY(node.visibility)
    const dx = tx - origin.x
    const dy = ty - origin.y
    const distance = Math.hypot(dx, dy)
    const start = distance > 0 ? reach(origin, dx / distance, dy / distance) : 0
    const id = `trend:${trendIds[index]}`
    if (distance > start + R + 4) {
      const ux = dx / distance
      const uy = dy / distance
      const ex = tx - ux * (R + 2)
      const ey = ty - uy * (R + 2)
      trends.push({
        id: `${id}:line`,
        role: "trend-line",
        of: ["trends", index],
        shape: MarkNs.Path.line([{ x: origin.x + ux * start, y: origin.y + uy * start }, { x: ex - ux * (ARROW - 1), y: ey - uy * (ARROW - 1) }]),
        stroke: "accent",
        strokeWidth: 1.25,
        dash: "dashed"
      })
      trends.push({ id: `${id}:arrow:0`, role: "arrow", of: ["trends", index], shape: MarkNs.Path.polygon(head(ex, ey, ux, uy)), fill: "accent" })
    }
    trends.push({ id, role: "trend", of: ["trends", index], shape: { type: "ellipse", cx: tx, cy: ty, rx: R, ry: R }, fill: "bg", stroke: "accent", strokeWidth: 1.25 })
    trends.push({
      id: `${id}:target`,
      role: "target",
      of: ["trends", index],
      shape: { type: "box", x: r(tx - PRESS / 2), y: r(ty - PRESS / 2), width: PRESS, height: PRESS, radius: PRESS / 2 },
      press: true,
      title: `${Label.decode(node.label)} evolves to ${Prose.num(trend.evolution, 0)}%`
    })
  })
  return { links, trends }
}

const drawWardleyExtras = (
  model: Model,
  plotW: number,
  plotH: number,
  legendTop: number,
  tight: boolean,
  small: number,
  tiny: number,
  projectX: (value: number) => number,
  projectY: (value: number) => number,
  text: TextFn,
  starting: StartingFn
): Readonly<{ annotations: ReadonlyArray<Mark>; notes: ReadonlyArray<Mark>; forces: ReadonlyArray<Mark> }> => {
  const annotations: Array<Mark> = []
  const annotationIds = Parts.numbered(model.annotations.map((annotation) => String(annotation.number)))
  model.annotations.forEach((annotation, index) => {
    const words = text(String(annotation.number), tiny, Infinity, true)
    const x = projectX(annotation.evolution)
    const y = projectY(annotation.visibility)
    const radius = Math.max(PRESS / 2, words.width / 2 + 4)
    annotations.push({
      id: `annotation:${annotationIds[index]}`,
      role: "annotation",
      of: ["annotations", index],
      shape: { type: "ellipse", cx: x, cy: y, rx: radius, ry: radius },
      fill: "bg",
      stroke: "line",
      strokeWidth: 1.25,
      words,
      ink: "fg",
      press: true,
      ...(annotation.text === undefined ? {} : { title: Label.decode(annotation.text) })
    })
  })
  const listed = model.annotations.flatMap((annotation, index) => (annotation.text === undefined || annotation.text === "" ? [] : [{ annotation, index }]))
    .sort((a, b) => a.annotation.number - b.annotation.number)
  if (listed.length > 0) {
    const lines = listed.map(({ annotation }) => text(`${annotation.number}. ${annotation.text ?? ""}`, small, tight ? Math.max(80, plotW - 20) : 320))
    let width = 0
    let height = 0
    for (const line of lines) {
      width = Math.max(width, line.width)
      height += line.height
    }
    width += 20
    height += 14
    // Without a position the list goes under the map, where it covers nothing.
    const at = model.annotationsAt
    const bx = at === undefined ? 0 : clamp(projectX(at.evolution), 0, Math.max(0, plotW - width))
    const by = at === undefined ? legendTop : clamp(projectY(at.visibility), 0, Math.max(0, plotH - height))
    annotations.push({ id: "annotations", role: "annotations", of: ["annotations"], shape: { type: "box", x: r(bx), y: r(by), width: r(width), height: r(height), radius: 6 }, fill: "bg", stroke: "line-faint" })
    let y = by + 7
    lines.forEach((line, at) => {
      annotations.push(Text.mark(`annotations:${at}`, "annotation-text", ["annotations", listed[at]?.index ?? 0, "text"], { ...line, align: "start" }, { x: bx + 10, top: y, ink: "fg" }))
      y += line.height
    })
  }

  const noteIds = Parts.named(model.notes.map((note) => note.text))
  const notes: Array<Mark> = model.notes.map((note, index) =>
    starting(`note:${noteIds[index]}`, "note", ["notes", index], text(note.text, small, Math.min(360, plotW * 0.6), true), projectX(note.evolution), projectY(note.visibility), "fg")
  )

  // Accelerators point right, deaccelerators left.
  const forces: Array<Mark> = []
  const forceIds = { accelerators: Parts.named(model.accelerators.map((item) => item.name)), deaccelerators: Parts.named(model.deaccelerators.map((item) => item.name)) }
  const force = (item: Force, index: number, forward: boolean): void => {
    const x = projectX(item.evolution)
    const y = projectY(item.visibility)
    const half = FORCE_HEIGHT / 2
    const tip = forward ? x + FORCE_WIDTH : x
    const tail = forward ? x : x + FORCE_WIDTH
    const neck = forward ? x + FORCE_WIDTH - FORCE_HEAD : x + FORCE_HEAD
    const list = forward ? "accelerators" : "deaccelerators"
    const id = `${forward ? "accelerator" : "deaccelerator"}:${forceIds[list][index]}`
    forces.push({
      id,
      role: "force",
      kind: forward ? "accelerator" : "deaccelerator",
      of: [list, index],
      shape: MarkNs.Path.polygon([
        { x: tail, y: y - half }, { x: neck, y: y - half }, { x: neck, y: y - half - 8 }, { x: tip, y }, { x: neck, y: y + half + 8 }, { x: neck, y: y + half }, { x: tail, y: y + half }
      ]),
      fill: "raised",
      stroke: "line",
      strokeWidth: 1.25,
      press: true,
      title: Label.decode(item.name)
    })
    forces.push(Text.mark(`${id}:label`, "label", [list, index, "name"], text(item.name, tiny + 1, 160, true), { x: x + FORCE_WIDTH / 2, middle: y + half + 8 + 12, ink: "fg" }))
  }
  model.accelerators.forEach((item, index) => force(item, index, true))
  model.deaccelerators.forEach((item, index) => force(item, index, false))
  return { annotations, notes, forces }
}

const drawAt = (model: Model, options: Type.Drawing | undefined, plotW: number, naturalW: number, tight: boolean): Drawing => {
  const size = options?.size ?? 16
  const small = Math.round(size * 0.8125)
  const tiny = Math.round(size * 0.6875)
  const measure = options?.measure
  const natural = (value: number | undefined, fallback: number): number =>
    clamp(value !== undefined && Number.isFinite(value) ? value : fallback, 200, 10000) - 2 * MARGIN
  const plotH = natural(model.size?.height, 600) * Math.max(0.75, plotW / naturalW)
  const marks: Array<Mark> = []
  const text: TextFn = (raw, fontSize, maxWidth = tight ? Math.max(64, Math.min(120, plotW / 2)) : Infinity, bold = false) =>
    Label.layout(raw, { size: fontSize, measure, icons: options?.icons, maxWidth, ...(bold ? { weight: 600 } : {}) })
  const projectX = (value: number): number => (value / 100) * plotW
  const projectY = (value: number): number => plotH - (value / 100) * plotH
  /** A mark of words whose first baseline starts at a point and runs right. */
  const starting: StartingFn = (id, role, of, words, x, baseline, ink) =>
    Text.mark(id, role, of, { ...words, align: "start" }, { x, top: baseline - (words.lines[0]?.baseline ?? 0), ink })

  const given = model.stages !== undefined && model.stages.length > 0
  const stages = given ? (model.stages ?? []) : DEFAULT_STAGES.map((name): Stage => ({ name }))
  const stageIds = Parts.named(stages.map((stage) => stage.name))
  const custom = stages.every((stage) => stage.boundary !== undefined)
  let previous = 0
  let stageBottom = plotH
  const frame: Array<Mark> = []
  stages.forEach((stage, index) => {
    const start = custom ? previous : index / stages.length
    const end = custom ? clamp(stage.boundary ?? 0, 0, 1) : (index + 1) / stages.length
    previous = end
    // The line where a stage starts, which the first has none of: where it is and which stage it starts are the
    // order's, so it is the list's, held or left out.
    if (index > 0) {
      frame.push({
        id: `stage:${stageIds[index]}:line`,
        role: "stage-line",
        of: ["stages"],
        shape: MarkNs.Path.line([{ x: start * plotW, y: 0 }, { x: start * plotW, y: plotH }]),
        stroke: "divider",
        dash: "dashed"
      })
    }
    // A stage's words are of its place in the list, and the usual four, which no list holds, of none.
    const words = text(stage.name, small, Math.max(48, Math.abs(end - start) * plotW - 12))
    frame.push(Text.mark(`stage:${stageIds[index]}`, "stage-label", given ? ["stages", index] : [], words, { x: ((start + end) / 2) * plotW, middle: plotH + 8 + words.height / 2, ink: "muted" }))
    stageBottom = Math.max(stageBottom, plotH + 8 + words.height)
  })
  if (model.showGrid === true) {
    for (let i = 1; i < 4; i++) {
      frame.push({
        id: `grid:${i}`,
        role: "grid",
        of: [],
        shape: {
          type: "path",
          segments: [["M", (plotW * i) / 4, 0], ["L", (plotW * i) / 4, plotH], ["M", 0, (plotH * i) / 4], ["L", plotW, (plotH * i) / 4]]
        },
        stroke: "divider",
        dash: "dotted"
      })
    }
  }
  frame.push({
    id: "axis",
    role: "axis",
    of: [],
    shape: MarkNs.Path.line([{ x: 0, y: 0 }, { x: 0, y: plotH }, { x: plotW, y: plotH }]),
    stroke: "line",
    strokeWidth: 1.25
  })
  const xTitle = text("Evolution", small, undefined, true)
  const yTitle = text("Visibility", small, undefined, true)
  const axisLabels: Array<Mark> = [
    Text.mark("axis:x", "axis-label", [], xTitle, { x: plotW / 2, middle: stageBottom + 6 + xTitle.height / 2, ink: "fg" }),
    Text.mark("axis:y", "axis-label", [], yTitle, { x: -16, middle: plotH / 2, ink: "fg", turn: -90 })
  ]
  const legendTop = stageBottom + 6 + xTitle.height + 10

  const indexOfNode = new Map(model.nodes.map((node, index) => [node.id, index]))
  const positions = new Map<string, Placed>()
  for (const node of model.nodes) positions.set(node.id, { x: projectX(node.evolution), y: projectY(node.visibility), node })
  const parents = new Set(model.pipelines.map((pipeline) => pipeline.node))
  const partOf = new Set(model.pipelines.flatMap((pipeline) => pipeline.parts))

  // Pipelines: a box round the parts, with the parent as a square on its top edge.
  const pipelines: Array<Mark> = []
  const members = new Map<string, Set<string>>()
  model.pipelines.forEach((pipeline, index) => {
    members.set(pipeline.node, new Set(pipeline.parts))
    const parts = pipeline.parts.flatMap((id) => {
      const part = positions.get(id)
      return part === undefined ? [] : [part]
    })
    if (parts.length === 0) return
    parts.sort((a, b) => a.x - b.x)
    const left = parts[0]?.x ?? 0
    const right = parts[parts.length - 1]?.x ?? 0
    const y = parts[0]?.y ?? 0
    const top = y - 2 * R
    const parent = positions.get(pipeline.node)
    if (parent !== undefined) {
      parent.x = (left + right) / 2
      parent.y = top - SQUARE / 6
    }
    pipelines.push({
      id: `pipeline:${pipeline.node}`,
      role: "pipeline",
      of: ["pipelines", index],
      shape: { type: "box", x: r(left - PIPELINE_PAD), y: r(top), width: r(right - left + 2 * PIPELINE_PAD), height: 4 * R, radius: 6 },
      fill: "raised",
      stroke: "line-faint"
    })
    if (parts.length > 1) {
      pipelines.push({
        id: `pipeline:${pipeline.node}:line`,
        role: "pipeline-line",
        of: ["pipelines", index],
        shape: MarkNs.Path.line([{ x: left, y }, { x: right, y }]),
        stroke: "line",
        dash: "dashed"
      })
    }
  })

  // How far from a node's centre a line to it stops.
  const anchorWords = new Map<Node, Words>()
  const anchorLabel = (node: Node): Words => {
    const known = anchorWords.get(node)
    if (known !== undefined) return known
    const words = text(node.label, small, tight ? Math.max(64, plotW / 2) : Infinity, true)
    anchorWords.set(node, words)
    return words
  }
  const reach = (at: Placed, ux: number, uy: number): number => {
    const node = at.node
    if (node.kind === "anchor") {
      const words = anchorLabel(node)
      return 1 / Math.hypot(ux / (words.width / 2 + 5), uy / (small * 0.8))
    }
    if (parents.has(node.id)) return SQUARE / Math.SQRT2
    return node.sourcing === undefined ? R : 2 * R
  }

  // Quadrants around a node that a link runs through: 1 up and right, 2 down and right, 4 up and left, 8 down and left.
  const taken = new Map<Placed, number>()
  const occupy = (at: Placed, ux: number, uy: number): void => {
    if (Math.abs(ux) < 0.25 || Math.abs(uy) < 0.25) return
    taken.set(at, (taken.get(at) ?? 0) | (ux > 0 ? (uy < 0 ? 1 : 2) : uy < 0 ? 4 : 8))
  }

  const { links, trends } = drawWardleyLinksAndTrends(model, positions, members, indexOfNode, reach, occupy, projectX, projectY, text, tiny)
  const nodes = drawWardleyNodes(positions, indexOfNode, parents, partOf, taken, anchorLabel, text, starting, small)
  const { annotations, notes, forces } = drawWardleyExtras(model, plotW, plotH, legendTop, tight, small, tiny, projectX, projectY, text, starting)

  marks.push(...frame, ...axisLabels, ...pipelines, ...links, ...trends, ...nodes, ...annotations, ...notes, ...forces)

  const title = Frame.title(model.title, { size, measure, width: tight ? Math.max(80, plotW) : undefined, icons: options?.icons })
  const titleHeight = title?.height ?? 0
  // The drawing is moved so its left and top edges, and the title, sit the frame's padding from the picture's.
  let minX = 0
  let minY = 0
  let maxX = plotW
  let maxY = plotH
  for (const mark of marks) {
    const box = MarkNs.bounds(mark)
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.width)
    maxY = Math.max(maxY, box.y + box.height)
  }
  const left = Math.min(minX, plotW / 2 - (title?.words.width ?? 0) / 2)
  const right = Math.max(maxX, plotW / 2 + (title?.words.width ?? 0) / 2)
  const width = Math.ceil(right - left + 2 * Frame.PAD)
  const dx = Frame.PAD - left
  const dy = Frame.PAD + titleHeight - minY
  const moved = marks.map((mark) => MarkNs.move(mark, dx, dy))
  const out: Array<Mark> = []
  out.push(...Frame.marks(title, width), ...moved)
  return { marks: out, width, height: Math.ceil(maxY - minY + titleHeight + 2 * Frame.PAD) }
}

const pictureTitle = (model: Model): string => Prose.titleOf("Wardley map", model.title, model.accTitle)

const draw: Type.Type<Model>["draw"] = (model, options) => {
  const natural = Math.max(
    1,
    clamp(model.size?.width !== undefined && Number.isFinite(model.size.width) ? model.size.width : 900, 200, 10000) - 2 * MARGIN
  )
  // Where the map drawn loose hangs over its room, it's drawn tight, its words wrapped, and its plot gives up width.
  const loose = drawAt(model, options, natural, natural, false)
  const result = Fit.over(options?.room, loose.width) ? Fit.across(options?.room, natural, (plot) => drawAt(model, options, plot, natural, true)) : loose
  return {
    title: pictureTitle(model),
    width: result.width,
    height: result.height,
    marks: result.marks,
    ...(model.accDescr === undefined ? {} : { description: Label.decode(model.accDescr) })
  }
}

const sourcingWords: Readonly<Record<Sourcing, string>> = { build: "built in house", buy: "bought", outsource: "outsourced", market: "bought on the market" }

/**
 * The Wardley map as a type: its name, the functions over its model that title, check, draw and describe it, and its
 * one form, which follows the room: drawn tight where it hangs over a narrow one, its plot gives up the width it lacks.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "wardley",
  title: pictureTitle,
  check,
  draw,
  forms: () => Fit.FORMS,
  describe: (model) => {
    const lines = [Prose.heading(pictureTitle(model)), ""]
    if (model.accDescr !== undefined) lines.push(Label.decode(model.accDescr), "")
    const stages = (model.stages !== undefined && model.stages.length > 0 ? model.stages.map((stage) => Label.decode(stage.name)) : DEFAULT_STAGES).join(", ")
    lines.push(`A Wardley map. Each thing is placed by how visible it is to the user, from 0 at the bottom to 100 at the top, and by how far it has evolved, from 0 at the left to 100 at the right, through ${stages}.`, "")
    const labelOf = (id: string): string => Label.decode(model.nodes.find((node) => node.id === id)?.label ?? id)
    if (model.nodes.length > 0) {
      lines.push("## Components", "")
      for (const node of model.nodes) {
        const notes = [
          node.kind === "anchor" ? "an anchor, the user need the map starts from" : undefined,
          node.sourcing === undefined ? undefined : sourcingWords[node.sourcing],
          node.inertia === true ? "resists change" : undefined
        ].filter((note): note is string => note !== undefined)
        lines.push(`- ${Label.decode(node.label)}: visibility ${Prose.num(node.visibility, 0)}%, evolution ${Prose.num(node.evolution, 0)}%${notes.length === 0 ? "" : `; ${notes.join("; ")}`}`)
      }
      lines.push("")
    }
    if (model.pipelines.length > 0) {
      lines.push("## Pipelines", "")
      for (const pipeline of model.pipelines) lines.push(`- ${labelOf(pipeline.node)} is a pipeline of ${pipeline.parts.map(labelOf).join(", ")}.`)
      lines.push("")
    }
    if (model.links.length > 0) {
      lines.push("## Links", "")
      for (const link of model.links) {
        const way = link.flow === "forward" ? ", and what it carries flows that way" : link.flow === "backward" ? ", and what it carries flows back" : link.flow === "bidirectional" ? ", and what it carries flows both ways" : ""
        lines.push(`- ${labelOf(link.source)} needs ${labelOf(link.target)}${link.label === undefined || Label.blank(link.label) ? "" : ` (${Label.decode(link.label)})`}${way}.`)
      }
      lines.push("")
    }
    if (model.trends.length > 0) {
      lines.push("## Evolution", "")
      for (const trend of model.trends) lines.push(`- ${labelOf(trend.node)} is evolving towards ${Prose.num(trend.evolution, 0)}%.`)
      lines.push("")
    }
    if (model.notes.length > 0) lines.push("## Notes", "", ...model.notes.map((note) => `- ${Label.decode(note.text)}`), "")
    if (model.annotations.some((annotation) => annotation.text !== undefined && annotation.text !== "")) {
      lines.push("## Annotations", "")
      for (const annotation of [...model.annotations].sort((a, b) => a.number - b.number)) {
        if (annotation.text !== undefined && !Label.blank(annotation.text)) lines.push(`${annotation.number}. ${Label.decode(annotation.text)}`)
      }
      lines.push("")
    }
    if (model.accelerators.length > 0 || model.deaccelerators.length > 0) {
      lines.push("## Forces", "")
      for (const force of model.accelerators) lines.push(`- ${Label.decode(force.name)} speeds evolution up.`)
      for (const force of model.deaccelerators) lines.push(`- ${Label.decode(force.name)} slows evolution down.`)
      lines.push("")
    }
    return lines.join("\n").trimEnd()
  }
})
