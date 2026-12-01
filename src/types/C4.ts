/**
 * A C4 diagram: the people, systems, containers and components of a piece of software, the boundaries around
 * them, and the relations between them. It's placed by the library's grid arrangement, boundary by boundary,
 * and drawn through `Diagram` and the graph family's drawer, with its own marks: a person's head and shoulders,
 * a database's cylinder, a queue's tube.
 *
 * @since 0.1.0
 */
import { Option, Result, Schema } from "effect"
import type { Diagram, Edge, Group, Node, Style } from "../model/Diagram.ts"
import { Style as DiagramStyle } from "../internal/model/DiagramSchema.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Check from "../internal/kit/Checks.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Grid from "../internal/draw/Grid.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Layout from "../internal/layout/Layout.ts"
import * as Mark from "../model/Mark.ts"
import type { Picture, Words } from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as Paint from "../picture/Paint.ts"
import * as PictureOf from "../picture/Picture.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Stack from "../internal/types/chart/Stack.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Id = Schema.NonEmptyString
  const WordsSchema = (description: string) => Schema.optional(Schema.String.annotate({ description }))
  const Level = Schema.Literals(["context", "container", "component", "dynamic", "deployment"]).annotate({
    description: "Which of the C4 model's diagrams it is: how much it shows"
  })
  const Kind = Schema.Literals(["person", "system", "container", "component"]).annotate({
    description: "What an element is in the software's own terms"
  })
  const Element = Schema.Struct({
    id: Id,
    label: Schema.String.annotate({ description: "The element's name" }),
    kind: Kind,
    variant: Schema.optional(Schema.Literals(["database", "queue"]).annotate({ description: "database is drawn as a cylinder and queue as a tube" })),
    external: Schema.optional(Schema.Boolean.annotate({ description: "Outside the software the diagram is about" })),
    technology: WordsSchema("What it is built with, such as Java, Spring MVC"),
    description: WordsSchema("What it does, in a sentence"),
    tags: WordsSchema("Tags, comma between"),
    link: WordsSchema("Where pressing the element goes"),
    boundary: Schema.optional(Id.annotate({ description: "The id of the boundary it sits in. Left out, it sits at the top", [Draggable.names]: ["boundaries"] })),
    style: Schema.optional(DiagramStyle)
  }).annotate({ ...Part.named("element", { steps: true }), title: "Element", description: "A person, system, container or component" })
  const Boundary = Schema.Struct({
    id: Id,
    label: Schema.String.annotate({ description: "The boundary's name, written at the top of its frame" }),
    kind: Schema.Literals(["enterprise", "system", "container", "boundary", "node"]).annotate({ description: "What the boundary encloses" }),
    node: WordsSchema("A deployment node's own word for what it is"),
    technology: WordsSchema("The type the boundary says it is"),
    description: WordsSchema("What it encloses, in a sentence"),
    tags: WordsSchema("Tags, comma between"),
    link: WordsSchema("Where pressing the boundary goes"),
    boundary: Schema.optional(Id.annotate({ description: "The id of the boundary this one sits inside", [Draggable.names]: ["boundaries"] })),
    style: Schema.optional(DiagramStyle)
  }).annotate({ ...Part.named("boundary"), title: "Boundary", description: "A frame around elements and other boundaries" })
  const Relation = Schema.Struct({
    from: Id.annotate({ description: "The id of the element or boundary the relation leaves", [Draggable.names]: ["elements", "boundaries"] }),
    to: Id.annotate({ description: "The id of the element or boundary the relation reaches", [Draggable.names]: ["elements", "boundaries"] }),
    label: Schema.String.annotate({ description: "What the relation is, such as Uses or Sends e-mails to" }),
    technology: WordsSchema("How it happens, such as HTTPS or SMTP"),
    description: WordsSchema("More about it, in a sentence"),
    both: Schema.optional(Schema.Boolean.annotate({ description: "A relation that reads both ways" })),
    way: Schema.optional(Schema.Literals(["up", "down", "left", "right", "back"]).annotate({ description: "The way the line is meant to run" })),
    style: Schema.optional(DiagramStyle)
  }).annotate({ ...Part.named("relation"), title: "Relation", description: "What one element or boundary does with another" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The drawing's name, read out by screen readers" }),
    level: Level,
    elements: Schema.Array(Element),
    boundaries: Schema.Array(Boundary),
    relations: Schema.Array(Relation),
    elementsInRow: Common.PositiveInt.annotate({ description: "How many elements a row of a boundary holds" }),
    boundariesInRow: Common.PositiveInt.annotate({ description: "How many boundaries a row of a boundary holds" })
  }).annotate({ title: "C4", description: "The people, systems, containers and components of a piece of software, the boundaries around them, and how they relate" })
})()
export type Model = typeof Model.Type

