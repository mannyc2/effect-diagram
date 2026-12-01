/**
 * A block diagram: boxes in rows and columns, as a block of so many columns, with boxes that span several of
 * them, empty cells, blocks inside blocks, arrows drawn as blocks, and lines between blocks. It's placed by
 * the library's grid arrangement and drawn through `Diagram` and the graph family's drawer, with its own marks
 * for the arrow blocks.
 *
 * @since 0.1.0
 */
import { Option, Result, Schema } from "effect"
import type { Diagram, Edge, Group as DiagramGroup, Node, Style } from "../model/Diagram.ts"
import { Arrow, Line, Style as DiagramStyle } from "../internal/model/DiagramSchema.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Grid from "../internal/draw/Grid.ts"
import * as Layout from "../internal/layout/Layout.ts"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Loops from "../internal/scene/Loops.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as PictureOf from "../picture/Picture.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The outline of a block, by what it looks like: the word Mermaid's bracket stands for.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Shape =
  | "rect" | "round" | "stadium" | "subroutine" | "cylinder" | "circle" | "doublecircle" | "asymmetric" | "diamond" | "hexagon"
  | "parallelogram" | "parallelogram-alt" | "trapezoid" | "trapezoid-alt"

/**
 * A way an arrow block points: right, left, up, down, or x or y for both ways along an axis.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Way = "right" | "left" | "up" | "down" | "x" | "y"

/**
 * A box. Its words are its label, or its id when it has none.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Block = Readonly<{
  type: "block"
  id: string
  label?: string | undefined
  shape?: Shape | undefined
  points?: ReadonlyArray<Way> | undefined
  span?: number | undefined
  class?: string | undefined
  style?: Style | undefined
}>

/**
 * Empty cells.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Space = Readonly<{ type: "space"; span?: number | undefined }>

/**
 * A block holding more blocks, in a grid of its own.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Group = Readonly<{
  type: "group"
  id: string
  label?: string | undefined
  columns?: number | undefined
  span?: number | undefined
  class?: string | undefined
  style?: Style | undefined
  items: ReadonlyArray<Item>
}>

/**
 * What a grid holds in a cell: a block, empty cells, or a group of blocks with a grid of its own.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Item = Block | Space | Group

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Id = Schema.NonEmptyString
  const Span = Common.PositiveInt.annotate({ description: "How many of the grid's columns it spans, one or more" })
  const ShapeSchema = Schema.Literals([
    "rect", "round", "stadium", "subroutine", "cylinder", "circle", "doublecircle", "asymmetric", "diamond", "hexagon",
    "parallelogram", "parallelogram-alt", "trapezoid", "trapezoid-alt"
  ]).annotate({ description: "The outline of a block, by what it looks like" })
  const WaySchema = Schema.Literals(["right", "left", "up", "down", "x", "y"]).annotate({
    description: "A way an arrow block points: right, left, up, down, or x or y for both ways along an axis"
  })
  const Words = Schema.String.annotate({ description: "What the block says. Its id when left out" })
  const Single = Schema.Struct({
    type: Schema.Literal("block"),
    id: Id,
    label: Schema.optional(Words),
    shape: Schema.optional(ShapeSchema),
    points: Schema.optional(Schema.Array(WaySchema).annotate({ description: "On an arrow block, the ways it points" })),
    span: Schema.optional(Span),
    class: Schema.optional(Schema.String.annotate({ description: "The name of a class in `classes`" })),
    style: Schema.optional(DiagramStyle)
  }).annotate({ ...Part.named("block", { steps: true }), title: "Block", description: "A box in the grid" })
  const SpaceSchema = Schema.Struct({ type: Schema.Literal("space"), span: Schema.optional(Span) }).annotate({
    ...Part.named("space"),
    title: "Space",
    description: "Empty cells, which keep the blocks around them apart"
  })
  const GroupSchema: Schema.Codec<Group> = Schema.Struct({
    type: Schema.Literal("group"),
    id: Id,
    label: Schema.optional(Words),
    columns: Schema.optional(Common.PositiveInt.annotate({ description: "How many columns a row of this block has. Left out, its blocks go in one row" })),
    span: Schema.optional(Span),
    class: Schema.optional(Schema.String.annotate({ description: "The name of a class in `classes`" })),
    style: Schema.optional(DiagramStyle),
    items: Schema.Array(Schema.suspend((): Schema.Codec<Item> => ItemSchema))
  }).annotate({ ...Part.named("group"), title: "Group", description: "A block holding more blocks, in a grid of its own" })
  const ItemSchema: Schema.Codec<Item> = Schema.Union([Single, SpaceSchema, GroupSchema])
  const LinkSchema = Schema.Struct({
    from: Id.annotate({ description: "The id of the block or group the line leaves" }),
    to: Id.annotate({ description: "The id of the block or group the line reaches" }),
    label: Schema.optional(Schema.String.annotate({ description: "A few words on the line" })),
    line: Schema.optional(Line),
    arrow: Schema.optional(Arrow)
  }).annotate({ ...Part.named("link"), title: "Link", description: "A line between two blocks" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The drawing's name, read out by screen readers" }),
    columns: Schema.optional(Common.PositiveInt.annotate({ description: "How many columns the top level has. Left out, the blocks go in one row" })),
    items: Schema.Array(ItemSchema),
    links: Schema.Array(LinkSchema),
    classes: Schema.Record(Schema.String, DiagramStyle).annotate({ description: "What each class sets, by its name" })
  }).annotate({ title: "Block", description: "Boxes in a grid, with spans, empty cells, blocks inside blocks, and lines between them" })
})()
export type Model = typeof Model.Type

/**
 * A line between two blocks, or between a block and a group.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Link = Model["links"][number]

// ---------------------------------------------------------------------------------------------- walking

type Walked = Readonly<{ item: Block | Group; inside: string | undefined; path: Mark.Of }>

/** Every block and group of the tree, outer first, with the group each sits in and its place in the model. */
const walk = (items: ReadonlyArray<Item>, inside?: string, at: Mark.Of = []): ReadonlyArray<Walked> =>
  items.flatMap((item, index): ReadonlyArray<Walked> => {
    const path = [...at, "items", index]
    return item.type === "space" ? [] : item.type === "block" ? [{ item, inside, path }] : [{ item, inside, path }, ...walk(item.items, item.id, path)]
  })

