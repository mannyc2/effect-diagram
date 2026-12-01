/**
 * The use case diagram: actors drawn as figures, use cases as ovals, boundaries around the use cases a system
 * holds, notes, tables of JSON, and the relationships between them. It draws through `Diagram` and
 * `Arrange.draw`, adding a stick figure over each actor and a mark at the ends of a line that isn't an arrow.
 *
 * Labels are drawn through Label.parse, so Markdown in one is formatted. A label written as plain text with
 * asterisks in it is formatted too, since Label.parse has no escape for them.
 *
 * A note is a node named by its words, `note-<label>`, numbered `#2` and on where two notes say the same, and the
 * line to its part is named by its ends, so a note keeps its marks' ids when the notes are written in another order.
 *
 * @since 0.1.0
 */
import { Predicate, Schema } from "effect"
import * as Check from "../internal/kit/Checks.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import type { Diagram, Edge, Group, Node } from "../model/Diagram.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Mark from "../model/Mark.ts"
import type { Box, Of } from "../model/Mark.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const PARTS = ["actors", "useCases", "jsons", "boundaries"]
  const Actor = Schema.Struct({
    id: Schema.NonEmptyString.annotate({ description: "What a relationship names it by" }),
    label: Schema.String,
    kind: Schema.Literals(["normal", "hollow", "awesome", "icon"]).annotate({ description: "How the figure is drawn: plain, hollow, with a filled head, or as an icon" }),
    icon: Schema.optional(Schema.String.annotate({ description: "The icon an icon actor is drawn as in a square frame, such as fa:user, a name with no pack the fa pack's. An actor of another kind draws none, as Mermaid draws none" })),
    business: Schema.Boolean.annotate({ description: "A business actor, drawn with a slash across its head, or into its icon's frame's corner" }),
    stereotype: Schema.optional(Schema.String.annotate({ description: "A word in guillemets over the name, such as Employee" })),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the boundary it's inside", [Draggable.names]: ["boundaries"] })),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("actor"), title: "Actor", description: "Someone or something outside the system that uses it" })
  const UseCase = Schema.Struct({
    id: Schema.NonEmptyString,
    label: Schema.String,
    shape: Schema.Literals(["ellipse", "rect"]),
    business: Schema.Boolean.annotate({ description: "A business use case, drawn with a slash across its oval's end. A box draws none, as Mermaid draws none" }),
    stereotype: Schema.optional(Schema.String),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the boundary it's inside", [Draggable.names]: ["boundaries"] })),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("use-case", { steps: true }), title: "Use case", description: "Something the system does for an actor" })
  const Boundary = Schema.Struct({
    id: Schema.NonEmptyString,
    label: Schema.String,
    kind: Schema.Literals(["rect", "package"]),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("boundary"), title: "Boundary", description: "A frame around the use cases a system holds" })
  const Json = Schema.Struct({
    id: Schema.NonEmptyString,
    json: Schema.String.annotate({ description: "JSON as text, drawn as a table of its leaves" }),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("json"), title: "JSON table", description: "A table of the values of a JSON object" })
  const Note = Schema.Struct({
    target: Schema.String.annotate({ description: "The id of the part it's about", [Draggable.names]: PARTS }),
    label: Schema.String
  }).annotate({ ...Part.named("note"), title: "Note", description: "A note tied to a part by a dotted line" })
  const Relationship = Schema.Struct({
    id: Schema.optional(Schema.NonEmptyString.annotate({ description: "What a style or an animation names it by" })),
    from: Schema.String.annotate({ [Draggable.names]: PARTS }),
    to: Schema.String.annotate({ [Draggable.names]: PARTS }),
    type: Schema.Literals(["association", "include", "extend", "generalization"]),
    arrow: Schema.Literals(["arrow", "back", "line", "circle", "cross", "circle-back", "cross-back"]).annotate({ description: "For an association, where its head goes: at to, at from, nowhere, or a ring or a cross at either end" }),
    label: Schema.optional(Schema.String),
    length: Schema.Finite.annotate({ description: "How many ranks apart its ends are asked to sit" }),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord),
    animation: Schema.optional(Schema.Literals(["on", "fast", "slow"]).annotate({ description: "How its line's dashes march toward its end, as Mermaid moves them: on is fast" }))
  }).annotate({ ...Part.named("relationship"), title: "Relationship", description: "A line between two parts" })
  return Schema.Struct({
    title: Schema.String,
    direction: Common.Direction,
    actors: Schema.Array(Actor),
    useCases: Schema.Array(UseCase),
    boundaries: Schema.Array(Boundary),
    jsons: Schema.Array(Json),
    notes: Schema.Array(Note),
    relationships: Schema.Array(Relationship),
    styles: Schema.Array(Common.styleClass("A set of styles that parts name"))
  }).annotate({ title: "Use case diagram", description: "Actors, the use cases they reach, the boundaries around them, and the relationships between" })
})()
export type Model = typeof Model.Type

/**
 * The way the diagram reads: TB from top to bottom, BT, LR or RL.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = Model["direction"]

/**
 * Inline CSS by property, kept to the ones a style may set: fill, stroke, colour, widths and dashes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Style = StyleClass["style"]

/**
 * The kind of figure an actor is, as Mermaid names it: normal, hollow, awesome or icon.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ActorKind = Actor["kind"]
/**
 * The kind of frame a boundary is, as Mermaid names it: rect or package.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type BoundaryKind = Boundary["kind"]
/**
 * What a relationship means: association, include, extend or generalization, each drawn its own way.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type RelationshipType = Relationship["type"]
/**
 * Where an association's head or mark goes: at `to`, at `from`, or nowhere.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Arrow = Relationship["arrow"]
/**
 * How Mermaid's text animates a relationship's line: on, fast or slow. Its dashes march toward its end, as Mermaid
 * moves them, on as fast.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Animation = NonNullable<Relationship["animation"]>

/**
 * Someone or something outside the system that uses it, drawn as a figure.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Actor = Model["actors"][number]

/**
 * Something the system does for an actor, drawn as an oval or a box.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type UseCase = Model["useCases"][number]

/**
 * A frame around the actors and use cases that name it as their parent.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Boundary = Model["boundaries"][number]

/**
 * A part drawn as a table of a JSON object's values, under its id.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Json = Model["jsons"][number]

/**
 * A note on a part, tied to it by a dotted line.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note = Model["notes"][number]

/**
 * A line between two parts, with what it means and how its ends look.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Relationship = Model["relationships"][number]

/**
 * A set of styles that parts name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type StyleClass = Model["styles"][number]

/**
 * The model in the one order a text of it reads back in: what's outside every boundary first, then each boundary's.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ordered = (model: Model): Model => {
  const scopes: ReadonlyArray<string | undefined> = [undefined, ...model.boundaries.map((boundary) => boundary.id)]
  const known = new Set(model.boundaries.map((boundary) => boundary.id))
  const inScope = (parent: string | undefined, scope: string | undefined): boolean => (parent !== undefined && !known.has(parent) ? scope === undefined : parent === scope)
  return {
    ...model,
    actors: scopes.flatMap((scope) => model.actors.filter((actor) => inScope(actor.parent, scope))),
    useCases: scopes.flatMap((scope) => model.useCases.filter((useCase) => inScope(useCase.parent, scope)))
  }
}

// ---------------------------------------------------------------------------------------------- json

type Tree = null | boolean | number | string | ReadonlyArray<Tree> | Readonly<{ entries: ReadonlyArray<readonly [string, Tree]> }>

/** A JSON string, number, true, false or null, exactly as JSON writes one, so `JSON.parse` reads each it finds. */
const SCALAR = /^(?:"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/

/**
 * JSON read with its keys kept in the order they were written, which `JSON.parse` doesn't do for numbers, or
 * undefined where the text isn't JSON: each part answers undefined for a text it can't read, and the parts above
 * it pass that on.
 */
const parseTree = (text: string): Tree | undefined => {
  let at = 0
  const blank = (): void => {
    while (at < text.length && /\s/.test(text[at] ?? "")) at++
  }
  const value = (): Tree | undefined => {
    blank()
    const c = text[at]
    if (c === "{") {
      at++
      const entries: Array<readonly [string, Tree]> = []
      blank()
      if (text[at] === "}") {
        at++
        return { entries }
      }
      for (;;) {
        blank()
        const key = value()
        if (typeof key !== "string") return undefined
        blank()
        if (text[at++] !== ":") return undefined
        const item = value()
        if (item === undefined) return undefined
        entries.push([key, item])
        blank()
        const next = text[at++]
        if (next === "}") return { entries }
        if (next !== ",") return undefined
      }
    }
    if (c === "[") {
      at++
      const items: Array<Tree> = []
      blank()
      if (text[at] === "]") {
        at++
        return items
      }
      for (;;) {
        const item = value()
        if (item === undefined) return undefined
        items.push(item)
        blank()
        const next = text[at++]
        if (next === "]") return items
        if (next !== ",") return undefined
      }
    }
    const word = SCALAR.exec(text.slice(at))
    if (word === null) return undefined
    at += word[0].length
    const scalar: string | number | boolean | null = JSON.parse(word[0])
    return scalar
  }
  try {
    const tree = value()
    blank()
    return tree !== undefined && at === text.length ? tree : undefined
  } catch {
    // Nested past the stack's depth, the text is refused as one that isn't JSON is.
    return undefined
  }
}

const isEntries = (tree: Tree): tree is Readonly<{ entries: ReadonlyArray<readonly [string, Tree]> }> => Predicate.isObject(tree)

const scalar = (tree: Tree): string => (typeof tree === "string" ? tree : tree === null ? "null" : String(tree))

const isLeaf = (tree: Tree): boolean => tree === null || typeof tree !== "object"

const isArrayTree = (value: Tree): value is ReadonlyArray<Tree> => Array.isArray(value)

/**
 * The rows of a table of JSON: one for each leaf, depth first, with a dotted path for a key.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const jsonRows = (json: string): ReadonlyArray<readonly [string, string]> => {
  const tree = parseTree(json)
  if (tree === undefined) return []
  const rows: Array<readonly [string, string]> = []
  const walk = (current: Tree, path: string): void => {
    if (isArrayTree(current)) {
      if (current.length === 0) rows.push([path, "[]"])
      else if (current.every(isLeaf)) current.forEach((item, index) => rows.push([index === 0 ? path : "", scalar(item)]))
      else current.forEach((item, index) => walk(item, `${path}[${index}]`))
    } else if (isEntries(current)) {
      if (current.entries.length === 0) rows.push([path, "{}"])
      current.entries.forEach(([key, item]) => walk(item, path === "" ? key : `${path}.${key}`))
    } else rows.push([path, scalar(current)])
  }
  walk(tree, "")
  return rows
}

/**
 * The text of an ordered tree, as compact JSON.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const writeJson = (tree: unknown, order: (pointer: string) => ReadonlyArray<string> | undefined, pointer = ""): string => {
  if (Array.isArray(tree)) return `[${tree.map((item, index) => writeJson(item, order, `${pointer}/${index}`)).join(",")}]`
  if (Predicate.isObject(tree)) {
    const keys = order(pointer) ?? Object.keys(tree)
    return `{${keys.filter((key) => Object.prototype.hasOwnProperty.call(tree, key)).map((key) => `${JSON.stringify(key)}:${writeJson(tree[key], order, `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`)}`).join(",")}}`
  }
  return JSON.stringify(tree)
}

// ---------------------------------------------------------------------------------------------- check

/**
 * Everything wrong with the use case diagram, each problem with its fix: an actor, use case, boundary or table named
 * twice, an id two parts share, a parent that isn't a boundary, a relationship or a note whose part doesn't exist, an
 * animated relationship with no id, two relationships with one id, and JSON that can't be read.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const nodeIds = [
    ...model.actors.map((item) => item.id),
    ...model.useCases.map((item) => item.id),
    ...model.jsons.map((item) => item.id)
  ]
  const boundaryIds = model.boundaries.map((item) => item.id)
  const all = [...nodeIds, ...boundaryIds]
  return [
    ...Check.duplicateIds("duplicate-actor", "actors", "actors", model.actors.map((item) => item.id)),
    ...Check.duplicateIds("duplicate-use-case", "useCases", "use cases", model.useCases.map((item) => item.id)),
    ...Check.duplicateIds("duplicate-boundary", "boundaries", "boundaries", boundaryIds),
    ...Check.duplicateIds("duplicate-table", "jsons", "tables", model.jsons.map((item) => item.id)),
    ...nodeIds.flatMap((id, index): ReadonlyArray<Problem.Problem> =>
      nodeIds.indexOf(id) !== index || boundaryIds.includes(id) ? [
        Problem.make({ code: "shared-id", path: "actors", what: `"${id}" is the id of two parts`, why: "A relationship that names it could mean either", fix: `Rename one, such as \`"${id}-2"\`` })
      ] : []
    ).slice(0, 1),
    ...[...model.actors.map((item, index) => ({ item, path: `actors[${index}].parent` })), ...model.useCases.map((item, index) => ({ item, path: `useCases[${index}].parent` }))].flatMap(({ item, path }): ReadonlyArray<Problem.Problem> =>
      item.parent === undefined || boundaryIds.includes(item.parent) ? [] : [
        Check.missing("missing-boundary", path, "a boundary", `"${item.id}" is inside the boundary "${item.parent}", and no boundary has that id`, item.parent, boundaryIds)
      ]
    ),
    ...model.relationships.flatMap((relationship, index): ReadonlyArray<Problem.Problem> => [
      ...(all.includes(relationship.from) ? [] : [
        Check.missing("missing-part", `relationships[${index}].from`, "a part", `The relationship to "${relationship.to}" starts at "${relationship.from}", and nothing has that id`, relationship.from, all)
      ]),
      ...(all.includes(relationship.to) ? [] : [
        Check.missing("missing-part", `relationships[${index}].to`, "a part", `The relationship from "${relationship.from}" goes to "${relationship.to}", and nothing has that id`, relationship.to, all)
      ]),
      ...(relationship.animation !== undefined && relationship.id === undefined ? [
        Problem.make({
          code: "animation-without-id",
          path: `relationships[${index}].animation`,
          what: `The relationship from "${relationship.from}" to "${relationship.to}" is animated and has no id`,
          why: "A text can only animate a line it has named",
          fix: "Give the relationship an id"
        })
      ] : [])
    ]),
    ...model.relationships.flatMap((relationship, index): ReadonlyArray<Problem.Problem> =>
      relationship.id !== undefined && model.relationships.findIndex((other) => other.id === relationship.id) !== index ? [
        Problem.make({
          code: "duplicate-relationship-id",
          path: `relationships[${index}].id`,
          what: `Two relationships have the id "${relationship.id}"`,
          why: "A style or an animation can't tell which it names",
          fix: "Rename one"
        })
      ] : []
    ),
    ...model.notes.flatMap((note, index): ReadonlyArray<Problem.Problem> =>
      all.includes(note.target) ? [] : [
        Check.missing("missing-part", `notes[${index}].target`, "a part", `The note "${note.label}" is about "${note.target}", and nothing has that id`, note.target, all)
      ]
    ),
    ...model.jsons.flatMap((item, index): ReadonlyArray<Problem.Problem> =>
      parseTree(item.json) === undefined ? [
        Problem.make({
          code: "bad-json",
          path: `jsons[${index}].json`,
          what: `The JSON of "${item.id}" can't be read`,
          why: "A table is drawn from it",
          fix: "Write it as JSON, with its keys in quotes"
        })
      ] : []
    )
  ]
}

// ---------------------------------------------------------------------------------------------- diagram

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

const textOf = (label: string, stereotype: string | undefined): string => (stereotype === undefined ? label : `«${stereotype}»\n${label}`)

/** Where a place the graph names in a part is in the model: a use case's words over its name are its stereotype, and a table's name its id and its rows its JSON. */
const fields = (of: Of): Of => {
  const [list, , field] = of
  if (list === "useCases" && field === "note") return [...of.slice(0, 2), "stereotype"]
  if (list === "jsons" && field === "label") return [...of.slice(0, 2), "id"]
  if (list === "jsons" && field === "rows") return [...of.slice(0, 2), "json"]
  return of
}

/**
 * The use case diagram as the library's graph: its actors, use cases, tables and notes as nodes, its boundaries as
 * groups, and its relationships and notes' ties as edges, with the actors drawn as figures, and where each part is in
 * the model.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toDiagram = (model: Model) => {
  const boundaryIds = new Set(model.boundaries.map((item) => item.id))
  const place = (parent: string | undefined) => (parent !== undefined && boundaryIds.has(parent) ? { group: parent } : {})
  const classOf = (classes: ReadonlyArray<string>, fallback: string): string => classes.find((name) => NAME.test(name)) ?? fallback
  const actors = model.actors.map((item): Node => {
    const style = GraphDraw.styled(model.styles, ["default", ...item.classes], item.style)
    return { id: item.id, label: textOf(item.label, item.stereotype), kind: classOf(item.classes, `actor-${item.kind}`), ...place(item.parent), ...(style === undefined ? {} : { style }) }
  })
  const useCases = model.useCases.map((item): Node => {
    const style = GraphDraw.styled(model.styles, ["default", ...item.classes], item.style)
    return {
      id: item.id,
      label: item.label,
      ...(item.stereotype === undefined ? {} : { note: `«${item.stereotype}»` }),
      kind: classOf(item.classes, item.shape === "rect" ? "rect" : "ellipse"),
      shape: item.shape === "rect" ? "rect" : "ellipse",
      ...place(item.parent),
      ...(style === undefined ? {} : { style })
    }
  })
  const jsons = model.jsons.map((item): Node => {
    const style = GraphDraw.styled(model.styles, ["default", ...item.classes], item.style)
    const rows = jsonRows(item.json)
    return {
      id: item.id,
      label: item.id,
      kind: classOf(item.classes, "json"),
      shape: "rect",
      ...(rows.length === 0 ? {} : { rows: [rows.map((cells) => ({ cells }))] }),
      ...(style === undefined ? {} : { style })
    }
  })
  const noteIds = Parts.named(model.notes.map((item) => item.label)).map((name) => `note-${name}`)
  const notes = model.notes.map((item, index): Node => ({ id: noteIds[index] ?? `note-${index}`, label: item.label, kind: "note", shape: "rect" }))
  const nodes = [...actors, ...useCases, ...jsons, ...notes]
  const edges: Array<Edge> = []
  const edgePaths: Array<ReadonlyArray<string | number>> = []
  model.relationships.forEach((item, index) => {
    const base = { label: item.type === "include" || item.type === "extend" ? `«${item.type}»` : item.label }
    const out = (edge: Edge): void => {
      edges.push({ ...edge, ...(base.label === undefined ? {} : { label: base.label }) })
      edgePaths.push(["relationships", index])
    }
    if (item.type === "include" || item.type === "extend") out({ from: item.from, to: item.to, line: "dotted", arrow: "end" })
    else if (item.type === "generalization") out({ from: item.from, to: item.to, line: "solid", arrow: "none", ends: { end: "triangle" } })
    else if (item.arrow === "back") out({ from: item.from, to: item.to, line: "solid", arrow: "none", ends: { start: "open" } })
    else if (item.arrow === "line") out({ from: item.from, to: item.to, line: "solid", arrow: "none" })
    else if (item.arrow === "circle" || item.arrow === "cross") out({ from: item.from, to: item.to, line: "solid", arrow: "none", ends: { end: item.arrow } })
    else if (item.arrow === "circle-back") out({ from: item.from, to: item.to, line: "solid", arrow: "none", ends: { start: "circle" } })
    else if (item.arrow === "cross-back") out({ from: item.from, to: item.to, line: "solid", arrow: "none", ends: { start: "cross" } })
    else out({ from: item.from, to: item.to, line: "solid", arrow: "end" })
  })
  model.notes.forEach((item, index) => {
    edges.push({ from: noteIds[index] ?? `note-${index}`, to: item.target, line: "dotted", arrow: "none" })
    edgePaths.push(["notes", index])
  })
  const groups: Array<Group> = model.boundaries.map((item) => ({ id: item.id, label: item.label, kind: classOf(item.classes, `boundary-${item.kind}`) }))
  const diagram: Diagram = {
    title: model.title,
    nodes,
    edges,
    ...(groups.length === 0 ? {} : { groups }),
    layout: { type: "flow", direction: GraphDraw.flowOf(model.direction) }
  }
  const figures = new Set(model.actors.map((item) => item.id))
  return {
    diagram,
    figures,
    paths: [
      ...model.actors.map((_, index): ReadonlyArray<string | number> => ["actors", index]),
      ...model.useCases.map((_, index): ReadonlyArray<string | number> => ["useCases", index]),
      ...model.jsons.map((_, index): ReadonlyArray<string | number> => ["jsons", index]),
      ...model.notes.map((_, index): ReadonlyArray<string | number> => ["notes", index])
    ],
    edgePaths,
    groupPaths: model.boundaries.map((_, index): ReadonlyArray<string | number> => ["boundaries", index])
  }
}

// ---------------------------------------------------------------------------------------------- words

const VERBS: Readonly<Record<RelationshipType, string>> = {
  association: "is connected to",
  include: "includes",
  extend: "extends",
  generalization: "is a kind of"
}

const titleOf = (model: Model): string => Prose.titleOf("Use case diagram", model.title)

/**
 * The use case diagram in words, as Markdown: its title, the way it reads, its counts, each boundary with what it
 * holds, each relationship, and each note.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const names = new Map([...model.actors, ...model.useCases, ...model.boundaries].map((item) => [item.id, Label.decode(item.label)] as const))
  model.jsons.forEach((item) => names.set(item.id, Label.decode(item.id)))
  const nameOf = (id: string): string => names.get(id) ?? id
  const counts = [
    `${model.actors.length} ${model.actors.length === 1 ? "actor" : "actors"}`,
    `${model.useCases.length} ${model.useCases.length === 1 ? "use case" : "use cases"}`,
    `${model.relationships.length} ${model.relationships.length === 1 ? "relationship" : "relationships"}`
  ]
  return [
    Prose.heading(titleOf(model)),
    "",
    `Use case diagram, read ${GraphDraw.directionWords(model.direction)}: ${counts.join(", ")}.`,
    ...(model.boundaries.length === 0 ? [] : ["", "Boundaries:", ...model.boundaries.map((boundary) => {
      const held = [...model.actors, ...model.useCases].filter((item) => item.parent === boundary.id).map((item) => Label.decode(item.label))
      return `- ${Label.decode(boundary.label)}${held.length === 0 ? "" : `: ${held.join(", ")}`}`
    })]),
    ...(model.relationships.length === 0 ? [] : ["", "Relationships:", ...model.relationships.map((item) => {
      const label = item.type === "association" && item.label !== undefined && !Label.blank(item.label) ? ` (${Label.decode(item.label)})` : ""
      return `- ${nameOf(item.from)} ${item.type === "association" && item.arrow === "back" ? "is reached from" : VERBS[item.type]} ${nameOf(item.to)}${label}.`
    })]),
    ...(model.notes.length === 0 ? [] : ["", "Notes:", ...model.notes.map((note) => `- ${nameOf(note.target)}: ${Label.decode(note.label).replace(/\s*\n\s*/g, " ")}`)])
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------- figures

/** The height of the figure over an actor's name. */
const FIGURE = 44

/**
 * Mermaid's hollow actor's body, from the shoulders down, as one outline: in its figure's own units, the middle at 0 and
 * the head's top at -36, 64 above the feet.
 */
const HOLLOW = [[-22, -10], [22, -10], [22, 0], [6, 0], [22, 17], [13, 28], [0, 13], [-13, 28], [-22, 17], [-6, 0], [-22, 0]] as const

/**
 * Mermaid's business slash across a head of radius `r` about (cx, cy): a chord rising to the right at 60 degrees, its
 * middle 0.6 of the radius below and right of the head's.
 */
const chord = (cx: number, cy: number, r: number): Mark.Shape => {
  const [dx, dy] = [Math.cos(Math.PI / 3), -Math.sin(Math.PI / 3)]
  const [mx, my, half] = [cx - 0.6 * r * dy, cy + 0.6 * r * dx, 0.8 * r]
  return Mark.Path.line([{ x: mx - half * dx, y: my - half * dy }, { x: mx + half * dx, y: my + half * dy }])
}

/**
 * An actor's figure at the top of its box: a stick figure of a head, filled for an awesome actor, a body, arms and
 * legs; a hollow actor's, its head and its body each an outline with nothing filled; or an icon actor's icon in a
 * square frame, the page's drawing of it by the name Mermaid looks it up by, or a question mark where the page has
 * none, as Mermaid draws its unknown icon. A business actor's has a slash across its head or into its frame's corner.
 * Each as Mermaid draws it.
 */
const figure = (actor: Actor, icons: Label.Icons | undefined) => (box: Box, _words: Box | undefined, of: Of): ReadonlyArray<Mark.Mark> => {
  const x = box.x + box.width / 2
  const top = box.y + 2
  const unit = (FIGURE - 4) / 10
  // Mermaid's figure is 64 high from the head's top to the feet, where the stick figure is 10 units.
  const scale = (unit * 10) / 64
  const part = (suffix: string, shape: Mark.Shape): Mark.Mark => ({ id: `node:${actor.id}:figure:${suffix}`, role: "node-figure", of, shape, stroke: "line", strokeWidth: 1.5 })
  // The figure's parts, and the line a business actor's slash takes across it.
  const drawn = (): readonly [ReadonlyArray<Mark.Mark>, Mark.Shape] => {
    if (actor.kind === "icon") {
      // A frame 52 square and its icon 42, about 34 under the head's top. A name with no pack is the fa pack's.
      const [side, middle] = [52 * scale, top + 34 * scale]
      const name = actor.icon === undefined ? undefined : actor.icon.includes(":") ? actor.icon : `fa:${actor.icon}`
      const own = name === undefined ? undefined : Label.icon(name, icons, 42 * scale)
      const words = own ?? Label.layout("?", { size: Math.round(42 * scale * 0.8) })
      // The slash runs from inside the frame to its top right corner.
      const slash = Mark.Path.line([{ x: x + 12 * scale, y: top + 28 * scale }, { x: x + 26 * scale, y: top + 10 * scale }])
      return [[
        { ...part("frame", { type: "box", x: x - side / 2, y: middle - side / 2, width: side, height: side, radius: 4 * scale }), fill: "bg" },
        Text.mark(`node:${actor.id}:icon`, "node-icon", actor.icon === undefined ? of : [...of, "icon"], words, { x, middle, round: false, fill: own === undefined ? "muted" : "fg", title: actor.icon })
      ], slash]
    }
    if (actor.kind === "hollow") {
      return [[
        part("head", { type: "ellipse", cx: x, cy: top + 13 * scale, rx: 9 * scale, ry: 9 * scale }),
        part("body", Mark.Path.polygon(HOLLOW.map(([across, down]) => ({ x: x + across * scale, y: top + (down + 36) * scale }))))
      ], chord(x, top + 13 * scale, 9 * scale)]
    }
    return [[
      { ...part("head", { type: "ellipse", cx: x, cy: top + unit * 1.5, rx: unit * 1.5, ry: unit * 1.5 }), fill: actor.kind === "awesome" ? "line" : "bg" },
      part("body", Mark.Path.line([{ x, y: top + unit * 3 }, { x, y: top + unit * 6.5 }])),
      part("arms", Mark.Path.line([{ x: x - unit * 2.2, y: top + unit * 4.4 }, { x: x + unit * 2.2, y: top + unit * 4.4 }])),
      part("legs", Mark.Path.line([{ x: x - unit * 2, y: top + unit * 10 }, { x, y: top + unit * 6.5 }, { x: x + unit * 2, y: top + unit * 10 }]))
    ], chord(x, top + unit * 1.5, unit * 1.5)]
  }
  const [parts, slash] = drawn()
  return actor.business ? [...parts, { ...part("business", slash), of: [...of, "business"] }] : parts
}

/**
 * A business use case's slash, as Mermaid draws one across its oval: from the bottom just past its words to the top
 * just short of its end, 2 in from each.
 */
const slash = (useCase: UseCase) => (box: Box, words: Box | undefined, of: Of): ReadonlyArray<Mark.Mark> => {
  const [rx, ry, cx, cy] = [box.width / 2, box.height / 2, box.x + box.width / 2, box.y + box.height / 2]
  const [from, to] = [(words?.width ?? 0) / 2 + 2, rx - 2]
  const on = (across: number): number => ry * Math.sqrt(Math.max(0, 1 - (across / rx) ** 2))
  return [{ id: `node:${useCase.id}:business`, role: "node-detail", of: [...of, "business"], shape: Mark.Path.line([{ x: cx + from, y: cy + on(from) }, { x: cx + to, y: cy - on(to) }]), stroke: "line" }]
}

// ---------------------------------------------------------------------------------------------- the type

/**
 * The use case diagram as a type of the graph family: its name, title, check and words, and the graph its drawing is
 * laid out as.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = GraphDraw.type({
  name: "usecase",
  title: titleOf,
  check,
  graph: (model, options) => {
    const built = toDiagram(model)
    return {
      diagram: built.diagram,
      options: {
        measure: options?.measure,
        effort: options?.effort,
        icons: options?.icons,
        math: options?.math,
        figures: built.figures,
        marching: new Map(model.relationships.flatMap((item, index) => (item.animation === undefined ? [] : [[index, item.animation === "slow" ? "slow" : "fast"] as const]))),
        over: new Map([
          ...model.actors.map((actor) => [actor.id, figure(actor, options?.icons)] as const),
          ...model.useCases.flatMap((useCase) => (useCase.business && useCase.shape === "ellipse" ? [[useCase.id, slash(useCase)] as const] : []))
        ]),
        size: (node) => {
          const base = GraphDraw.sizeOf({ ...node, kind: undefined }, options?.measure, { icons: options?.icons, math: options?.math })
          if (built.figures.has(node.id)) return { width: Math.max(64, base.width), height: base.height + FIGURE }
          return undefined
        },
        paths: { nodes: built.paths, edges: built.edgePaths, groups: built.groupPaths, fields }
      }
    }
  },
  describe
})

// ---------------------------------------------------------------------------------------------- make

type Parts = Readonly<{ classes?: ReadonlyArray<string>; style?: Style }>

/**
 * What `make` takes: the actors, use cases, boundaries and tables by id, and the notes and relationships, which name
 * them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<A extends string, U extends string, B extends string = never, J extends string = never> = Readonly<{
  title?: string
  direction?: Direction
  actors?: { readonly [K in A]: Parts & Readonly<{ label?: string; kind?: ActorKind; icon?: string; business?: boolean; stereotype?: string; parent?: NoInfer<B> }> }
  useCases?: { readonly [K in U]: Parts & Readonly<{ label?: string; shape?: "ellipse" | "rect"; business?: boolean; stereotype?: string; parent?: NoInfer<B> }> }
  boundaries?: { readonly [K in B]: Parts & Readonly<{ label?: string; kind?: BoundaryKind }> }
  jsons?: { readonly [K in J]: Parts & Readonly<{ json: string }> }
  notes?: ReadonlyArray<Readonly<{ target: NoInfer<A> | NoInfer<U> | NoInfer<B> | NoInfer<J>; label: string }>>
  relationships?: ReadonlyArray<Readonly<{
    id?: string
    from: NoInfer<A> | NoInfer<U> | NoInfer<B> | NoInfer<J>
    to: NoInfer<A> | NoInfer<U> | NoInfer<B> | NoInfer<J>
    type?: RelationshipType
    arrow?: Arrow
    label?: string
    length?: number
    classes?: ReadonlyArray<string>
    style?: Style
    animation?: Animation
  }>>
  styles?: Readonly<Record<string, Style>>
}>

const entries = <K extends string, T>(record: Readonly<Record<K, T>> | undefined): ReadonlyArray<readonly [K, T]> => {
  if (record === undefined) return []
  const out: Array<readonly [K, T]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * A use case diagram from its parts, in which a wrong id doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const A extends string = never, const U extends string = never, const B extends string = never, const J extends string = never>(spec: Spec<A, U, B, J>): Model =>
  ordered({
    title: spec.title ?? "",
    direction: spec.direction ?? "LR",
    actors: entries(spec.actors).map(([id, item]): Actor => ({
      id,
      label: item.label ?? id,
      kind: item.kind ?? "normal",
      ...(item.icon === undefined ? {} : { icon: item.icon }),
      business: item.business ?? false,
      ...(item.stereotype === undefined ? {} : { stereotype: item.stereotype }),
      ...(item.parent === undefined ? {} : { parent: item.parent }),
      classes: item.classes ?? [],
      ...(item.style === undefined ? {} : { style: item.style })
    })),
    useCases: entries(spec.useCases).map(([id, item]): UseCase => ({
      id,
      label: item.label ?? id,
      shape: item.shape ?? "ellipse",
      business: item.business ?? false,
      ...(item.stereotype === undefined ? {} : { stereotype: item.stereotype }),
      ...(item.parent === undefined ? {} : { parent: item.parent }),
      classes: item.classes ?? [],
      ...(item.style === undefined ? {} : { style: item.style })
    })),
    boundaries: entries(spec.boundaries).map(([id, item]): Boundary => ({
      id,
      label: item.label ?? id,
      kind: item.kind ?? "rect",
      classes: item.classes ?? [],
      ...(item.style === undefined ? {} : { style: item.style })
    })),
    jsons: entries(spec.jsons).map(([id, item]): Json => ({
      id,
      json: item.json,
      classes: item.classes ?? [],
      ...(item.style === undefined ? {} : { style: item.style })
    })),
    notes: (spec.notes ?? []).map((note) => ({ target: note.target, label: note.label })),
    relationships: (spec.relationships ?? []).map((item): Relationship => ({
      ...(item.id === undefined ? {} : { id: item.id }),
      from: item.from,
      to: item.to,
      type: item.type ?? "association",
      arrow: item.arrow ?? "arrow",
      ...(item.label === undefined ? {} : { label: item.label }),
      length: item.length ?? 1,
      classes: item.classes ?? [],
      ...(item.style === undefined ? {} : { style: item.style }),
      ...(item.animation === undefined ? {} : { animation: item.animation })
    })),
    styles: Object.entries(spec.styles ?? {}).map(([id, style]) => ({ id, style }))
  })