/**
 * Which of Mermaid's diagrams the text is: the header says how much it shows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Level = Model["level"]

/**
 * What an element is in the software's own terms.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = Element["kind"]

/**
 * A person, system, container or component, with its name, what it's built with and does, and the boundary it's in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Element = Model["elements"][number]

/**
 * What a boundary encloses: an enterprise, a system, a container, a plain boundary or a deployment node.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type BoundaryKind = Boundary["kind"]

/**
 * A frame around elements and other boundaries, by what it encloses, with its name written at the top.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Boundary = Model["boundaries"][number]

/**
 * What one element or boundary does with another, drawn as a line between them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Relation = Model["relations"][number]

// ---------------------------------------------------------------------------------------------- check


const isCount = (value: number): boolean => Number.isInteger(value) && value >= 1

const checkModel = (model: Model): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const seen = new Map<string, string>()
  const note = (id: string, path: string): void => {
    const was = seen.get(id)
    if (was !== undefined) out.push(Problem.make({ code: "duplicate-id", path, what: `"${id}" names both ${was} and this`, why: "A relation can only end at one of them", fix: "Rename one of them" }))
    else seen.set(id, path)
  }
  model.elements.forEach((element, index) => note(element.id, `elements[${index}]`))
  model.boundaries.forEach((boundary, index) => note(boundary.id, `boundaries[${index}]`))
  const boundaries = new Map(model.boundaries.map((boundary) => [boundary.id, boundary.boundary] as const))
  // A boundary named that isn't one, changed to the nearest of the boundaries it could sit in, where one is near.
  const around = (id: string | undefined, path: string, who: string, inside?: string): void => {
    if (id !== undefined && !boundaries.has(id)) {
      const near = Problem.closest(id, [...boundaries.keys()].filter((each) => inside === undefined || !Check.inside(each, inside, boundaries)))
      out.push(Problem.make({
        code: "unknown-boundary",
        path,
        what: `${who} sits in "${id}", which isn't a boundary`,
        why: "It has no frame to be drawn in",
        fix: Option.match(near, {
          onNone: () => `Name one of the boundaries: ${[...boundaries.keys()].slice(0, 8).join(", ")}`,
          onSome: (name) => `Change it to \`"${name}"\`, or add a boundary with the id \`"${id}"\``
        }),
        change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
      }))
    }
  }
  model.elements.forEach((element, index) => around(element.boundary, `elements[${index}].boundary`, `"${element.id}"`))
  model.boundaries.forEach((boundary, index) => {
    around(boundary.boundary, `boundaries[${index}].boundary`, `"${boundary.id}"`, boundary.id)
    if (Check.reachesCycle(boundary.id, boundaries)) {
      out.push(Problem.make({
        code: "boundary-cycle",
        path: `boundaries[${index}].boundary`,
        what: `"${boundary.id}" sits inside itself`,
        why: "A frame can't hold the frame it's in",
        fix: `Take "${boundary.id}" out of "${boundary.boundary}"`
      }))
    }
  })
  model.relations.forEach((relation, index) => {
    for (const end of ["from", "to"] as const) {
      if (!seen.has(relation[end])) {
        const path = `relations[${index}].${end}`
        const near = Problem.closest(relation[end], [...seen.keys()])
        out.push(Problem.make({
          code: "unknown-end",
          path,
          what: `The relation's ${end} "${relation[end]}" is neither an element nor a boundary`,
          why: "There's nowhere to draw that end",
          fix: Option.match(near, {
            onNone: () => `Name an element or boundary: ${[...seen.keys()].slice(0, 8).join(", ")}`,
            onSome: (name) => `Change it to \`"${name}"\`, or add an element with the id \`"${relation[end]}"\``
          }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
        }))
      }
    }
    if (relation.from === relation.to) {
      out.push(Problem.make({
        code: "self-edge",
        severity: "warning",
        path: `relations[${index}]`,
        what: `The relation from "${relation.from}" goes back to it`,
        why: "Drawn in rows, a relation is a line between two boxes, so this one is left out",
        fix: "Remove it, or say it in the element's description"
      }))
    }
  })
  if (!isCount(model.elementsInRow)) out.push(Problem.make({
    code: "bad-row",
    path: "elementsInRow",
    what: `${model.elementsInRow} elements in a row`,
    why: "A row holds a whole number of elements, one or more",
    fix: "Give it 1 or more"
  }))
  if (!isCount(model.boundariesInRow)) out.push(Problem.make({
    code: "bad-row",
    path: "boundariesInRow",
    what: `${model.boundariesInRow} boundaries in a row`,
    why: "A row holds a whole number of boundaries, one or more",
    fix: "Give it 1 or more"
  }))
  return out
}

// ---------------------------------------------------------------------------------------------- lower

const WIDTH = 216
const MIN_HEIGHT = 64
const PAD = 14
const PERSON = 40
const CYLINDER = 24

type Lowered = Readonly<{
  diagram: Diagram
  root: Grid.Grid
  lifts: ReadonlyArray<Readonly<{ from?: string; to?: string }>>
  /** Each line's relation, by its place among the model's: a relation that would run from a part to itself is no line. */
  relations: ReadonlyArray<number>
}>