/**
 * The ids of the blocks and groups, in the order they're written.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ids = (model: Model): ReadonlyArray<string> => walk(model.items).map(({ item }) => item.id)

// ---------------------------------------------------------------------------------------------- check


const isCount = (value: number | undefined): boolean => value === undefined || (Number.isInteger(value) && value >= 1)

const checkModel = (model: Model): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const found = ids(model)
  const seen = new Set<string>()
  found.forEach((id) => {
    if (seen.has(id)) out.push(Problem.make({ code: "duplicate-id", path: "items", what: `"${id}" names two blocks`, why: "A line can only end at one of them", fix: `Rename one of them` }))
    seen.add(id)
  })
  const names = new Set(Object.keys(model.classes))
  const counts = (items: ReadonlyArray<Item>, path: string): void => {
    items.forEach((item, index) => {
      const here = `${path}[${index}]`
      if (!isCount(item.type === "space" ? item.span : item.span)) {
        out.push(Problem.make({
          code: "bad-span",
          path: here,
          what: `A span of ${String(item.type === "space" ? item.span : item.span)}`,
          why: "A block spans a whole number of columns, one or more",
          fix: "Give it a span of 1 or more"
        }))
      }
      if (item.type === "group") {
        if (!isCount(item.columns)) out.push(Problem.make({
          code: "bad-columns",
          path: here,
          what: `${item.columns} columns`,
          why: "A grid has a whole number of columns, one or more",
          fix: "Give it 1 or more columns"
        }))
        counts(item.items, `${here}.items`)
      }
      if (item.type !== "space" && item.class !== undefined && !names.has(item.class)) {
        const near = Problem.closest(item.class, [...names])
        out.push(Problem.make({
          code: "unknown-class",
          severity: "warning",
          path: `${here}.class`,
          what: `"${item.id}" is in the class "${item.class}", which nothing defines`,
          why: "Its style is left out",
          fix: Option.match(near, { onNone: () => `Define "${item.class}" in classes, or name one that exists`, onSome: (name) => `Change it to \`"${name}"\`, or define "${item.class}" in classes` }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(`${here}.class`, value)))
        }))
      }
    })
  }
  counts(model.items, "items")
  if (!isCount(model.columns)) out.push(Problem.make({
    code: "bad-columns",
    path: "columns",
    what: `${model.columns} columns`,
    why: "A grid has a whole number of columns, one or more",
    fix: "Give it 1 or more columns"
  }))
  model.links.forEach((link, index) => {
    for (const end of ["from", "to"] as const) {
      if (!seen.has(link[end])) {
        const path = `links[${index}].${end}`
        const near = Problem.closest(link[end], found)
        out.push(Problem.make({
          code: "unknown-end",
          path,
          what: `The link's ${end} "${link[end]}" isn't a block`,
          why: "There's nowhere to draw that end",
          fix: Option.match(near, { onNone: () => `Name a block or group: ${found.slice(0, 8).join(", ")}`, onSome: (name) => `Change it to \`"${name}"\`, or add a block with the id \`"${link[end]}"\`` }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
        }))
      }
    }
  })
  return out
}

// ---------------------------------------------------------------------------------------------- lower

const SHAPES: Readonly<Record<Shape, string>> = {
  rect: "rect",
  round: "rounded",
  stadium: "stadium",
  subroutine: "subroutine",
  cylinder: "cylinder",
  circle: "circle",
  doublecircle: "doublecircle",
  asymmetric: "odd",
  diamond: "diamond",
  hexagon: "hexagon",
  parallelogram: "lean-right",
  "parallelogram-alt": "lean-left",
  trapezoid: "trapezoid",
  "trapezoid-alt": "inv-trapezoid"
}

const CLASS = /^[A-Za-z_][A-Za-z0-9_-]*$/

const styled = (model: Model, item: Block | Group): Pick<Node, "kind" | "style"> => {
  const base = item.class === undefined ? undefined : model.classes[item.class]
  const style = base === undefined && item.style === undefined ? undefined : { ...base, ...item.style }
  return {
    ...(item.class !== undefined && CLASS.test(item.class) ? { kind: item.class } : {}),
    ...(style === undefined || Object.keys(style).length === 0 ? {} : { style })
  }
}

/** A block's label as it is written, for the label layer to read. One that reads to nothing, as `&nbsp;` does, is no label. */
const labelOf = (item: Readonly<{ id: string; label?: string | undefined }>): string => {
  const label = (item.label ?? item.id).trim()
  return Entities.decode(label).trim() === "" ? "" : label
}

