/**
 * Mermaid's `erDiagram` read as an entity-relationship diagram, and one written back as Mermaid. The statements
 * of Mermaid's grammar (ErGrammar.ts) are gathered into the model the way Mermaid's er database does, and as Pele
 * does where the two differ.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/er/db.ts), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type Cardinality, type Direction, type Entity, type Frame, type Model, ordered, type Relationship, type as er } from "../types/Er.ts"
import { shown, written } from "../internal/mermaid/Codes.ts"
import { type Attribute, parse, type Statement } from "../internal/mermaid/ErGrammar.ts"
import * as Grammar from "./Grammar.ts"
import { frontMatter } from "./Source.ts"

/** An entity as the statements build it: the first alias given it, its attributes, classes and styles. */
type Draft = { alias: string; attributes: Array<Attribute>; classes: Array<string>; styles: Array<string> }

/** A subgraph once its `end` is read: the names it holds that no subgraph before it took, and what is given it after. */
type Subgraph = Readonly<{ id: string; title: string; direction: Direction | undefined; classes: Array<string>; styles: Array<string> }>

/**
 * What Mermaid's grammar gives a subgraph for each statement it holds: the names an entity or a relationship
 * says, a title or a description for a screen reader, the keyword of `classDef`, `class` and `style` as written,
 * and the id of a subgraph inside it.
 */
const listed = (statement: Statement): ReadonlyArray<string> => {
  switch (statement.is) {
    case "entity":
      return [statement.name]
    case "relationship":
      return [statement.from.name, statement.to.name]
    case "classDef":
    case "style":
    case "class":
      return [statement.keyword]
    case "accessible":
      return [statement.text]
    case "subgraph":
      return [statement.id.trim()]
    case "direction":
      return []
  }
}

const model = (statements: ReadonlyArray<Statement>, title: string | undefined): Model => {
  const entities = new Map<string, Draft>()
  const subgraphs: Array<Subgraph> = []
  /** Each subgraph by its id once its `end` is read, the last where two have the same. */
  const ended = new Map<string, Subgraph>()
  /** The subgraph each name belongs to: the first that lists it. */
  const parents = new Map<string, string>()
  const classes = new Map<string, Array<string>>()
  const relationships: Array<Relationship> = []
  let direction: Direction = "TB"

  const entity = (name: string, alias = ""): Draft => {
    const known = entities.get(name)
    if (known !== undefined) {
      if (known.alias === "") known.alias = alias
      return known
    }
    const draft: Draft = { alias, attributes: [], classes: [], styles: [] }
    entities.set(name, draft)
    return draft
  }

  /** Each class named given to each entity and each subgraph that has ended of those named. */
  const give = (ids: ReadonlyArray<string>, names: ReadonlyArray<string>): void => {
    for (const id of ids) {
      for (const name of names) {
        entities.get(id)?.classes.push(name)
        ended.get(id)?.classes.push(name)
      }
    }
  }

  const close = (frame: Extract<Statement, { is: "subgraph" }>): void => {
    const id = frame.id.trim()
    const seen = new Set<string>()
    for (const item of frame.holds.flatMap(listed)) {
      const trimmed = item.trim()
      if (trimmed === "" || seen.has(trimmed)) continue
      seen.add(trimmed)
      if (!parents.has(item)) parents.set(item, id)
    }
    const ways = frame.holds.flatMap((statement) => (statement.is === "direction" ? [statement.way] : []))
    const subgraph: Subgraph = { id, title: frame.title.trim(), direction: ways.at(-1), classes: [], styles: [] }
    subgraphs.push(subgraph)
    ended.set(id, subgraph)
  }

  /** The statements in the order they are written, where `inside` a subgraph its direction is the subgraph's. */
  const gather = (statements: ReadonlyArray<Statement>, inside: boolean): void => {
    for (const statement of statements) {
      switch (statement.is) {
        case "entity": {
          const draft = entity(statement.name, statement.alias)
          for (const attribute of statement.attributes) draft.attributes.push(attribute)
          give([statement.name], statement.classes)
          break
        }
        case "relationship": {
          const { from, to } = statement
          entity(from.name)
          entity(to.name)
          relationships.push({
            from: from.name,
            to: to.name,
            label: shown(statement.label),
            identifying: statement.identifying,
            fromCardinality: statement.fromCardinality,
            toCardinality: statement.toCardinality
          })
          give([from.name], from.classes)
          give([to.name], to.classes)
          break
        }
        case "classDef":
          for (const id of statement.ids) {
            const defined = classes.get(id) ?? []
            for (const style of statement.styles) defined.push(style)
            classes.set(id, defined)
          }
          break
        case "class":
          give(statement.ids, statement.classes)
          break
        case "style":
          for (const id of statement.ids) {
            for (const style of statement.styles) {
              entities.get(id)?.styles.push(style)
              ended.get(id)?.styles.push(style)
            }
          }
          break
        case "direction":
          if (!inside) direction = statement.way
          break
        case "accessible":
          break
        case "subgraph":
          gather(statement.holds, true)
          close(statement)
      }
    }
  }

  gather(statements, false)
  const frameIds = new Set(subgraphs.map((frame) => frame.id))
  return ordered({
    // Front matter hides no code, so its title is a label as it is written.
    title: title ?? "",
    direction,
    entities: [...entities].flatMap(([name, draft]): ReadonlyArray<Entity> => {
      if (frameIds.has(name)) return []
      const style = Sanitize.style(draft.styles).style
      const parent = parents.get(name)
      return [{
        id: name,
        label: shown(draft.alias === "" ? name : draft.alias),
        attributes: draft.attributes.map((attribute) => ({
          type: shown(attribute.type),
          name: shown(attribute.name),
          keys: attribute.keys,
          ...(attribute.comment === "" ? {} : { comment: shown(attribute.comment) })
        })),
        classes: [...new Set(draft.classes.filter((name) => name !== "default"))],
        ...(Object.keys(style).length === 0 ? {} : { style }),
        ...(parent === undefined ? {} : { parent })
      }]
    }),
    relationships,
    frames: subgraphs.map((frame): Frame => {
      const style = Sanitize.style(frame.styles).style
      const parent = parents.get(frame.id)
      return {
        id: frame.id,
        label: frame.title === "" ? frame.id : shown(frame.title),
        ...(parent === undefined ? {} : { parent }),
        ...(frame.direction === undefined ? {} : { direction: frame.direction }),
        classes: [...new Set(frame.classes)],
        ...(Object.keys(style).length === 0 ? {} : { style })
      }
    }),
    styles: [...classes].map(([id, styles]) => ({ id, style: Sanitize.style(styles).style }))
  })
}