/**
 * A technology as it is drawn, in brackets, where it draws something: its words, or an icon the page draws. None
 * where nothing would be left between them, as an icon alone the page has no drawing for.
 */
const bracketed = (text: string | undefined, icons: Label.Icons | undefined): string | undefined => (Stack.draws(text, icons) ? `[${text}]` : undefined)

/** A boundary's name as it is drawn: its label, and its technology in brackets where that draws something with the page's icons. */
const named = (boundary: Boundary, icons?: Label.Icons): string => {
  const technology = bracketed(boundary.technology, icons)
  return technology === undefined ? boundary.label : `${boundary.label} ${technology}`
}

/** A relation's words as they are drawn: its label, and its technology in brackets where that draws something with the page's icons. */
const relationWords = (relation: Relation, icons?: Label.Icons): string => {
  const technology = bracketed(relation.technology, icons)
  return `${relation.label}${technology === undefined ? "" : ` ${technology}`}`
}

/** A technology in words: none where it is an icon alone, brackets and all, as a label of one is no label. */
const technologyOf = (text: string | undefined): string | undefined => (text === undefined || Label.blank(text) ? undefined : text)

/** The words a relation is said by: its label, and its technology in brackets where that has a word. */
const relationSaid = (relation: Relation): string => (technologyOf(relation.technology) === undefined ? relation.label : relationWords(relation))

/**
 * The ends of a relation the way its arrow reads. `Rel_Back(a, b)` is written from the element its head is at,
 * as C4-PlantUML draws `a <-- b`, so it runs from b to a.
 */
const endsOf = (relation: Relation): Readonly<{ from: string; to: string }> =>
  relation.way === "back" ? { from: relation.to, to: relation.from } : { from: relation.from, to: relation.to }

/**
 * What a screen reader calls a relation's line, wide or stacked, as `GraphMarks.lineName` calls one: by its
 * words, or by the parts it is written between, a boundary by its name where the drawing runs the line to the
 * first element inside it.
 */
const lineNameOf = (diagram: Diagram, relation: Relation): string => GraphMarks.lineName(diagram, { ...endsOf(relation), label: relationSaid(relation) })

