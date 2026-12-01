/**
 * The class diagram: classes with their attributes and methods, the relations between them, namespaces that
 * group classes, and notes. A relation says what it is by what each end is drawn as: a triangle for
 * inheritance, a diamond for aggregation, a filled one for composition. It draws through `Diagram` and
 * `Arrange.draw`, adding compartments of members, the ends of each relation and the counts beside them.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Check from "../internal/kit/Checks.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import type { Diagram, Edge, Group, Node } from "../model/Diagram.ts"
import type { Of } from "../model/Mark.ts"
import { parseGenericTypes } from "../internal/types/ClassGenerics.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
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
  const Member = Schema.Struct({
    name: Schema.String.annotate({ description: "An attribute as written, such as `String name`, or a method's name, such as `deposit`" }),
    kind: Schema.Literals(["attribute", "method"]),
    visibility: Schema.optional(Schema.Literals(["+", "-", "#", "~"]).annotate({ description: "+ public, - private, # protected, ~ package" })),
    parameters: Schema.optional(Schema.String.annotate({ description: "A method's parameters as written, such as `amount, date`" })),
    type: Schema.optional(Schema.String.annotate({ description: "A method's return type" })),
    classifier: Schema.optional(Schema.Literals(["static", "abstract"]).annotate({ description: "static is drawn underlined, abstract in italics" }))
  }).annotate({ title: "Member", description: "An attribute or a method of a class" })
  const ClassBox = Schema.Struct({
    id: Schema.NonEmptyString,
    label: Schema.String.annotate({ description: "What the class is called, which is its id until it's given a name" }),
    generic: Schema.optional(Schema.String.annotate({ description: "The type a generic class takes, such as `Shape` for `Square<Shape>`" })),
    kind: Schema.optional(Schema.Literals(["class", "lollipop"]).annotate({ description: "lollipop is the circle an interface is drawn as, labelled with its name" })),
    annotations: Schema.Array(Schema.String).annotate({ description: "Words drawn in guillemets over the name, such as interface or abstract" }),
    attributes: Schema.Array(Member.annotate(Part.named("attribute"))),
    methods: Schema.Array(Member.annotate(Part.named("method"))),
    classes: Schema.Array(Schema.String).annotate({ description: "The ids of the styles the class takes" }),
    style: Schema.optional(Common.StyleRecord),
    link: Schema.optional(Schema.Struct({
      href: Schema.String,
      tooltip: Schema.optional(Schema.String),
      target: Schema.optional(Schema.String)
    }).annotate({ description: "Where pressing the class goes" })),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the namespace it's in", [Draggable.names]: ["namespaces"] }))
  }).annotate({ ...Part.named("class", { steps: true }), title: "Class", description: "A class, with its attributes and methods" })
  const End = Schema.Literals(["none", "arrow", "triangle", "diamond", "filled-diamond"]).annotate({
    description: "none; arrow; triangle for inheritance and realization; diamond for aggregation; filled-diamond for composition"
  })
  const Relation = Schema.Struct({
    from: Schema.String.annotate({ description: "The id of the class at the start of the line", [Draggable.names]: ["classes"] }),
    to: Schema.String.annotate({ description: "The id of the class at its end", [Draggable.names]: ["classes"] }),
    start: End.annotate({ description: "What the line's end at `from` is drawn as" }),
    end: End.annotate({ description: "What the line's end at `to` is drawn as" }),
    line: Schema.Literals(["solid", "dashed"]).annotate({ description: "dashed for a dependency or a realization" }),
    label: Schema.optional(Schema.String.annotate({ description: "What the relation is, such as places or contains" })),
    startLabel: Schema.optional(Schema.String.annotate({ description: "A count beside the `from` end, such as 1 or 0..*" })),
    endLabel: Schema.optional(Schema.String.annotate({ description: "A count beside the `to` end" }))
  }).annotate({ ...Part.named("relation"), title: "Relation", description: "A line between two classes, with what each end means" })
  const Note = Schema.Struct({
    id: Schema.String,
    text: Schema.String,
    class: Schema.optional(Schema.String.annotate({ description: "The id of the class the note is for", [Draggable.names]: ["classes"] })),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the namespace it's in", [Draggable.names]: ["namespaces"] }))
  }).annotate({ ...Part.named("note"), title: "Note" })
  const Namespace = Schema.Struct({
    id: Schema.NonEmptyString,
    label: Schema.String,
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the namespace it's inside", [Draggable.names]: ["namespaces"] }))
  }).annotate({ ...Part.named("namespace"), title: "Namespace", description: "A frame drawn around the classes that name it as their parent" })
  return Schema.Struct({
    title: Schema.String,
    direction: Common.Direction,
    classes: Schema.Array(ClassBox),
    relations: Schema.Array(Relation),
    notes: Schema.Array(Note),
    namespaces: Schema.Array(Namespace),
    styles: Schema.Array(Common.styleClass("A set of styles that classes name"))
  }).annotate({ title: "Class diagram", description: "Classes with their members, the relations between them, namespaces and notes" })
})()
export type Model = typeof Model.Type

/**
 * The way the class diagram reads: TB from top to bottom, BT, LR or RL.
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
 * Who can see a member: + public, - private, # protected, ~ package.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Visibility = NonNullable<Member["visibility"]>

/**
 * An attribute or a method of a class, as written, with who can see it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Member = ClassBox["attributes"][number]

/**
 * A class, with its attributes and methods, its annotations, its styles and link, and the namespace it's in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ClassBox = Model["classes"][number]

/**
 * What an end of a relation is drawn as: none, an arrow, a triangle, a diamond or a filled diamond.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type End = Relation["end"]

/**
 * A line between two classes, with what each end means and the words on and beside it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Relation = Model["relations"][number]

/**
 * A note's words, for the class it names, in the namespace it's in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note = Model["notes"][number]

/**
 * A frame drawn around the classes that name it as their parent.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Namespace = Model["namespaces"][number]

/**
 * A set of styles that classes name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type StyleClass = Model["styles"][number]

/**
 * A member as it's written in a class: `+deposit(amount) bool`, or `int age`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const memberText = (member: Member): string =>
  `${member.visibility ?? ""}${parseGenericTypes(member.name)}${member.kind === "method" ? `(${parseGenericTypes(member.parameters ?? "")})` : ""}${member.kind === "method" && member.type !== undefined && member.type !== "" ? ` : ${parseGenericTypes(member.type)}` : ""}`.trim()

const nameOf = (box: ClassBox): string => `${box.label}${box.generic === undefined || box.generic === "" ? "" : `<${parseGenericTypes(box.generic)}>`}`

/** A class's name in words: with its generic where that has a word, as a generic of an icon alone is none. */
const nameSaid = (box: ClassBox): string => Label.decode(box.generic !== undefined && Label.blank(box.generic) ? box.label : nameOf(box))