// ---------------------------------------------------------------------------------------------- encode

/** A label between quotes. A quote inside it would end it, so it goes out as its code. */
const quote = (text: string): string => `"${Entities.fit(text, "\"")}"`

/**
 * A label between brackets, as one name between quotes. The grammar ends the name at the next quote, and takes
 * none that holds a percent sign, a backslash, a line's end, a vertical tab or a backspace, so each goes out as its code.
 */
const bracketed = (label: string): string => `["${Entities.fit(label, "\"%\\\n\r\v\b")}"]`

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ")

const SIMPLE = /^[A-Za-z_][A-Za-z0-9_-]*$/

/** An id that isn't one word, between quotes. Its reader keeps an id as written, so nothing in it becomes a code. */
const nameOf = (id: string): string => (SIMPLE.test(id) ? id : `"${id.replace(/"/g, "'")}"`)

const LEFT: Readonly<Record<Cardinality, string>> = {
  "only-one": "||",
  "zero-or-one": "|o",
  "zero-or-more": "}o",
  "one-or-more": "}|",
  parent: "u"
}
const RIGHT: Readonly<Record<Cardinality, string>> = {
  "only-one": "||",
  "zero-or-one": "o|",
  "zero-or-more": "o{",
  "one-or-more": "|{",
  parent: "u"
}

/** The model written as Mermaid: its entities with their attributes, frames around theirs, then relationships. */
export const encode = (model: Model): string => {
  const out: Array<string> = []
  const entitiesIn = (id: string | undefined) => model.entities.filter((entity) => entity.parent === id)
  const entity = (item: Entity, indent: string): void => {
    const label = item.label === item.id ? "" : bracketed(item.label)
    if (item.attributes.length === 0) {
      out.push(`${indent}${nameOf(item.id)}${label}`)
      return
    }
    if (item.parent !== undefined) out.push(`${indent}${nameOf(item.id)}`)
    out.push(`${indent}${nameOf(item.id)}${label} {`)
    item.attributes.forEach((attribute) => {
      const keys = attribute.keys.length === 0 ? "" : ` ${attribute.keys.join(", ")}`
      const comment = attribute.comment === undefined ? "" : ` ${quote(oneLine(attribute.comment))}`
      out.push(`${indent}  ${attribute.type} ${attribute.name}${keys}${comment}`)
    })
    out.push(`${indent}}`)
  }
  const scope = (id: string | undefined, indent: string): void => {
    entitiesIn(id).forEach((item) => entity(item, indent))
    model.frames.filter((frame) => frame.parent === id).forEach((frame) => {
      out.push(`${indent}subgraph ${nameOf(frame.id)}${frame.label === frame.id ? "" : ` ${bracketed(frame.label)}`}`)
      if (frame.direction !== undefined) out.push(`${indent}  direction ${frame.direction}`)
      scope(frame.id, `${indent}  `)
      out.push(`${indent}end`)
    })
  }
  out.push("erDiagram")
  if (model.direction !== "TB") out.push(`  direction ${model.direction}`)
  scope(undefined, "  ")
  model.relationships.forEach((relationship) => {
    const line = relationship.identifying ? "--" : ".."
    out.push(`  ${nameOf(relationship.from)} ${LEFT[relationship.fromCardinality]}${line}${RIGHT[relationship.toCardinality]} ${nameOf(relationship.to)} : ${relationship.label === "" ? '""' : /^[A-Za-z0-9_-]+$/.test(relationship.label) ? relationship.label : quote(oneLine(relationship.label))}`)
  })
  model.styles.forEach((item) => out.push(`  classDef ${item.id} ${GraphDraw.styleText(item.style)}`))
  const marked = (id: string, classes: ReadonlyArray<string>, style: Readonly<Record<string, string>> | undefined): void => {
    classes.forEach((name) => out.push(`  class ${nameOf(id)} ${name}`))
    if (style !== undefined) out.push(`  style ${nameOf(id)} ${GraphDraw.styleText(style)}`)
  }
  model.entities.forEach((item) => marked(item.id, item.classes, item.style))
  model.frames.forEach((frame) => marked(frame.id, frame.classes, frame.style))
  const head = frontMatter(model.title)
  return [...head, ...out].join("\n") + "\n"
}

/**
 * Mermaid's `erDiagram`, read into the entity-relationship diagram's model and written back, with the type it reads
 * into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: er,
  keywords: [["er", /^\s*erDiagram/]],
  decode: (text) =>
    Grammar.read(text, "er", (parsed, { title, place }) => Result.map(parse(parsed, place), (statements) => written(model(statements, title)))),
  encode: Reader.always(encode)
})