/**
 * The model as the graph the layout places, and the grids that place it: in each boundary its elements in rows, then
 * its boundaries in rows. Its words are drawn with the page's icons, where it has them.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lower = (model: Model, icons?: Label.Icons): Lowered => {
  const nodes: Array<Node> = model.elements.map((element): Node => ({
    id: element.id,
    label: element.label,
    kind: element.kind,
    shape: element.kind === "person" ? "rounded" : element.variant === "database" ? "cylinder" : element.variant === "queue" ? "stadium" : "rounded",
    ...(element.boundary === undefined ? {} : { group: element.boundary }),
    ...(element.link === undefined ? {} : { link: element.link }),
    ...(element.style === undefined ? {} : { style: element.style })
  }))
  const groups: Array<Group> = model.boundaries.map((boundary): Group => ({
    id: boundary.id,
    label: named(boundary, icons),
    kind: boundary.kind,
    ...(boundary.boundary === undefined ? {} : { group: boundary.boundary })
  }))
  const boundaryIds = new Set(groups.map((group) => group.id))
  const memberOf = (boundary: string): ReadonlyArray<string> => [
    ...model.elements.filter((element) => element.boundary === boundary).map((element) => element.id),
    ...model.boundaries.filter((other) => other.boundary === boundary).flatMap((other) => memberOf(other.id))
  ]
  const lifts: Array<{ from?: string; to?: string }> = []
  const relations: Array<number> = []
  const edges: Array<Edge> = model.relations.flatMap((relation, index): ReadonlyArray<Edge> => {
    const ends = endsOf(relation)
    const from = boundaryIds.has(ends.from) ? memberOf(ends.from)[0] : ends.from
    const to = boundaryIds.has(ends.to) ? memberOf(ends.to)[0] : ends.to
    if (from === undefined || to === undefined || from === to) return []
    relations.push(index)
    lifts.push({
      ...(boundaryIds.has(ends.from) ? { from: ends.from } : {}),
      ...(boundaryIds.has(ends.to) ? { to: ends.to } : {})
    })
    const label = relationWords(relation, icons)
    return [{
      from,
      to,
      ...(label === "" ? {} : { label }),
      ...(relation.both === true ? { arrow: "both" as const } : {}),
      ...(relation.style === undefined ? {} : { style: relation.style })
    }]
  })
  const hold = (boundary: string | undefined, frame: string | undefined): Grid.Grid => {
    const mine = model.elements.filter((element) => element.boundary === boundary)
    const inner = model.boundaries.filter((other) => other.boundary === boundary)
    const parts: Array<Grid.Item> = []
    if (mine.length > 0) parts.push(Grid.grid(mine.map((element) => Grid.node(element.id)), { columns: Math.max(1, model.elementsInRow) }))
    if (inner.length > 0) parts.push(Grid.grid(inner.map((other) => hold(other.id, other.id)), { columns: Math.max(1, model.boundariesInRow) }))
    return Grid.grid(parts, { columns: 1, ...(frame === undefined ? {} : { frame }) })
  }
  // A line the layout runs to an element in a boundary's place is named for the boundary, as the flowchart and the
  // block diagram name a line to a group.
  const lines = GraphMarks.namedAsWritten(edges, (at) => lifts[at])
  return { diagram: { title: model.title, nodes, edges: lines, ...(groups.length === 0 ? {} : { groups }) }, root: hold(undefined, undefined), lifts, relations }
}

// ---------------------------------------------------------------------------------------------- draw

type Words4 = Readonly<{ tag: Words; label: Words; technology: Words | undefined; description: Words | undefined }>

const TAG: Readonly<Record<Kind, string>> = { person: "person", system: "software system", container: "container", component: "component" }

/** An element's words in a card `width` across, its label, technology and description drawn with the page's icons and formulas. */
const wordsOf = (element: Element, measure: Measure.Measure | undefined, width: number, resolve: Label.Resolve = {}): Words4 => {
  const inner = Math.max(40, width - PAD * 2)
  const kind = `${element.external === true ? "external " : ""}${element.variant === "database" ? `${element.kind} database` : element.variant === "queue" ? `${element.kind} queue` : TAG[element.kind]}`
  const text = (value: string | undefined, options: Label.Options): Words | undefined =>
    value === undefined || value === "" ? undefined : Label.layout(value, { ...options, maxWidth: inner, measure, ...resolve })
  return {
    tag: Label.layout(`\u00ab${kind}\u00bb`, { size: 11, maxWidth: inner, measure }),
    label: Label.layout(element.label, { size: 14, maxWidth: inner, measure, weight: 600, ...resolve }),
    technology: text(bracketed(element.technology, resolve.icons), { size: 12 }),
    description: text(element.description, { size: 12 })
  }
}

const textHeight = (words: Words4): number =>
  words.tag.height + words.label.height + (words.technology?.height ?? 0) + (words.description === undefined ? 0 : words.description.height + 4)

const capOf = (element: Element): number => (element.kind === "person" ? PERSON : element.variant === "database" ? CYLINDER : 0)

const sizesOf = (model: Model, measure: Measure.Measure | undefined, resolve: Label.Resolve): Readonly<Record<string, Readonly<{ width: number; height: number }>>> => {
  const out: Record<string, Readonly<{ width: number; height: number }>> = {}
  for (const element of model.elements) {
    const words = wordsOf(element, measure, WIDTH, resolve)
    const widest = Math.max(words.tag.width, words.label.width, words.technology?.width ?? 0, words.description?.width ?? 0)
    out[element.id] = {
      width: Math.max(WIDTH, Math.ceil(widest + PAD * 2) + (element.variant === "queue" ? 28 : 0)),
      height: Math.max(MIN_HEIGHT, Math.ceil(textHeight(words) + PAD * 2 + capOf(element)))
    }
  }
  return out
}