/** A member in words, as it's written, with a type of an icon alone said as none. */
const memberSaid = (member: Member): string => Label.decode(memberText(member.type !== undefined && Label.blank(member.type) ? { ...member, type: "" } : member))

/**
 * The model in the one order a text of it reads back in: the classes and notes outside any namespace, then
 * each namespace's own, namespaces in turn with the ones inside them after; interfaces last, and the notes
 * numbered in that order.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ordered = (model: Model): Model => {
  const spaces = (id: string | undefined): ReadonlyArray<Namespace> =>
    model.namespaces.filter((space) => space.parent === id).flatMap((space) => [space, ...spaces(space.id)])
  const scopes: ReadonlyArray<string | undefined> = [undefined, ...spaces(undefined).map((space) => space.id)]
  const known = new Set(model.namespaces.map((space) => space.id))
  const inScope = (parent: string | undefined, scope: string | undefined): boolean => (parent !== undefined && !known.has(parent) ? scope === undefined : parent === scope)
  const classes = [
    ...scopes.flatMap((scope) => model.classes.filter((box) => box.kind !== "lollipop" && inScope(box.parent, scope))),
    ...model.classes.filter((box) => box.kind === "lollipop")
  ]
  const notes = scopes.flatMap((scope) => model.notes.filter((note) => inScope(note.parent, scope))).map((note, index) => ({ ...note, id: `note${index}` }))
  const same = classes.length === model.classes.length && notes.length === model.notes.length
  return same ? { ...model, classes, notes, namespaces: spaces(undefined).length === model.namespaces.length ? spaces(undefined) : model.namespaces } : model
}

// ---------------------------------------------------------------------------------------------- check

/**
 * Everything wrong with the class diagram, each problem with its fix: a class, namespace or style named twice, a
 * namespace inside itself, and a class, namespace, relation or note that names a class or namespace that isn't one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const ids = model.classes.map((box) => box.id)
  const known = new Set(ids)
  const spaces = model.namespaces.map((space) => space.id)
  const parentOf = new Map(model.namespaces.map((space) => [space.id, space.parent]))
  const styleIds = model.styles.map((item) => item.id)
  return [
    ...Check.duplicateIds("duplicate-class", "classes", "classes", ids),
    ...Check.duplicateIds("duplicate-namespace", "namespaces", "namespaces", spaces),
    ...Check.duplicateIds("duplicate-style", "styles", "styles", styleIds),
    ...model.classes.flatMap((box, index): ReadonlyArray<Problem.Problem> => [
      ...(box.parent === undefined || spaces.includes(box.parent) ? [] : [
        Check.missing("missing-namespace", `classes[${index}].parent`, "a namespace", `"${box.id}" is in the namespace "${box.parent}", and no namespace has that id`, box.parent, spaces)
      ])
    ]),
    ...model.namespaces.flatMap((space, index): ReadonlyArray<Problem.Problem> => [
      ...(space.parent === undefined || spaces.includes(space.parent) ? [] : [
        Check.missing("missing-namespace", `namespaces[${index}].parent`, "a namespace", `The namespace "${space.id}" is in "${space.parent}", and no namespace has that id`, space.parent, spaces)
      ]),
      ...(Check.loops(space.id, parentOf) ? [
        Problem.make({
          code: "inside-itself",
          path: `namespaces[${index}].parent`,
          what: `The namespace "${space.id}" is inside itself, by way of its parents`,
          why: "It could never be drawn",
          fix: "Move it out of the namespace it's inside"
        })
      ] : [])
    ]),
    ...model.relations.flatMap((relation, index): ReadonlyArray<Problem.Problem> => [
      ...(known.has(relation.from) ? [] : [
        Check.missing("missing-class", `relations[${index}].from`, "a class", `The relation to "${relation.to}" starts at "${relation.from}", and no class has that id`, relation.from, ids)
      ]),
      ...(known.has(relation.to) ? [] : [
        Check.missing("missing-class", `relations[${index}].to`, "a class", `The relation from "${relation.from}" goes to "${relation.to}", and no class has that id`, relation.to, ids)
      ])
    ]),
    ...model.notes.flatMap((note, index): ReadonlyArray<Problem.Problem> => [
      ...(note.class === undefined || known.has(note.class) ? [] : [
        Check.missing("missing-class", `notes[${index}].class`, "a class", `The note is for "${note.class}", and no class has that id`, note.class, ids)
      ]),
      ...(note.parent === undefined || spaces.includes(note.parent) ? [] : [
        Check.missing("missing-namespace", `notes[${index}].parent`, "a namespace", `The note is in the namespace "${note.parent}", and no namespace has that id`, note.parent, spaces)
      ])
    ])
  ]
}

// ---------------------------------------------------------------------------------------------- diagram

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

/**
 * Where a place the graph names in a class or a note is in the model: a row of the first compartment is an attribute
 * and of the second a method, a compartment's rule the compartment, the words over a class's name its annotations,
 * and a note's words its text.
 */