type Lowered = Readonly<{
  diagram: Diagram
  root: Grid.Grid
  lifts: ReadonlyArray<Readonly<{ from?: string; to?: string }>>
  /** The model's link each edge is drawn for, by its index: a link to nothing drawn has none. */
  links: ReadonlyArray<number>
}>

/**
 * The model as the graph the layout places, and the tree of grids that places it. A line to a group runs to a block inside it, and is drawn to the group's frame.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lower = (model: Model): Lowered => {
  const all = walk(model.items)
  const nodes: Array<Node> = all.flatMap(({ item, inside }): ReadonlyArray<Node> =>
    item.type === "group"
      ? []
      : [{
        id: item.id,
        label: labelOf(item),
        ...(item.points === undefined || item.points.length === 0 ? { shape: SHAPES[item.shape ?? "rect"] } : { shape: "rect" }),
        ...(inside === undefined ? {} : { group: inside }),
        ...styled(model, item)
      }]
  )
  const groups: Array<DiagramGroup> = all.flatMap(({ item, inside }): ReadonlyArray<DiagramGroup> =>
    item.type === "group"
      ? [{
        id: item.id,
        ...(item.label === undefined ? {} : { label: item.label }),
        ...(inside === undefined ? {} : { group: inside }),
        ...(item.class !== undefined && CLASS.test(item.class) ? { kind: item.class } : {})
      }]
      : []
  )
  const members = new Map<string, string>()
  const firstIn = (id: string): string | undefined => {
    const group = all.find(({ item }) => item.type === "group" && item.id === id)?.item
    if (group === undefined || group.type !== "group") return undefined
    for (const item of group.items) {
      if (item.type === "block") return item.id
      if (item.type === "group") {
        const deeper = firstIn(item.id)
        if (deeper !== undefined) return deeper
      }
    }
    return undefined
  }
  const groupIds = new Set(groups.map((group) => group.id))
  const endOf = (id: string): string => {
    if (!groupIds.has(id)) return id
    const found = members.get(id) ?? firstIn(id) ?? id
    members.set(id, found)
    return found
  }
  const lifts: Array<{ from?: string; to?: string }> = []
  const links: Array<number> = []
  const edges: Array<Edge> = model.links.flatMap((link, index): ReadonlyArray<Edge> => {
    const from = endOf(link.from)
    const to = endOf(link.to)
    if (!nodes.some((node) => node.id === from) || !nodes.some((node) => node.id === to)) return []
    links.push(index)
    lifts.push({
      ...(groupIds.has(link.from) ? { from: link.from } : {}),
      ...(groupIds.has(link.to) ? { to: link.to } : {})
    })
    return [{
      from,
      to,
      ...(link.label === undefined || link.label === "" ? {} : { label: link.label }),
      ...(link.line === undefined ? {} : { line: link.line }),
      ...(link.arrow === undefined ? {} : { arrow: link.arrow })
    }]
  })
  const gridOf = (items: ReadonlyArray<Item>, options: Readonly<{ frame?: string | undefined; columns?: number | undefined; span?: number | undefined }>): Grid.Grid =>
    Grid.grid(
      items.map((item): Grid.Item =>
        item.type === "space"
          ? Grid.space(item.span)
          : item.type === "block"
          ? Grid.node(item.id, item.span, item.shape === "circle" || item.shape === "doublecircle" || (item.points !== undefined && item.points.length > 0))
          : gridOf(item.items, { frame: item.id, ...(item.columns === undefined ? {} : { columns: item.columns }), ...(item.span === undefined ? {} : { span: item.span }) })
      ),
      options
    )
  // A line the layout runs to a block in a group's place is named for the group, as the flowchart names one.
  const named = GraphMarks.namedAsWritten(edges, (at) => lifts[at])
  return {
    diagram: { title: model.title, nodes, edges: named, ...(groups.length === 0 ? {} : { groups }) },
    root: gridOf(model.items, model.columns === undefined ? {} : { columns: model.columns }),
    lifts,
    links
  }
}

// ---------------------------------------------------------------------------------------------- draw

const TEXT_WIDTH = 220

/** A box's size from its words: the label's width and height, and room around them. */
const sizesOf = (model: Model, measure: Measure.Measure | undefined, resolve: Label.Resolve): Readonly<Record<string, Readonly<{ width: number; height: number }>>> => {
  const out: Record<string, Readonly<{ width: number; height: number }>> = {}
  for (const { item } of walk(model.items)) {
    if (item.type !== "block") continue
    const words = Label.layout(labelOf(item), { size: GraphMarks.TEXT.label, maxWidth: TEXT_WIDTH, measure, ...resolve, weight: 600 })
    const grow = item.shape === "circle" || item.shape === "doublecircle" || item.shape === "diamond" || item.shape === "hexagon" ? 1.5 : 1
    const arrow = item.points !== undefined && item.points.length > 0
    const width = Math.ceil((words.width + GraphMarks.TEXT.pad * 2) * grow) + (arrow ? 24 : 0)
    const height = Math.ceil((words.height + 20) * (grow > 1 ? grow : 1))
    const round = item.shape === "circle" || item.shape === "doublecircle"
    out[item.id] = round ? { width: Math.max(width, height), height: Math.max(width, height) } : { width, height }
  }
  return out
}