/**
 * The C4 diagram as the graph GraphDraw draws: placed boundary by boundary in its grids, each element's card sized by
 * its words, a relation to a boundary joining the boundary, the cards and relations painted, and each mark at the
 * part of the model it draws. A node is an element and a group a boundary, in their order, and an edge the relation
 * `relations` says, of those that run between two parts.
 */
const graphOf = (model: Model, options: Type.Drawing | undefined): Readonly<{ diagram: Diagram; options: GraphDraw.Options }> => {
  const measure = options?.measure
  const resolve: Label.Resolve = { icons: options?.icons, math: options?.math }
  const { diagram, root, lifts, relations } = lower(model, resolve.icons)
  const sizes = sizesOf(model, measure, resolve)
  return {
    diagram,
    options: {
      measure,
      ...resolve,
      arrange: ({ pill }) => {
        // Room between two boxes, across and down, for the pill a line's words are drawn in, as a flow keeps it, and the
        // arrow's heads either side of it.
        const gapX = Math.max(48, Math.ceil((pill?.width ?? 0) + 2 * Geometry.ARROW.length + 8))
        const gapY = Math.max(64, Math.ceil(Math.max(Layout.PILL.height, pill?.height ?? 0) + 2 * Geometry.ARROW.length + 40))
        return Grid.nested(root, { evenRows: true, lifts, node: { width: WIDTH, height: MIN_HEIGHT }, gapX, gapY, pad: 20, header: 32, margin: 24 })
      },
      size: (node) => sizes[node.id],
      sizes: options?.sizes,
      lifts,
      paint: (picture) => painted(model, picture, measure, resolve),
      paths: { nodes: model.elements.map((_, index): Mark.Of => ["elements", index]), edges: relations.map((relation): Mark.Of => ["relations", relation]), groups: model.boundaries.map((_, index): Mark.Of => ["boundaries", index]) }
    }
  }
}

/**
 * Everything wrong with the model, and then with how it comes out: a line through an element, words on a line,
 * frames that touch, each at the element, boundary or relation it is about.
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

/** The tone of an element's outline and fill, and the ink of its words. */
const toneOf = (element: Element): Readonly<{ fill: string; stroke: string; ink: string; muted: string }> => {
  if (element.external === true) return { fill: "raised", stroke: "line", ink: "fg", muted: "muted" }
  if (element.kind === "person") return { fill: Paint.series(10), stroke: Paint.series(10), ink: "on-accent", muted: "on-accent" }
  if (element.kind === "system") return { fill: Paint.series(0), stroke: Paint.series(0), ink: "on-accent", muted: "on-accent" }
  if (element.kind === "container") return { fill: "bg", stroke: Paint.series(0), ink: "fg", muted: "muted" }
  return { fill: "bg", stroke: Paint.series(4), ink: "fg", muted: "muted" }
}

const textMark = (id: string, of: Mark.Of, box: Mark.Box, words: Words, ink: string, fill: string): Mark.Mark => ({
  id,
  role: "node-label",
  of,
  shape: { type: "text", ...box },
  fill,
  ink,
  words,
  card: true
})

/** An element's card in a box: its outline painted by its kind, a person's head, a queue's cap, and its words. */
const elementMarks = (element: Element, index: number, mark: Mark.Mark, measure: Measure.Measure | undefined, resolve: Label.Resolve): ReadonlyArray<Mark.Mark> => {
  const tone = toneOf(element)
  const box = Mark.shapeBox(mark.shape)
  const words = wordsOf(element, measure, box.width, resolve)
  const cap = capOf(element)
  const body = { x: box.x + PAD, y: box.y + cap + (box.height - cap - textHeight(words)) / 2, width: box.width - PAD * 2 - (element.variant === "queue" ? 28 : 0), height: 0 }
  let top = body.y
  const parts: Array<Mark.Mark> = []
  const add = (suffix: string, part: Words | undefined, ink: string, extra = 0): void => {
    if (part === undefined) return
    parts.push(textMark(`${mark.id}:${suffix}`, ["elements", index], { ...body, y: top + extra, height: part.height }, part, ink, ink))
    top += part.height + extra
  }
  add("tag", words.tag, tone.muted)
  add("label", words.label, tone.ink)
  add("technology", words.technology, tone.muted)
  add("description", words.description, tone.muted, 4)
  const details: Array<Mark.Mark> = []
  if (element.kind === "person") {
    details.push({
      id: `${mark.id}:head`,
      role: "node-detail",
      of: ["elements", index],
      shape: { type: "ellipse", cx: box.x + box.width / 2, cy: box.y + 18, rx: 11, ry: 11 },
      fill: tone.fill === "raised" ? "bg" : "on-accent",
      stroke: tone.stroke,
      card: true
    })
  }
  if (element.variant === "queue") {
    details.push({
      id: `${mark.id}:cap`,
      role: "node-detail",
      of: ["elements", index],
      shape: { type: "path", segments: Mark.Path.arc(box.x + box.width - box.height / 2 - 4, box.y + box.height / 2, box.height / 4, 0, 180, true, box.height / 2) },
      stroke: tone.ink === "on-accent" ? "on-accent" : tone.stroke,
      card: true
    })
  }
  return [
    { ...mark, of: ["elements", index], fill: tone.fill, stroke: tone.stroke, ...(element.external === true ? { dash: "dashed" as const } : {}) },
    ...details,
    ...parts
  ]
}

