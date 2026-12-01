/**
 * Mermaid's C4 text as a C4 diagram, and back. The header (`C4Context`, `C4Container`, `C4Component`,
 * `C4Dynamic` or `C4Deployment`) is the level. `Person`, `System`, `Container` and `Component` (each with
 * `Db`, `Queue` and `_Ext` forms) are elements, where the keyword says the kind, the variant and whether it is
 * external; `Enterprise_Boundary`, `System_Boundary`, `Container_Boundary`, `Boundary` and the deployment
 * nodes `Deployment_Node`, `Node`, `Node_L` and `Node_R` open a `{ ... }` that holds elements and boundaries;
 * `Rel`, `BiRel`, `Rel_U`, `Rel_Up`, `Rel_D`, `Rel_Down`, `Rel_L`, `Rel_Left`, `Rel_R`, `Rel_Right`, `Rel_Back`
 * and `RelIndex` are relations. An argument is `"text"` or, named, `$key="text"`. `UpdateLayoutConfig` sets
 * the elements and boundaries in a row, as the model's `elementsInRow` and `boundariesInRow`.
 *
 * It reads exactly the texts Pele reads and fails on the ones Pele fails on. `UpdateElementStyle`'s
 * `$bgColor`, `$fontColor` and `$borderColor` become the element's style (`fill`, `color` and `stroke`), and
 * `UpdateRelStyle`'s `$textColor` and `$lineColor` the relation's (`color` and `stroke`), through the
 * allow-list of src/internal/picture/Sanitize.ts; what the model has no place for (shadowing, shape, sprites, legends, the offsets
 * of a relation) is left out, and so is a description of a boundary that isn't a deployment node unless the
 * statement says it by name. A title is trimmed, and `accTitle:` is the title as Mermaid has it. Written
 * back, the boundaries and elements are put in the order the model lists them in, a boundary opened again
 * wherever an element in it comes later, and a boundary with nothing in it holds a style update of its own
 * that changes nothing, since Mermaid reads no empty boundary.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/c4/lexer.ts, tokens.ts, parser.ts, db.ts, types.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import type { Style } from "../model/Diagram.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as C4 from "../types/C4.ts"
import { type Boundary, C4Builder, type Rel, type Shape, parseC4 } from "../internal/mermaid/C4Parser.ts"
import { writtenCodes } from "../internal/mermaid/Codes.ts"
import { MAX_TEXT, prepare, problemAt } from "../internal/mermaid/PeleText.ts"
import * as Source from "./Source.ts"
import * as Grammar from "./Grammar.ts"

// ---------------------------------------------------------------------------------------------- the model

const LEVELS: Readonly<Record<string, C4.Level>> = {
  C4Context: "context",
  C4Container: "container",
  C4Component: "component",
  C4Dynamic: "dynamic",
  C4Deployment: "deployment"
}

const text = (value: string | undefined): string | undefined => (value === undefined || value === "" ? undefined : writtenCodes(value))

const styleOf = (parts: ReadonlyArray<readonly [string, string | undefined]>): Style | undefined => {
  const { style } = Sanitize.style(parts.flatMap(([key, value]) => (value === undefined || value === "" ? [] : [`${key}:${value}`])))
  return Object.keys(style).length === 0 ? undefined : style
}

const linkOf = (value: string | undefined): string | undefined => (value === undefined || value === "" ? undefined : Sanitize.href(writtenCodes(value)))

const KIND = /^(person|system|container|component)(?:_(db|queue))?$/
const C4_KINDS: Readonly<Record<string, C4.Kind>> = { person: "person", system: "system", container: "container", component: "component" }

const elementOf = (shape: Shape, root: Boundary): C4.Element => {
  const external = shape.kind.startsWith("external_")
  const found = KIND.exec(shape.kind.replace(/^external_/, ""))
  const kind = C4_KINDS[found?.[1] ?? ""] ?? "system"
  const variant = found?.[2] === "db" ? "database" : found?.[2] === "queue" ? "queue" : undefined
  const technology = text(shape.techn)
  const description = text(shape.descr)
  const tags = text(shape.tags)
  const link = linkOf(shape.link)
  const style = styleOf([["fill", shape.bgColor], ["color", shape.fontColor], ["stroke", shape.borderColor]])
  const parent = shape.parent === undefined || shape.parent === root ? undefined : writtenCodes(shape.parent.alias)
  return {
    id: writtenCodes(shape.alias),
    label: writtenCodes(shape.label),
    kind,
    ...(variant === undefined ? {} : { variant }),
    ...(external ? { external: true } : {}),
    ...(technology === undefined ? {} : { technology }),
    ...(description === undefined ? {} : { description }),
    ...(tags === undefined ? {} : { tags }),
    ...(link === undefined ? {} : { link }),
    ...(parent === undefined ? {} : { boundary: parent }),
    ...(style === undefined ? {} : { style })
  }
}

const boundaryOf = (boundary: Boundary, root: Boundary): C4.Boundary => {
  const kind = boundary.keyword ?? "boundary"
  const technology = boundary.typed === true && boundary.keyword !== "enterprise" ? text(boundary.type) : undefined
  const description = text(boundary.descr)
  const tags = text(boundary.tags)
  const link = linkOf(boundary.link)
  const style = styleOf([["fill", boundary.bgColor], ["color", boundary.fontColor], ["stroke", boundary.borderColor]])
  const parent = boundary.parent === undefined || boundary.parent === root ? undefined : writtenCodes(boundary.parent.alias)
  return {
    id: writtenCodes(boundary.alias),
    label: writtenCodes(boundary.label),
    kind,
    ...(kind === "node" && boundary.nodeType !== undefined ? { node: boundary.nodeType } : {}),
    ...(technology === undefined ? {} : { technology }),
    ...(description === undefined ? {} : { description }),
    ...(tags === undefined ? {} : { tags }),
    ...(link === undefined ? {} : { link }),
    ...(parent === undefined ? {} : { boundary: parent }),
    ...(style === undefined ? {} : { style })
  }
}

const WAYS: Readonly<Record<string, C4.Relation["way"]>> = { rel_u: "up", rel_d: "down", rel_l: "left", rel_r: "right", rel_b: "back" }

const relationOf = (rel: Rel): C4.Relation => {
  const technology = text(rel.techn)
  const description = text(rel.descr)
  const way = WAYS[rel.type]
  const style = styleOf([["color", rel.textColor], ["stroke", rel.lineColor]])
  return {
    from: writtenCodes(rel.from),
    to: writtenCodes(rel.to),
    label: writtenCodes(rel.label),
    ...(technology === undefined ? {} : { technology }),
    ...(description === undefined ? {} : { description }),
    ...(rel.type === "birel" ? { both: true } : {}),
    ...(way === undefined ? {} : { way }),
    ...(style === undefined ? {} : { style })
  }
}

const modelOf = (db: C4Builder): C4.Model => {
  const root = db.root
  return {
    title: writtenCodes((db.title ?? "").trim()),
    level: LEVELS[db.c4Type ?? ""] ?? "context",
    elements: db.shapes.map((shape) => elementOf(shape, root)),
    boundaries: db.boundaries.filter((boundary) => boundary !== root).map((boundary) => boundaryOf(boundary, root)),
    relations: db.rels.map(relationOf),
    elementsInRow: db.shapeInRow,
    boundariesInRow: db.boundaryInRow
  }
}

// ---------------------------------------------------------------------------------------------- decode

export const decode = (input: string): Result.Result<C4.Model, Problem.InvalidDiagram> => {
  if (input.length > MAX_TEXT) {
    return Reader.fail(Problem.make({
      code: "too-long",
      what: `The text is ${input.length} characters long, and Mermaid reads at most ${MAX_TEXT}`,
      why: Reader.UNREAD,
      fix: "Split it into smaller diagrams"
    }))
  }
  const source = Source.read(input)
  if (!Option.exists(Source.detect(input), (found) => found.type === "c4")) {
    return Reader.fail(Problem.make({
      code: "not-c4",
      what: "The text doesn't start with C4Context, C4Container, C4Component, C4Dynamic or C4Deployment",
      why: Reader.UNREAD,
      fix: "Start the first line with the level of the diagram, such as C4Context",
      at: Source.at(source, source.firstLine)
    }))
  }
  const prepared = prepare(source)
  const db = new C4Builder()
  if (source.title !== undefined && source.title !== "") db.title = source.title
  return Result.match(parseC4(prepared.parsed, db), {
    onSuccess: () => Result.succeed(modelOf(db)),
    onFailure: (error) => Reader.fail(problemAt(source, prepared, error))
  })
}

// ---------------------------------------------------------------------------------------------- encode

const HEADERS: Readonly<Record<C4.Level, string>> = {
  context: "C4Context",
  container: "C4Container",
  component: "C4Component",
  dynamic: "C4Dynamic",
  deployment: "C4Deployment"
}

/** An argument between quotes: a quote in it can't be written, so it goes out as Mermaid's `#quot;`. */
const quoted = (value: string): string => `"${value.replace(/"/g, "#quot;")}"`