const arrowOf = (box: Mark.Box, points: ReadonlyArray<Way>): ReadonlyArray<Mark.Shape> => {
  const has = (way: Way): boolean => points.includes(way) || (way === "left" || way === "right" ? points.includes("x") : points.includes("y"))
  const { x, y, width: w, height: h } = box
  const horizontal = has("left") || has("right")
  const vertical = has("up") || has("down")
  const shapes: Array<Mark.Shape> = []
  if (horizontal || !vertical) {
    const head = Math.min(h * 0.5, w * 0.35)
    const rise = h * 0.22
    const left = has("left")
    const right = has("right") || !left
    shapes.push(Mark.Path.polygon([
      ...(left ? [{ x, y: y + h / 2 }, { x: x + head, y }, { x: x + head, y: y + rise }] : [{ x, y: y + rise }]),
      ...(right ? [{ x: x + w - head, y: y + rise }, { x: x + w - head, y }, { x: x + w, y: y + h / 2 }, { x: x + w - head, y: y + h }, { x: x + w - head, y: y + h - rise }] : [{ x: x + w, y: y + rise }, { x: x + w, y: y + h - rise }]),
      ...(left ? [{ x: x + head, y: y + h - rise }, { x: x + head, y: y + h }] : [{ x, y: y + h - rise }])
    ]))
  }
  if (vertical) {
    const head = Math.min(w * 0.5, h * 0.35)
    const rise = w * 0.22
    const up = has("up")
    const down = has("down") || !up
    shapes.push(Mark.Path.polygon([
      ...(up ? [{ x: x + w / 2, y }, { x, y: y + head }, { x: x + rise, y: y + head }] : [{ x: x + rise, y }]),
      ...(down ? [{ x: x + rise, y: y + h - head }, { x, y: y + h - head }, { x: x + w / 2, y: y + h }, { x: x + w, y: y + h - head }, { x: x + w - rise, y: y + h - head }] : [{ x: x + rise, y: y + h }, { x: x + w - rise, y: y + h }]),
      ...(up ? [{ x: x + w - rise, y: y + head }, { x: x + w, y: y + head }] : [{ x: x + w - rise, y }])
    ]))
  }
  return shapes
}