/**
 * A relation's mark in the colours Mermaid's `UpdateRelStyle` gives it: `stroke` is its line's and its heads', and
 * `color` its words'. Coloured words are a mark of their own over the label's box, as an element's words are,
 * since a box's style paints the box and not its words.
 */
const coloured = (mark: Mark.Mark, style: Style | undefined): ReadonlyArray<Mark.Mark> => {
  const stroke = style?.["stroke"]
  const color = style?.["color"]
  if (mark.role === "line") {
    const { style: _whole, ...line } = mark
    return [stroke === undefined ? line : { ...line, style: { stroke } }]
  }
  if (mark.role === "arrow" && stroke !== undefined) return [{ ...mark, style: { fill: stroke } }]
  if (mark.role === "label" && color !== undefined && mark.words !== undefined) {
    const { words, ...box } = mark
    return [box, { id: `${mark.id}:words`, role: "label", of: mark.of, shape: { type: "text", ...Mark.shapeBox(mark.shape) }, fill: "fg", words, style: { fill: color } }]
  }
  return [mark]
}

/**
 * The graph's marks as C4 draws them: each element's card, each relation's line, heads and words in its colours,
 * called for the parts it is written between as the stack calls it, and each boundary's frame dashed.
 */
const painted = (model: Model, picture: Picture, measure: Measure.Measure | undefined, resolve: Label.Resolve): Picture => {
  const { diagram, relations } = lower(model)
  const elements = new Map<string, { element: Element; index: number }>(model.elements.map((element, index) => [`node:${element.id}`, { element, index }] as const))
  const called = (mark: Mark.Mark): Mark.Mark => {
    const [part, at] = mark.of
    const relation = mark.role === "line" && part === "edges" && typeof at === "number" ? model.relations[relations[at] ?? -1] : undefined
    return relation === undefined ? mark : { ...mark, name: lineNameOf(diagram, relation) }
  }
  // The layout draws a relation's line with the relation's style. Its heads and words take theirs from it, by the
  // line's place among the drawing's lines.
  const styles = new Map<string | number | undefined, Style>()
  for (const mark of picture.marks) if (mark.role === "line" && mark.style !== undefined) styles.set(mark.of[1], mark.style)
  const marks = picture.marks.flatMap((mark): ReadonlyArray<Mark.Mark> => {
    if (mark.of[0] === "edges") return coloured(mark, styles.get(mark.of[1])).map(called)
    const found = elements.get(mark.id)
    if (found !== undefined && mark.role === "node" && mark.shape.type !== "text") return elementMarks(found.element, found.index, mark, measure, resolve)
    if (mark.role === "node-label" || mark.role === "node-note") {
      return elements.has(mark.id.replace(/:(label|note)$/, "")) ? [] : [mark]
    }
    if (mark.role === "frame") return [{ ...mark, dash: "dashed" as const, stroke: "muted" }]
    return [mark]
  })
  return { ...picture, marks }
}

