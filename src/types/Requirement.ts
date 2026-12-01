/**
 * The requirement diagram: requirements with their ids, text, risk and how each is verified, the elements
 * that meet them, and the relations between the two. It draws through `Diagram` and `Arrange.draw`, adding a
 * table of fields in each box and a ring on the line that contains.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Check from "../internal/kit/Checks.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import type { Diagram, Edge, Node } from "../model/Diagram.ts"
import type { Of } from "../model/Mark.ts"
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
  const Requirement = Schema.Struct({
    id: Schema.NonEmptyString.annotate({ description: "What a relation names it by" }),
    kind: Schema.Literals(["requirement", "functional", "interface", "performance", "physical", "design-constraint"]),
    number: Schema.String.annotate({ description: "The number it goes by, such as 1.2.1; empty when it has none" }),
    text: Schema.String.annotate({ description: "What is required, in words" }),
    risk: Schema.optional(Schema.Literals(["low", "medium", "high"])),
    verification: Schema.optional(Schema.Literals(["analysis", "demonstration", "inspection", "test"]).annotate({ description: "How it is shown to be met" })),
    classes: Common.StyleClasses,
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("requirement", { steps: true }), title: "Requirement", description: "Something the system must do or be" })
  const Element = Schema.Struct({
    id: Schema.NonEmptyString,
    kind: Schema.String.annotate({ description: "What it is, such as simulation, service or test suite" }),
    reference: Schema.String.annotate({ description: "Where its document is; empty when it has none" }),
    classes: Schema.Array(Schema.String),
    style: Schema.optional(Common.StyleRecord)
  }).annotate({ ...Part.named("element"), title: "Element", description: "Something that meets, verifies or is traced to a requirement" })
  const Relation = Schema.Struct({
    from: Schema.String.annotate({ description: "The id of a requirement or element", [Draggable.names]: ["requirements", "elements"] }),
    to: Schema.String.annotate({ description: "The id of a requirement or element", [Draggable.names]: ["requirements", "elements"] }),
    type: Schema.Literals(["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"])
  }).annotate({ ...Part.named("relation"), title: "Relation", description: "An arrow from one requirement or element to another, named for what it means" })
  return Schema.Struct({
    title: Schema.String,
    direction: Common.Direction,
    requirements: Schema.Array(Requirement),
    elements: Schema.Array(Element),
    relations: Schema.Array(Relation),
    styles: Schema.Array(Common.styleClass("A set of styles that requirements and elements name"))
  }).annotate({ title: "Requirement diagram", description: "Requirements, the elements that meet them, and the relations between them" })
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
 * What kind of requirement it is: a plain one, functional, interface, performance, physical or a design constraint.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = Requirement["kind"]
/**
 * The risk a requirement carries: low, medium or high.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Risk = NonNullable<Requirement["risk"]>
/**
 * How a requirement is shown to be met: by analysis, demonstration, inspection or test.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Verification = NonNullable<Requirement["verification"]>
/**
 * What a relation means: one part contains, copies, derives from, satisfies, verifies, refines or traces to another.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type RelationType = Relation["type"]

/**
 * Something the system must do or be: its kind, number and text, its risk and how it's verified, and its styles.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Requirement = Model["requirements"][number]

/**
 * Something that meets, verifies or is traced to a requirement, with its kind, the document it refers to and its
 * styles.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Element = Model["elements"][number]

/**
 * An arrow from one requirement or element to another, named for what it means.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Relation = Model["relations"][number]

/**
 * A set of styles that requirements and elements name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type StyleClass = Model["styles"][number]

const KIND_WORDS: Readonly<Record<Kind, string>> = {
  requirement: "Requirement",
  functional: "Functional Requirement",
  interface: "Interface Requirement",
  performance: "Performance Requirement",
  physical: "Physical Requirement",
  "design-constraint": "Design Constraint"
}

const cap = (word: string): string => word.replace(/^./, (letter) => letter.toUpperCase())

// ---------------------------------------------------------------------------------------------- check

/**
 * Everything wrong with the requirement diagram, each problem with its fix: a requirement or element named twice, an
 * element with a requirement's name, and a relation whose end is neither.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const ids = [...model.requirements.map((item) => item.id), ...model.elements.map((item) => item.id)]
  return [
    ...Check.duplicateIds("duplicate-requirement", "requirements", "requirements", model.requirements.map((item) => item.id)),
    ...Check.duplicateIds("duplicate-element", "elements", "elements", model.elements.map((item) => item.id)),
    ...model.elements.flatMap((item, index): ReadonlyArray<Problem.Problem> =>
      model.requirements.some((other) => other.id === item.id) ? [
        Problem.make({
          code: "element-is-requirement",
          path: `elements[${index}].id`,
          what: `"${item.id}" is the id of an element and of a requirement`,
          why: "A relation that names it could mean either",
          fix: `Rename the element, such as \`"${item.id}-2"\``
        })
      ] : []
    ),
    ...model.relations.flatMap((relation, index): ReadonlyArray<Problem.Problem> => [
      ...(ids.includes(relation.from) ? [] : [
        Check.missing("unknown-end", `relations[${index}].from`, "a requirement or element", `The relation to "${relation.to}" starts at "${relation.from}", and nothing has that id`, relation.from, ids)
      ]),
      ...(ids.includes(relation.to) ? [] : [
        Check.missing("unknown-end", `relations[${index}].to`, "a requirement or element", `The relation from "${relation.from}" goes to "${relation.to}", and nothing has that id`, relation.to, ids)
      ])
    ])
  ]
}

// ---------------------------------------------------------------------------------------------- diagram

const MARGIN = 44

/** A line of text broken into lines of about this many characters, at spaces. */
const wrap = (text: string): ReadonlyArray<string> => {
  const lines: Array<string> = []
  let line = ""
  text.split(/\s+/).filter((word) => word !== "").forEach((word) => {
    if (line !== "" && line.length + 1 + word.length > MARGIN) {
      lines.push(line)
      line = word
    } else line = line === "" ? word : `${line} ${word}`
  })
  if (line !== "") lines.push(line)
  return lines
}

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