const painted = (model: Model, picture: Picture): Picture => {
  const blocks = new Map<string, Block>(walk(model.items).flatMap(({ item }) => (item.type === "block" ? [[`node:${item.id}`, item] as const] : [])))
  const marks = picture.marks.flatMap((mark): ReadonlyArray<Mark.Mark> => {
    const block = blocks.get(mark.id)
    if (block === undefined || block.points === undefined || block.points.length === 0 || mark.shape.type !== "box") return [mark]
    const [first, ...rest] = arrowOf(mark.shape, block.points)
    return [
      first === undefined ? mark : { ...mark, shape: first },
      ...rest.map((shape, index): Mark.Mark => ({ ...mark, id: `${mark.id}:arrow:${index + 1}`, role: "node-detail", shape, press: undefined, words: undefined, card: undefined }))
    ]
  })
  return { ...picture, marks }
}

/**
 * The places, among the edges, of each link from a block or a group in no group back to itself, each drawn as a
 * loop on the bottom of its part after the grid places the rest. A group's frame leaves no room for a loop
 * inside it, so one there is refused as it was. A link from a group to the first block inside it runs from that
 * block to itself once lowered, and isn't one: the layout refuses it as it did.
 */
const loopsOf = (model: Model, lowered: Lowered): ReadonlyArray<Readonly<{ at: number; side: Loops.Side }>> => {
  const outside = new Set(walk(model.items).flatMap(({ item, inside }) => (inside === undefined ? [item.id] : [])))
  return lowered.links.flatMap((index, at) => {
    const link = model.links[index]
    return link === undefined || link.from !== link.to || !outside.has(link.from) ? [] : [{ at, side: "bottom" as const }]
  })
}

/**
 * The block diagram as the graph GraphDraw draws: placed in its grid of grids, each box sized by its words, a line
 * to a group joining the group, each loop on the bottom of its part, the arrow blocks drawn as arrows, and each mark
 * at the block, group or link it draws. A part's place in the model is by its id.
 */
const graphOf = (model: Model, options: Type.Drawing | undefined): Readonly<{ diagram: Diagram; options: GraphDraw.Options }> => {
  const lowered = lower(model)
  const measure = options?.measure
  const resolve = { icons: options?.icons }
  const sizes = sizesOf(model, measure, resolve)
  const places = new Map(walk(model.items).map(({ item, path }) => [item.id, path] as const))
  const placeOf = ({ id }: Readonly<{ id: string }>): Mark.Of | undefined => places.get(id)
  return {
    diagram: lowered.diagram,
    options: {
      measure,
      icons: options?.icons,
      arrange: ({ diagram, loops, lifts, pill }) => {
        // Room between boxes, across and down, for the pill a line's words are drawn in, as a flow keeps it, and the
        // arrow's head either side of it.
        const gapX = pill === undefined ? 16 : Math.max(16, Math.ceil(pill.width + 2 * Geometry.ARROW.length + 8))
        const lineGapY = pill === undefined ? 16 : Math.ceil(pill.height) + 2 * Geometry.ARROW.length + 8
        // And room under a block for its loop and the loop's words, wrapped as the drawing wraps them.
        const gapY = Math.max(lineGapY, ...loops.map((loop) => Loops.room(loop.edge, "bottom", Layout.wrapOf(diagram), measure, resolve)))
        return Grid.nested(lowered.root, { uniform: true, evenRows: true, fill: true, lifts, node: { width: 56, height: 44 }, gapX, gapY })
      },
      size: (node) => sizes[node.id],
      lifts: lowered.lifts,
      loops: loopsOf(model, lowered),
      paint: (picture) => painted(model, picture),
      paths: { nodes: lowered.diagram.nodes.map(placeOf), edges: lowered.links.map((link): Mark.Of => ["links", link]), groups: (lowered.diagram.groups ?? []).map(placeOf) }
    }
  }
}