/**
 * The C4 diagram for a room too narrow for its drawing, as a stack: each element's card in one column, as the
 * wide drawing paints it, each boundary a dashed frame around what it holds, and each relation said under the
 * element it leaves, "→ Bank account, Pakistan, holds". A relation from a boundary is said under its first card.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stackOf = (model: Model, measure?: Measure.Measure, resolve: Label.Resolve = {}): Stack.Stack => {
  const { diagram, relations } = lower(model)
  // A relation the wide drawing draws no line for, as one from a boundary to what it holds, is named by its ends.
  const ids = Stack.lineIds(diagram.edges, model.relations.map((relation, index) => {
    const edge = relations.indexOf(index)
    return edge === -1 ? endsOf(relation) : edge
  }))
  const names = new Map<string, string>([
    ...model.elements.map((element) => [element.id, element.label] as const),
    ...model.boundaries.map((boundary) => [boundary.id, named(boundary, resolve.icons)] as const)
  ])
  const firstOf = (id: string): string | undefined =>
    model.elements.some((element) => element.id === id)
      ? id
      : (model.elements.find((element) => element.boundary === id)?.id ?? model.boundaries.filter((other) => other.boundary === id).map((other) => firstOf(other.id)).find((found) => found !== undefined))
  return {
    cards: model.elements.map((element, index): Stack.Card => ({
      id: `node:${element.id}`,
      ...(element.boundary === undefined ? {} : { group: element.boundary }),
      draw: ({ x, y, width }) => {
        const words = wordsOf(element, measure, width, resolve)
        const height = Math.max(MIN_HEIGHT, Math.ceil(textHeight(words) + PAD * 2 + capOf(element)))
        const mark: Mark.Mark = { id: `node:${element.id}`, role: "node", of: ["elements", index], shape: { type: "box", x, y, width, height, radius: 12 }, press: true, card: true }
        return { height, marks: elementMarks(element, index, mark, measure, resolve) }
      }
    })),
    lines: model.relations.flatMap((relation, index): ReadonlyArray<Stack.Line> => {
      const ends = endsOf(relation)
      const from = firstOf(ends.from)
      if (from === undefined) return []
      const label = relationWords(relation, resolve.icons)
      const end = names.get(ends.to) ?? ends.to
      return [{
        id: ids[index] ?? "",
        from: `node:${from}`,
        to: `node:${ends.to}`,
        end,
        ...(label === "" ? {} : { label }),
        of: ["relations", index],
        way: relation.both === true ? "both" : "to",
        name: lineNameOf(diagram, relation)
      }]
    }),
    groups: model.boundaries.map((boundary, index) => ({ id: boundary.id, label: named(boundary, resolve.icons), of: ["boundaries", index], labelOf: ["boundaries", index, "label"], ...(boundary.boundary === undefined ? {} : { group: boundary.boundary }), dashed: true }))
  }
}

/**
 * The stack's marks with each relation's line saying what it joins, as the wide drawing's does: the parts it is
 * written between, an element or a boundary. So a pinned card lights its lines in a narrow room as in a wide one,
 * whether the stack draws a line as an arrow or says it under its card.
 */
const stackJoined = (model: Model, marks: ReadonlyArray<Mark.Mark>): ReadonlyArray<Mark.Mark> => {
  const partOf = (id: string): Mark.Of => {
    const element = model.elements.findIndex((each) => each.id === id)
    return element >= 0 ? ["elements", element] : ["boundaries", model.boundaries.findIndex((each) => each.id === id)]
  }
  return marks.map((mark) => {
    const relation = mark.role === "line" && mark.of[0] === "relations" && typeof mark.of[1] === "number" ? model.relations[mark.of[1]] : undefined
    if (relation === undefined) return mark
    const ends = endsOf(relation)
    return { ...mark, joins: [partOf(ends.from), partOf(ends.to)] }
  })
}

/**
 * The C4 diagram's forms by room: drawn, and the stack, in any room the drawing doesn't fit across even with one
 * element to a row.
 */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "drawn", set: {} }, Forming.fallback({ name: "stack", set: {} })]

/**
 * The diagram drawn in the form its options name (`Type.At`'s `form`): as a stack; or drawn, as where they name
 * none, as its rows say where that fits its room, else with fewer elements to a row, down to one, the first that fits.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const draw = (model: Model, options?: Type.Drawing): Picture => {
  const room = options?.room
  const resolve: Label.Resolve = { icons: options?.icons, math: options?.math }
  if (options?.form === "stack") {
    const stacked = Stack.draw(stackOf(model, options.measure, resolve), { room: room ?? 0, measure: options.measure, ...resolve })
    // In the order of the drawing's keys, as the stack was spread over it before, so a picture's JSON is as it was.
    return { title: titleOf(model), width: stacked.width, height: stacked.height, marks: stackJoined(model, stacked.marks), description: describe(model) }
  }
  const most = Math.max(1, Math.floor(model.elementsInRow))
  let first: Picture | undefined
  let last: Picture | undefined
  for (let inRow = most; inRow >= 1; inRow--) {
    const tried = inRow === most ? model : { ...model, elementsInRow: inRow }
    const wide = Result.match(GraphDraw.draw(graphOf(tried, options)), {
      onFailure: () => undefined,
      onSuccess: (picture) => ({ ...picture, title: titleOf(model), description: describe(model) })
    })
    if (wide === undefined) return first ?? PictureOf.empty(titleOf(model))
    first ??= wide
    last = wide
    if (room === undefined || wide.width <= room) return wide
  }
  return last ?? PictureOf.empty(titleOf(model))
}

// ---------------------------------------------------------------------------------------------- describe

/** What Mermaid's docs call a C4 diagram of each level. */
const LEVEL_NAMES: Readonly<Record<Level, string>> = {
  context: "C4 system context diagram",
  container: "C4 container diagram",
  component: "C4 component diagram",
  dynamic: "C4 dynamic diagram",
  deployment: "C4 deployment diagram"
}