/**
 * The model as the graph that draws it, with where each part came from. A field's icon is drawn nowhere, as Mermaid
 * draws none in a requirement and no page's resolver reaches one here, so it is left out as a label's is: a field of
 * an icon alone is no field, as an empty one is, and a text wraps by the words left.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toDiagram = (model: Model) => {
  // Each node's rows, each with the field it draws, which a mark of the row, or of the rule over the rows, is of.
  type Row = readonly [field: string, cells: ReadonlyArray<string>]
  const requirementRows = model.requirements.map((item): ReadonlyArray<Row> => [
    ...(Label.blank(item.number) ? [] : [["number", ["ID", item.number]] as const]),
    ...wrap(Label.withIcons(item.text)).map((line, index) => ["text", [index === 0 ? "Text" : "", line]] as const),
    ...(item.risk === undefined ? [] : [["risk", ["Risk", cap(item.risk)]] as const]),
    ...(item.verification === undefined ? [] : [["verification", ["Verification", cap(item.verification)]] as const])
  ])
  const elementRows = model.elements.map((item): ReadonlyArray<Row> => [
    ...(Label.blank(item.kind) ? [] : [["kind", ["Type", item.kind]] as const]),
    ...(Label.blank(item.reference) ? [] : [["reference", ["Doc Ref", item.reference]] as const])
  ])
  const rowsOf = (rows: ReadonlyArray<Row> | undefined) => (rows === undefined || rows.length === 0 ? {} : { rows: [rows.map(([, cells]) => ({ cells }))] })
  const nodes: Array<Node> = [
    ...model.requirements.map((item, index): Node => {
      const style = GraphDraw.styled(model.styles, item.classes, item.style)
      const kind = item.classes.find((name) => NAME.test(name))
      return {
        id: item.id,
        label: `«${KIND_WORDS[item.kind]}»\n${item.id}`,
        kind: kind ?? item.kind,
        ...rowsOf(requirementRows[index]),
        ...(style === undefined ? {} : { style })
      }
    }),
    ...model.elements.map((item, index): Node => {
      const style = GraphDraw.styled(model.styles, item.classes, item.style)
      const kind = item.classes.find((name) => NAME.test(name))
      return {
        id: item.id,
        label: `«Element»\n${item.id}`,
        kind: kind ?? "element",
        ...rowsOf(elementRows[index]),
        ...(style === undefined ? {} : { style })
      }
    })
  ]
  // A node's name is its id under its kind, a row its field and the rule over the rows the first, and a relation's words its type.
  const fields = (of: Of): Of => {
    const [list, index, field, , row] = of
    if (field === "label") return list === "relations" ? [...of.slice(0, 2), "type"] : [...of.slice(0, 2), "id"]
    if (field !== "rows" || typeof index !== "number") return of
    const rows = (list === "requirements" ? requirementRows : elementRows)[index] ?? []
    return [...of.slice(0, 2), rows[typeof row === "number" ? row : 0]?.[0] ?? "id"]
  }
  const edges: Array<Edge> = model.relations.map((relation): Edge => ({
    from: relation.from,
    to: relation.to,
    label: `«${relation.type}»`,
    line: relation.type === "contains" ? "solid" : "dashed",
    arrow: "end",
    ...(relation.type === "contains" ? { ends: { start: "circle-plus" as const } } : {})
  }))
  const diagram: Diagram = {
    title: model.title,
    nodes,
    edges,
    layout: { type: "flow", direction: GraphDraw.flowOf(model.direction) }
  }
  return {
    diagram,
    paths: [
      ...model.requirements.map((_, index): ReadonlyArray<string | number> => ["requirements", index]),
      ...model.elements.map((_, index): ReadonlyArray<string | number> => ["elements", index])
    ],
    edgePaths: model.relations.map((_, index): ReadonlyArray<string | number> => ["relations", index]),
    fields
  }
}

// ---------------------------------------------------------------------------------------------- words

const titleOf = (model: Model): string => Prose.titleOf("Requirement diagram", model.title)

/**
 * The requirement diagram in words, as Markdown: its title, the way it reads, each requirement and element, and what
 * each relation says.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const counts = [
    `${model.requirements.length} ${model.requirements.length === 1 ? "requirement" : "requirements"}`,
    `${model.elements.length} ${model.elements.length === 1 ? "element" : "elements"}`,
    `${model.relations.length} ${model.relations.length === 1 ? "relation" : "relations"}`
  ]
  const VERBS: Readonly<Record<RelationType, string>> = {
    contains: "contains",
    copies: "copies",
    derives: "derives from",
    satisfies: "satisfies",
    verifies: "verifies",
    refines: "refines",
    traces: "traces to"
  }
  return [
    Prose.heading(titleOf(model)),
    "",
    `Requirement diagram, read ${GraphDraw.directionWords(model.direction)}: ${counts.join(", ")}.`,
    ...(model.requirements.length === 0 ? [] : ["", "Requirements:", ...model.requirements.map((item) => {
      const parts = [
        ...(Label.blank(item.number) ? [] : [`id ${Label.decode(item.number)}`]),
        ...(item.risk === undefined ? [] : [`${item.risk} risk`]),
        ...(item.verification === undefined ? [] : [`verified by ${item.verification}`])
      ]
      return `- ${Label.decode(item.id)} (${KIND_WORDS[item.kind].toLowerCase()}${parts.length === 0 ? "" : `, ${parts.join(", ")}`})${Label.blank(item.text) ? "" : `: ${Label.decode(item.text)}`}`
    })]),
    ...(model.elements.length === 0 ? [] : ["", "Elements:", ...model.elements.map((item) =>
      `- ${Label.decode(item.id)}${Label.blank(item.kind) ? "" : ` (${Label.decode(item.kind)})`}${Label.blank(item.reference) ? "" : `, documented at ${Label.decode(item.reference)}`}`
    )]),
    ...(model.relations.length === 0 ? [] : ["", "Relations:", ...model.relations.map((relation) => `- ${Label.decode(relation.from)} ${VERBS[relation.type]} ${Label.decode(relation.to)}.`)])
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------- the type

/**
 * The requirement diagram as a type of the graph family: its name, title, check and words, and the graph its drawing
 * is laid out as.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = GraphDraw.type({
  name: "requirement",
  title: titleOf,
  check,
  graph: (model, options) => {
    const built = toDiagram(model)
    return {
      diagram: built.diagram,
      options: {
        measure: options?.measure,
        effort: options?.effort,
        math: options?.math,
        paths: { nodes: built.paths, edges: built.edgePaths, fields: built.fields }
      }
    }
  },
  describe
})

// ---------------------------------------------------------------------------------------------- make

/**
 * What `make` takes: the requirements and elements by id, and the relations, which name them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string, Eid extends string> = Readonly<{
  title?: string
  direction?: Direction
  requirements: { readonly [K in Id]: Readonly<{ kind?: Kind; number?: string; text?: string; risk?: Risk; verification?: Verification; classes?: ReadonlyArray<string>; style?: Style }> }
  elements?: { readonly [K in Eid]: Readonly<{ kind?: string; reference?: string; classes?: ReadonlyArray<string>; style?: Style }> }
  relations?: ReadonlyArray<Readonly<{ from: NoInfer<Id> | NoInfer<Eid>; to: NoInfer<Id> | NoInfer<Eid>; type: RelationType }>>
  styles?: Readonly<Record<string, Style>>
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>> | undefined): ReadonlyArray<readonly [K, V]> => {
  if (record === undefined) return []
  const out: Array<readonly [K, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * A requirement diagram from its parts, in which a wrong id doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Eid extends string = never>(spec: Spec<Id, Eid>): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "TB",
  requirements: entries(spec.requirements).map(([id, item]): Requirement => ({
    id,
    kind: item.kind ?? "requirement",
    number: item.number ?? "",
    text: item.text ?? "",
    ...(item.risk === undefined ? {} : { risk: item.risk }),
    ...(item.verification === undefined ? {} : { verification: item.verification }),
    classes: item.classes ?? [],
    ...(item.style === undefined ? {} : { style: item.style })
  })),
  elements: entries(spec.elements).map(([id, item]): Element => ({
    id,
    kind: item.kind ?? "",
    reference: item.reference ?? "",
    classes: item.classes ?? [],
    ...(item.style === undefined ? {} : { style: item.style })
  })),
  relations: (spec.relations ?? []).map((relation) => ({ from: relation.from, to: relation.to, type: relation.type })),
  styles: Object.entries(spec.styles ?? {}).map(([id, style]) => ({ id, style }))
})