/**
 * Everything wrong with the model, and then with how it comes out: a line through a block, words on a line, frames
 * that touch, each at the block, group or link it is about.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const own = checkModel(model)
  if (own.some((found) => found.severity === "error")) return own
  return [...own, ...GraphDraw.problems(graphOf(model, undefined))]
}

/**
 * The block diagram drawn in its grid, with its groups and its links, or an empty picture where it can't be laid out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const draw = (model: Model, options?: Type.Drawing): Picture =>
  Result.match(GraphDraw.draw(graphOf(model, options)), {
    onFailure: () => PictureOf.empty(titleOf(model)),
    onSuccess: (picture) => ({ ...picture, title: titleOf(model), description: describe(model) })
  })

// ---------------------------------------------------------------------------------------------- describe

/** The block diagram's title as words say it, or "Block diagram" where it has none that says something, as each type names one. */
const titleOf = (model: Model): string => Prose.titleOf("Block diagram", model.title)

/**
 * The block diagram in words, as Markdown: its title and columns, each block under the group it's in, and each link.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const labels = new Map(walk(model.items).map(({ item }) => [item.id, Label.decode(item.label ?? item.id)] as const))
  const name = (id: string): string => labels.get(id) ?? id
  const lines = (items: ReadonlyArray<Item>, depth: number): ReadonlyArray<string> =>
    items.flatMap((item): ReadonlyArray<string> => {
      const pad = "  ".repeat(depth)
      if (item.type === "space") return []
      if (item.type === "block") return [`${pad}- ${Label.decode(item.label ?? item.id)}${item.points !== undefined && item.points.length > 0 ? ` (arrow ${item.points.join(", ")})` : ""}`]
      return [`${pad}- ${Label.decode(item.label ?? item.id)}${item.columns === undefined ? "" : ` (${item.columns} columns)`}`, ...lines(item.items, depth + 1)]
    })
  return [
    Prose.heading(titleOf(model)),
    "",
    ...(model.columns === undefined ? [] : [`${model.columns} columns.`, ""]),
    ...lines(model.items, 0),
    ...(model.links.length === 0 ? [] : [""]),
    ...model.links.map((link) => `- ${name(link.from)} to ${name(link.to)}${link.label === undefined || Label.blank(link.label) ? "" : ` (${Label.decode(link.label)})`}`)
  ].join("\n")
}

/**
 * The block diagram as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "block",
  title: titleOf,
  check,
  draw,
  describe
})

// ---------------------------------------------------------------------------------------------- make

/**
 * A block, its id kept as the literal it's written as, so `make` can check a link against it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const block = <const Id extends string>(id: Id, spec: Omit<Block, "type" | "id"> = {}): Block & Readonly<{ id: Id }> => ({ type: "block", id, ...spec })

/**
 * A group of blocks, its own id and its blocks' kept as literals.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const group = <const Id extends string, const Items extends ReadonlyArray<Item>>(
  id: Id,
  spec: Omit<Group, "type" | "id" | "items"> & Readonly<{ items: Items }>
): Group & Readonly<{ id: Id; items: Items }> => ({ type: "group", id, ...spec })

/**
 * Empty cells, `span` of them across.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const space = (span?: number): Space => ({ type: "space", ...(span === undefined ? {} : { span }) })

type IdsOf<I, Depth extends ReadonlyArray<unknown> = []> = Depth["length"] extends 6
  ? never
  : I extends Readonly<{ type: "block"; id: infer Id extends string }> ? Id
  : I extends Readonly<{ type: "group"; id: infer Id extends string; items: ReadonlyArray<infer Kid> }> ? Id | IdsOf<Kid, [...Depth, unknown]>
  : never

/**
 * A block diagram, its links named by ids that have to be blocks or groups of it.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Items extends ReadonlyArray<Item>>(spec: Readonly<{
  title: string
  columns?: number | undefined
  items: Items
  links?: ReadonlyArray<Omit<Link, "from" | "to"> & Readonly<{ from: IdsOf<Items[number]>; to: IdsOf<Items[number]> }>> | undefined
  classes?: Readonly<Record<string, Style>> | undefined
}>): Model => ({
  title: spec.title,
  ...(spec.columns === undefined ? {} : { columns: spec.columns }),
  items: spec.items,
  links: spec.links ?? [],
  classes: spec.classes ?? {}
})