/**
 * The C4 diagram's title as words say it, or where it has none that says something, the name of its level, as each
 * type names one: its words say the level nowhere else.
 */
const titleOf = (model: Model): string => Prose.titleOf(LEVEL_NAMES[model.level], model.title)

/**
 * The C4 diagram in words, as Markdown: its title, each element with its kind and technology under the boundary it's
 * in, and each relation.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const labels = new Map<string, string>([...model.elements.map((element) => [element.id, Label.decode(element.label)] as const), ...model.boundaries.map((boundary) => [boundary.id, Label.decode(boundary.label)] as const)])
  const name = (id: string): string => labels.get(id) ?? id
  const said = (element: Element): string => {
    const kind = `${element.external === true ? "external " : ""}${element.variant ?? ""} ${element.kind}`.replace(/\s+/g, " ").trim()
    const made = technologyOf(element.technology)
    const technology = made === undefined ? "" : `, ${Label.decode(made)}`
    const description = element.description === undefined || Label.blank(element.description) ? "" : `: ${Label.decode(element.description)}`
    return `${Label.decode(element.label)} (${kind}${technology})${description}`
  }
  const inside = (boundary: string | undefined, depth: number): ReadonlyArray<string> => {
    const pad = "  ".repeat(depth)
    return [
      ...model.elements.filter((element) => element.boundary === boundary).map((element) => `${pad}- ${said(element)}`),
      ...model.boundaries.filter((other) => other.boundary === boundary).flatMap((other) => [`${pad}- ${Label.decode(technologyOf(other.technology) === undefined ? other.label : named(other))}`, ...inside(other.id, depth + 1)])
    ]
  }
  return [
    Prose.heading(titleOf(model)),
    "",
    ...inside(undefined, 0),
    ...(model.relations.length === 0 ? [] : [""]),
    ...model.relations.map((relation) => {
      const words = relationSaid(relation)
      const said = Label.blank(words) ? "" : `: ${Label.decode(words)}`
      return `- ${name(endsOf(relation).from)} ${relation.both === true ? "and" : "to"} ${name(endsOf(relation).to)}${said}${relation.both === true ? " (both ways)" : ""}`
    })
  ].join("\n")
}

/**
 * The C4 diagram as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "c4",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe
})

// ---------------------------------------------------------------------------------------------- make

type ElementSpec<Bid extends string> = Omit<Element, "id" | "boundary"> & Readonly<{ boundary?: Bid }>
type BoundarySpec<Bid extends string> = Omit<Boundary, "id" | "boundary"> & Readonly<{ boundary?: Bid }>
type RelationSpec<Id extends string> = Omit<Relation, "from" | "to"> & Readonly<{ from: Id; to: Id }>

/**
 * A C4 diagram, with each element, boundary and relation named by an id that has to exist.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Bid extends string = never>(spec: Readonly<{
  title: string
  level?: Level | undefined
  elements: { readonly [K in Id]: ElementSpec<NoInfer<Bid>> }
  boundaries?: { readonly [K in Bid]: BoundarySpec<NoInfer<Bid>> } | undefined
  relations?: ReadonlyArray<RelationSpec<NoInfer<Id> | NoInfer<Bid>>> | undefined
  elementsInRow?: number | undefined
  boundariesInRow?: number | undefined
}>): Model => ({
  title: spec.title,
  level: spec.level ?? "context",
  elements: Object.entries<ElementSpec<Bid>>(spec.elements).map(([id, element]) => ({ id, ...element })),
  boundaries: Object.entries<BoundarySpec<Bid>>(spec.boundaries ?? {}).map(([id, boundary]) => ({ id, ...boundary })),
  relations: spec.relations ?? [],
  elementsInRow: spec.elementsInRow ?? 4,
  boundariesInRow: spec.boundariesInRow ?? 2
})