const fields = (of: Of): Of => {
  const [list, , field, compartment, row] = of
  if (list === "classes" && field === "rows") return [...of.slice(0, 2), compartment === 0 ? "attributes" : "methods", ...(row === undefined ? [] : [row])]
  if (list === "classes" && field === "note") return [...of.slice(0, 2), "annotations"]
  if (list === "notes" && field === "label") return [...of.slice(0, 2), "text"]
  return of
}

/**
 * A class diagram's model as the graph that draws it, with where each part came from and what a graph can't hold.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toDiagram = (model: Model) => {
  const nodes: Array<Node> = []
  const paths: Array<ReadonlyArray<string | number>> = []
  const spaceIds = new Set(model.namespaces.map((space) => space.id))
  model.classes.forEach((box, index) => {
    const style = GraphDraw.styled(model.styles, box.classes, box.style)
    const kind = box.classes.find((name) => NAME.test(name))
    const rows = [box.attributes, box.methods].map((members) => members.map((member) => ({
      cells: [memberText(member)],
      ...(member.classifier === undefined ? {} : { kind: member.classifier === "abstract" ? "abstract" : "static" })
    })))
    const hasMembers = box.attributes.length + box.methods.length > 0
    nodes.push({
      id: box.id,
      label: nameOf(box),
      ...(box.annotations.length === 0 ? {} : { note: box.annotations.map((word) => `«${word}»`).join(" ") }),
      ...(box.kind === "lollipop" ? { kind: "lollipop" } : kind === undefined ? {} : { kind }),
      ...(hasMembers ? { rows } : {}),
      ...(box.parent !== undefined && spaceIds.has(box.parent) ? { group: box.parent } : {}),
      ...(style === undefined ? {} : { style }),
      ...(box.link === undefined ? {} : { link: box.link.href, ...(box.link.tooltip === undefined ? {} : { tooltip: box.link.tooltip }) })
    })
    paths.push(["classes", index])
  })
  const edges: Array<Edge> = []
  const edgePaths: Array<ReadonlyArray<string | number>> = []
  const labels: Array<{ edge: number; start?: string; end?: string }> = []
  model.relations.forEach((relation, index) => {
    const ends = { start: relation.start, end: relation.end }
    if (relation.startLabel !== undefined || relation.endLabel !== undefined) {
      labels.push({
        edge: edges.length,
        ...(relation.startLabel === undefined ? {} : { start: relation.startLabel }),
        ...(relation.endLabel === undefined ? {} : { end: relation.endLabel })
      })
    }
    edges.push({
      from: relation.from,
      to: relation.to,
      ...(relation.label === undefined || relation.label === "" ? {} : { label: relation.label }),
      line: relation.line,
      arrow: "none",
      ...(relation.start === "none" && relation.end === "none" ? {} : { ends })
    })
    edgePaths.push(["relations", index])
  })
  model.notes.forEach((note, index) => {
    const id = note.id
    nodes.push({ id, label: note.text, kind: "note", ...(note.parent !== undefined && spaceIds.has(note.parent) ? { group: note.parent } : {}) })
    paths.push(["notes", index])
    if (note.class !== undefined) {
      edges.push({ from: id, to: note.class, line: "dotted", arrow: "none" })
      edgePaths.push(["notes", index])
    }
  })
  const groups: Array<Group> = model.namespaces.map((space) => ({
    id: space.id,
    label: space.label,
    ...(space.parent === undefined ? {} : { group: space.parent })
  }))
  const diagram: Diagram = {
    title: model.title,
    nodes,
    edges,
    ...(groups.length === 0 ? {} : { groups }),
    layout: { type: "flow", direction: GraphDraw.flowOf(model.direction) }
  }
  return { diagram, paths, edgePaths, groupPaths: model.namespaces.map((_, index): ReadonlyArray<string | number> => ["namespaces", index]), labels }
}

// ---------------------------------------------------------------------------------------------- words

const relationSaid = (relation: Relation, nameOfId: (id: string) => string): string => {
  const from = nameOfId(relation.from)
  const to = nameOfId(relation.to)
  const dashed = relation.line === "dashed"
  const [a, b, start, end] = [from, to, relation.start, relation.end]
  const has = (kind: End): boolean => start === kind || end === kind
  const subject = start === "none" || start === "arrow" ? a : b
  const object = subject === a ? b : a
  let text: string
  if (has("triangle")) text = dashed ? `${subject} realizes ${object}` : `${subject} inherits from ${object}`
  else if (has("filled-diamond")) text = `${object} is composed of ${subject}`
  else if (has("diamond")) text = `${object} aggregates ${subject}`
  else if (end === "arrow" || start === "arrow") text = dashed ? `${end === "arrow" ? a : b} depends on ${end === "arrow" ? b : a}` : `${end === "arrow" ? a : b} is associated with ${end === "arrow" ? b : a}`
  else text = dashed ? `${a} is loosely linked to ${b}` : `${a} is linked to ${b}`
  const counts = relation.startLabel === undefined && relation.endLabel === undefined ? "" : ` (${[relation.startLabel === undefined ? undefined : `${a}: ${Label.decode(relation.startLabel)}`, relation.endLabel === undefined ? undefined : `${b}: ${Label.decode(relation.endLabel)}`].filter((part) => part !== undefined).join(", ")})`
  return `${text}${relation.label === undefined || Label.blank(relation.label) ? "" : `, ${Label.decode(relation.label)}`}${counts}.`
}

const titleOf = (model: Model): string => Prose.titleOf("Class diagram", model.title)

/**
 * The class diagram in words, as Markdown: its title, the way it reads, each class with its members, each relation,
 * and each note.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const names = new Map(model.classes.map((box) => [box.id, nameSaid(box)]))
  const nameOfId = (id: string): string => names.get(id) ?? id
  const real = model.classes.filter((box) => box.kind !== "lollipop")
  const counts = [
    `${real.length} ${real.length === 1 ? "class" : "classes"}`,
    `${model.relations.length} ${model.relations.length === 1 ? "relation" : "relations"}`
  ]
  return [
    Prose.heading(titleOf(model)),
    "",
    `Class diagram, read ${GraphDraw.directionWords(model.direction)}: ${counts.join(" and ")}.`,
    ...(model.classes.length === 0 ? [] : ["", "Classes:", ...model.classes.map((box) => {
      const words = [
        ...(box.annotations.length === 0 ? [] : [box.annotations.map(Label.decode).join(", ")]),
        ...(box.attributes.length === 0 ? [] : [`attributes ${box.attributes.map(memberSaid).join("; ")}`]),
        ...(box.methods.length === 0 ? [] : [`methods ${box.methods.map(memberSaid).join("; ")}`])
      ]
      const space = box.parent === undefined ? "" : ` (in ${Label.decode(model.namespaces.find((item) => item.id === box.parent)?.label ?? box.parent)})`
      return `- ${nameSaid(box)}${box.kind === "lollipop" ? " (an interface)" : ""}${space}${words.length === 0 ? "" : `: ${words.join("; ")}`}`
    })]),
    ...(model.relations.length === 0 ? [] : ["", "Relations:", ...model.relations.map((relation) => `- ${relationSaid(relation, nameOfId)}`)]),
    ...(model.notes.length === 0 ? [] : ["", "Notes:", ...model.notes.map((note) => `- ${note.class === undefined ? "" : `For ${nameOfId(note.class)}: `}${Label.decode(note.text)}`)])
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------- the type

/**
 * The class diagram as a type of the graph family: its name, title, check and words, and the graph its drawing is
 * laid out as.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = GraphDraw.type({
  name: "class",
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
        labels: built.labels,
        paths: { nodes: built.paths, edges: built.edgePaths, groups: built.groupPaths, fields }
      }
    }
  },
  describe
})

// ---------------------------------------------------------------------------------------------- make

type ClassSpec<Id extends string> = Readonly<{
  label?: string
  generic?: string
  kind?: "class" | "lollipop"
  annotations?: ReadonlyArray<string>
  attributes?: ReadonlyArray<Member>
  methods?: ReadonlyArray<Member>
  classes?: ReadonlyArray<string>
  style?: Style
  link?: Readonly<{ href: string; tooltip?: string; target?: string }>
  parent?: Id
}>

/**
 * What `make` takes: the classes and namespaces by id, and the relations and notes, which name them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string, Nid extends string = never> = Readonly<{
  title?: string
  direction?: Direction
  classes: { readonly [K in Id]: ClassSpec<NoInfer<Nid>> }
  namespaces?: { readonly [K in Nid]: Readonly<{ label?: string; parent?: NoInfer<Nid> }> }
  relations?: ReadonlyArray<Readonly<{
    from: NoInfer<Id>
    to: NoInfer<Id>
    start?: End
    end?: End
    line?: "solid" | "dashed"
    label?: string
    startLabel?: string
    endLabel?: string
  }>>
  notes?: ReadonlyArray<Readonly<{ text: string; class?: NoInfer<Id>; parent?: NoInfer<Nid> }>>
  styles?: Readonly<Record<string, Style>>
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>> | undefined): ReadonlyArray<readonly [K, V]> => {
  if (record === undefined) return []
  const out: Array<readonly [K, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * A class diagram from its parts, in which a wrong id doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Nid extends string = never>(spec: Spec<Id, Nid>): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "TB",
  classes: entries(spec.classes).map(([id, box]): ClassBox => ({
    id,
    label: box.label ?? id,
    ...(box.generic === undefined ? {} : { generic: box.generic }),
    ...(box.kind === undefined ? {} : { kind: box.kind }),
    annotations: box.annotations ?? [],
    attributes: box.attributes ?? [],
    methods: box.methods ?? [],
    classes: box.classes ?? [],
    ...(box.style === undefined ? {} : { style: box.style }),
    ...(box.link === undefined ? {} : { link: box.link }),
    ...(box.parent === undefined ? {} : { parent: box.parent })
  })),
  relations: (spec.relations ?? []).map((relation): Relation => ({
    from: relation.from,
    to: relation.to,
    start: relation.start ?? "none",
    end: relation.end ?? "none",
    line: relation.line ?? "solid",
    ...(relation.label === undefined ? {} : { label: relation.label }),
    ...(relation.startLabel === undefined ? {} : { startLabel: relation.startLabel }),
    ...(relation.endLabel === undefined ? {} : { endLabel: relation.endLabel })
  })),
  notes: (spec.notes ?? []).map((note, index): Note => ({
    id: `note${index}`,
    text: note.text,
    ...(note.class === undefined ? {} : { class: note.class }),
    ...(note.parent === undefined ? {} : { parent: note.parent })
  })),
  namespaces: entries(spec.namespaces).map(([id, space]): Namespace => ({
    id,
    label: space.label ?? id,
    ...(space.parent === undefined ? {} : { parent: space.parent })
  })),
  styles: Object.entries(spec.styles ?? {}).map(([id, style]) => ({ id, style }))
})