/**
 * What an argument with no quotes around it can be, where a comma follows it: it runs to that comma, so it
 * holds none, and after any spaces it starts with none of `"`, `$` and `)`.
 */
const UNQUOTED = /^(?! *["$)])[^,]*$/

/**
 * A name or an id, with a comma after it: bare when Mermaid reads it back as it is, quoted when it isn't. An id
 * is kept as written, so a quote in it can't go out as a code, and it is written with no quotes around it.
 */
const bare = (value: string): string => (/^\w[\w.-]*$/.test(value) || (value.includes("\"") && UNQUOTED.test(value)) ? value : quoted(value))

const named = (key: string, value: string): string => `$${key}=${quoted(value)}`

const ELEMENT_KEYWORDS: Readonly<Record<C4.Kind, string>> = { person: "Person", system: "System", container: "Container", component: "Component" }

const elementKeyword = (element: C4.Element): string => {
  const base = ELEMENT_KEYWORDS[element.kind]
  const variant = element.variant === "database" ? "Db" : element.variant === "queue" ? "Queue" : ""
  if (element.kind === "person") return element.external === true ? "Person_Ext" : "Person"
  return element.external === true ? `${base}${variant}_Ext` : `${base}${variant}`
}

const BOUNDARY_KEYWORDS: Readonly<Record<Exclude<C4.BoundaryKind, "node">, string>> = {
  enterprise: "Enterprise_Boundary",
  system: "System_Boundary",
  container: "Container_Boundary",
  boundary: "Boundary"
}

const NODE_KEYWORDS: Readonly<Record<string, string>> = { node: "Node", nodeL: "Node_L", nodeR: "Node_R" }

/** Arguments with the empty ones at the end left off. */
const trimmed = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  let end = args.length
  while (end > 0 && args[end - 1] === "\"\"") end--
  return args.slice(0, end)
}

const elementLine = (element: C4.Element): string => {
  const personOrSystem = element.kind === "person" || element.kind === "system"
  const positional = personOrSystem
    ? trimmed([quoted(element.description ?? "")])
    : trimmed([quoted(element.technology ?? ""), quoted(element.description ?? "")])
  const extra = [
    ...(element.tags === undefined ? [] : [named("tags", element.tags)]),
    ...(element.link === undefined ? [] : [named("link", element.link)])
  ]
  // A named argument fills any slot that is read, so none is needed to reach the ones after it.
  const rest = extra.length > 0 ? [...positional, ...extra] : positional
  return `${elementKeyword(element)}(${[bare(element.id), quoted(element.label), ...rest].join(", ")})`
}

const boundaryLine = (boundary: C4.Boundary): string => {
  const head = [bare(boundary.id), quoted(boundary.label)]
  const tags = boundary.tags === undefined ? [] : [named("tags", boundary.tags)]
  const link = boundary.link === undefined ? [] : [named("link", boundary.link)]
  const description = boundary.description === undefined ? [] : [named("descr", boundary.description)]
  if (boundary.kind === "node") {
    const positional = trimmed([quoted(boundary.technology ?? ""), quoted(boundary.description ?? "")])
    return `${NODE_KEYWORDS[boundary.node ?? "node"] ?? "Node"}(${[...head, ...positional, ...tags, ...link].join(", ")}) {`
  }
  const type = boundary.technology === undefined || boundary.kind !== "boundary" ? [] : [named("type", boundary.technology)]
  // The slots a statement reads are three for a plain boundary and two for the others; what doesn't fit is left out.
  const slots = boundary.kind === "boundary" ? 3 : 2
  const args = [...type, ...tags, ...link, ...description].slice(0, slots)
  return `${BOUNDARY_KEYWORDS[boundary.kind]}(${[...head, ...args].join(", ")}) {`
}

const RELATION_KEYWORDS: Readonly<Record<string, string>> = { up: "Rel_U", down: "Rel_D", left: "Rel_L", right: "Rel_R", back: "Rel_Back" }

const relationLine = (relation: C4.Relation): string => {
  const keyword = relation.both === true ? "BiRel" : relation.way === undefined ? "Rel" : (RELATION_KEYWORDS[relation.way] ?? "Rel")
  const rest = trimmed([quoted(relation.technology ?? ""), quoted(relation.description ?? "")])
  return `${keyword}(${[bare(relation.from), bare(relation.to), quoted(relation.label), ...rest].join(", ")})`
}

export const encode = (model: C4.Model): string => {
  const title = Source.titled(model.title, /^(?!(?:[^#;]|#\w+;)*$)/)
  const out: Array<string> = [...title.front, HEADERS[model.level]]
  if (title.line !== undefined) out.push(`  title ${title.line}`)

  const boundaries = new Map<string, C4.Boundary>()
  for (const boundary of model.boundaries) if (!boundaries.has(boundary.id)) boundaries.set(boundary.id, boundary)
  /** The ids of the boundaries around one, from the outermost, as far as the model knows them. */
  const chainOf = (id: string | undefined): Array<string> => {
    const chain: Array<string> = []
    for (let at = id; at !== undefined && boundaries.has(at) && !chain.includes(at); at = boundaries.get(at)?.boundary) chain.unshift(at)
    return chain
  }

  // What is open now, and how many statements each open boundary holds so far.
  const stack: Array<string> = []
  const counts: Array<number> = [0]
  const indent = (depth: number): string => "  ".repeat(depth + 1)
  const open = (id: string): void => {
    const boundary = boundaries.get(id)
    if (boundary === undefined) return
    out.push(`${indent(stack.length)}${boundaryLine(boundary)}`)
    counts[counts.length - 1] = (counts[counts.length - 1] ?? 0) + 1
    stack.push(id)
    counts.push(0)
  }
  const close = (): void => {
    const id = stack.pop()
    const count = counts.pop()
    if (count === 0) out.push(`${indent(stack.length + 1)}UpdateElementStyle(${quoted(id ?? "")})`)
    out.push(`${indent(stack.length)}}`)
  }
  const go = (chain: ReadonlyArray<string>): void => {
    let shared = 0
    while (shared < stack.length && shared < chain.length && stack[shared] === chain[shared]) shared++
    while (stack.length > shared) close()
    for (const id of chain.slice(shared)) open(id)
  }
  const distance = (chain: ReadonlyArray<string>): number => {
    let shared = 0
    while (shared < stack.length && shared < chain.length && stack[shared] === chain[shared]) shared++
    return stack.length - shared + chain.length - shared
  }

  const declared = new Set<string>()
  let nextBoundary = 0
  let nextElement = 0
  while (nextBoundary < model.boundaries.length || nextElement < model.elements.length) {
    const boundary = model.boundaries[nextBoundary]
    const element = model.elements[nextElement]
    const elementChain = element === undefined ? [] : chainOf(element.boundary)
    const boundaryChain = boundary === undefined ? [] : [...chainOf(boundary.boundary), boundary.id]
    // An element goes first when the boundaries around it are all declared and it is no farther off than the next boundary.
    const readyNow = elementChain.every((id) => declared.has(id))
    if (element !== undefined && (boundary === undefined || (readyNow && distance(elementChain) <= distance(boundaryChain)))) {
      go(elementChain)
      out.push(`${indent(stack.length)}${elementLine(element)}`)
      counts[counts.length - 1] = (counts[counts.length - 1] ?? 0) + 1
      nextElement++
    } else if (boundary !== undefined) {
      go(boundaryChain)
      declared.add(boundary.id)
      nextBoundary++
    }
  }
  go([])

  for (const relation of model.relations) out.push(`  ${relationLine(relation)}`)
  const updates = (id: string, style: Style | undefined): void => {
    if (style === undefined) return
    const args = [
      ...(style["fill"] === undefined ? [] : [named("bgColor", style["fill"])]),
      ...(style["color"] === undefined ? [] : [named("fontColor", style["color"])]),
      ...(style["stroke"] === undefined ? [] : [named("borderColor", style["stroke"])])
    ]
    if (args.length > 0) out.push(`  UpdateElementStyle(${[bare(id), ...args].join(", ")})`)
  }
  for (const element of model.elements) updates(element.id, element.style)
  for (const boundary of model.boundaries) updates(boundary.id, boundary.style)
  for (const relation of model.relations) {
    const style = relation.style
    if (style === undefined) continue
    const args = [
      ...(style["color"] === undefined ? [] : [named("textColor", style["color"])]),
      ...(style["stroke"] === undefined ? [] : [named("lineColor", style["stroke"])])
    ]
    if (args.length > 0) out.push(`  UpdateRelStyle(${[bare(relation.from), bare(relation.to), ...args].join(", ")})`)
  }
  if (model.elementsInRow !== 4 || model.boundariesInRow !== 2) {
    out.push(`  UpdateLayoutConfig(${[named("c4ShapeInRow", String(model.elementsInRow)), named("c4BoundaryInRow", String(model.boundariesInRow))].join(", ")})`)
  }
  // Mermaid reads no diagram with nothing in it.
  if (out.length === 1) out.push(`  UpdateLayoutConfig(${[named("c4ShapeInRow", String(model.elementsInRow)), named("c4BoundaryInRow", String(model.boundariesInRow))].join(", ")})`)
  return `${out.join("\n")}\n`
}

/**
 * Mermaid's `C4Context`, `C4Container`, `C4Component`, `C4Dynamic` and `C4Deployment`, read into the C4 diagram's
 * model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<C4.Model> = Grammar.make({ type: C4.type, keywords: [["c4", /^\s*(?:C4Context|C4Container|C4Component|C4Dynamic|C4Deployment)/]], decode, encode: Reader.always(encode) })
