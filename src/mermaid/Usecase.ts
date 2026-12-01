/**
 * Mermaid's `usecase-beta` read as a use case diagram, and one written back as Mermaid. UsecaseGrammar reads the
 * text's statements, and they are gathered into the model as Pele gathers them once the whole text is read: what
 * each id names, in the order the text first mentions it, and whether what the statements say of it agrees.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/usecase), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 */
import { Array, Option, Order, Result } from "effect"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type Actor, type Direction, type Model, type Note, ordered, type Relationship, type UseCase, type as usecase } from "../types/Usecase.ts"
import { shown, written } from "../internal/mermaid/Codes.ts"
import * as Grammar from "./Grammar.ts"
import { frontMatter } from "./Source.ts"
import { type End, type Label, type Name, parse, type Property, said, type Shape, type Span, type Statement, type Where, whereIn } from "../internal/mermaid/UsecaseGrammar.ts"
import type * as UsecaseGrammar from "../internal/mermaid/UsecaseGrammar.ts"

type Figure = "normal" | "hollow" | "awesome"

/** What the text says of an actor or a use case. */
type Element = {
  readonly kind: "actor" | "usecase"
  readonly id: string
  readonly label: Label
  /** Where it is first declared, or first an end of a relationship. */
  readonly span: Span
  readonly generated: boolean
  readonly classes: Array<string>
  readonly styles: Array<string>
  /** The boundary it is in. One whose title makes an empty id is no parent, but it takes the place of one. */
  parent: Name | undefined
  shape: Shape | undefined
  stereotype: Readonly<{ text: string; span: Span }> | undefined
  figure: Figure | undefined
  icon: string | undefined
  business: boolean | undefined
}

type Boundary = {
  readonly kind: "boundary"
  readonly id: string
  readonly label: Label
  readonly span: Span
  readonly generated: boolean
  readonly classes: Array<string>
  readonly styles: Array<string>
  type: "rect" | "package" | undefined
}

type Json = Readonly<{ kind: "json"; id: string; span: Span; json: string; classes: Array<string>; styles: Array<string> }>

/** A relationship that has an id, which a statement can name. */
type Edge = {
  readonly kind: "edge"
  readonly id: string
  readonly span: Span
  readonly classes: Array<string>
  readonly styles: Array<string>
  animate: boolean
  animation: "fast" | "slow" | undefined
}

/** What an id names. An id names one thing in the whole text. */
type Named = Element | Boundary | Json | Edge

type Kind = Named["kind"]

const isElement = (named: Named): named is Element => named.kind === "actor" || named.kind === "usecase"

const isFigure = (value: unknown): value is Figure => value === "normal" || value === "hollow" || value === "awesome"

/** The label an id was made from, where it was made from one. */
const madeFrom = (named: Named): string | undefined => (named.kind !== "json" && named.kind !== "edge" && named.generated ? named.label.text : undefined)

const statementsOf = <K extends Statement["kind"]>(statements: ReadonlyArray<Statement>, ...kinds: ReadonlyArray<K>): ReadonlyArray<Extract<Statement, { kind: K }>> =>
  statements.filter((statement): statement is Extract<Statement, { kind: K }> => kinds.some((kind) => kind === statement.kind))

/** The text's ids so far, what each names, and where in the text a failure is. */
type Gathered = Readonly<{ where: Where; symbols: Map<string, Named> }>

const wrong = (where: Where, message: string, span: Span): Result.Result<never, Grammar.Failure> => {
  const stretch = where(span)
  return Result.fail({ what: `${message} at ${said(stretch)}`, at: stretch, code: "meaning" })
}

/** Where what a statement says disagrees with a declaration before it, with the label each id was made from where it was made from one. */
const clash = (
  where: Where,
  message: string,
  current: Span,
  previous: Span,
  labels: readonly [string | undefined, string | undefined] = [undefined, undefined]
): Result.Result<never, Grammar.Failure> => {
  const suffix = (label: string | undefined): string => (label === undefined ? "" : ` (label "${label}")`)
  const stretch = where(current)
  return Result.fail({ what: `${message} at ${said(stretch)}${suffix(labels[0])}; previous declaration at ${said(where(previous))}${suffix(labels[1])}`, at: stretch, code: "meaning" })
}

const invalid = (where: Where, id: string, kind: Kind, property: Property): Result.Result<never, Grammar.Failure> =>
  wrong(where, `Metadata property '${property.key}' is invalid for ${kind} '${id}'`, property.span)

/** What an id declared again already names, which must be the same kind of thing, and neither declaration's id made from a label. */
const claim = <K extends Kind>(where: Where, draft: Name, kind: K, origin: Named): Result.Result<Extract<Named, { kind: K }>, Grammar.Failure> => {
  const labels: readonly [string | undefined, string | undefined] = [draft.generated ? draft.label.text : undefined, madeFrom(origin)]
  if (!isKind(origin, kind)) return clash(where, `ID '${draft.id}' is declared as both ${origin.kind} and ${kind}`, draft.span, origin.span, labels)
  if (labels[0] !== undefined || labels[1] !== undefined) return clash(where, `Generated ID '${draft.id}' collides with another declaration`, draft.span, origin.span, labels)
  return Result.succeed(origin)
}

const isKind = <K extends Kind>(named: Named, kind: K): named is Extract<Named, { kind: K }> => named.kind === kind

/** A JSON object or a relationship's id, which may be declared once. */
const unique = (gathered: Gathered, named: Json | Edge): Result.Result<Named, Grammar.Failure> => {
  const previous = gathered.symbols.get(named.id)
  if (previous !== undefined) {
    return clash(gathered.where, `ID '${named.id}' is declared more than once (${previous.kind} and ${named.kind})`, named.span, previous.span, [undefined, madeFrom(previous)])
  }
  gathered.symbols.set(named.id, named)
  return Result.succeed(named)
}

/** What `@{ }` says of an actor or a use case. A metadata statement replaces what a declaration said, and two declarations have to agree. */
const describe = (where: Where, element: Element, properties: ReadonlyArray<Property>, replace: boolean): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    for (const property of properties) {
      const { key, value } = property
      const agrees = (previous: unknown): boolean => replace || previous === undefined || previous === value
      const conflicting = () =>
        clash(where, element.kind === "actor" ? `Actor '${element.id}' has conflicting ${key} metadata` : `Use case '${element.id}' has conflicting business metadata`, property.span, element.span)
      if (key === "business" && typeof value === "boolean") {
        if (!agrees(element.business)) return yield* conflicting()
        element.business = value
      } else if (element.kind === "actor" && key === "type" && isFigure(value)) {
        if (!agrees(element.figure)) return yield* conflicting()
        element.figure = value
      } else if (element.kind === "actor" && key === "icon" && typeof value === "string") {
        if (!agrees(element.icon)) return yield* conflicting()
        element.icon = value
      } else return yield* invalid(where, element.id, element.kind, property)
    }
  })

/** What a declaration of an actor or a use case names, with what it says added. */
const declareElement = (gathered: Gathered, draft: UsecaseGrammar.Element): Result.Result<Named, Grammar.Failure> =>
  Result.gen(function*() {
    const { where, symbols } = gathered
    const parent = draft.parent?.id === "" ? undefined : draft.parent
    const stereotype = draft.stereotype === undefined ? undefined : { text: draft.stereotype, span: draft.span }
    const known = symbols.get(draft.id)
    if (known === undefined) {
      const element: Element = {
        kind: draft.kind,
        id: draft.id,
        label: draft.label,
        span: draft.span,
        generated: draft.generated,
        classes: [...draft.classes],
        styles: [],
        parent,
        shape: draft.shape,
        stereotype,
        figure: undefined,
        icon: undefined,
        business: undefined
      }
      yield* describe(where, element, draft.metadata, false)
      symbols.set(draft.id, element)
      return element
    }
    const existing = yield* claim(where, draft, draft.kind, known)
    if (existing.label.text !== draft.label.text || existing.label.markdown !== draft.label.markdown) return yield* clash(where, `ID '${draft.id}' has conflicting labels`, draft.span, existing.span)
    if (draft.shape !== undefined && existing.shape !== undefined && draft.shape !== existing.shape) {
      return yield* clash(where, `Use case '${draft.id}' has conflicting shapes`, draft.span, existing.span)
    }
    if (parent !== undefined && existing.parent !== undefined && existing.parent.id !== "" && parent.id !== existing.parent.id) {
      return yield* clash(where, `Element '${draft.id}' belongs to more than one system boundary`, parent.span, existing.parent.span)
    }
    if (stereotype !== undefined && existing.stereotype !== undefined && stereotype.text !== existing.stereotype.text) {
      return yield* clash(where, `Element '${draft.id}' has conflicting stereotypes`, draft.span, existing.stereotype.span)
    }
    existing.shape ??= draft.shape
    existing.parent ??= draft.parent
    existing.stereotype ??= stereotype
    existing.classes.push(...draft.classes)
    yield* describe(where, existing, draft.metadata, false)
    return existing
  })

const declareBoundary = (gathered: Gathered, draft: Extract<Statement, { kind: "boundary" }>): Result.Result<Named, Grammar.Failure> =>
  Result.gen(function*() {
    const known = gathered.symbols.get(draft.id)
    if (known === undefined) {
      const boundary: Boundary = { ...draft, classes: [...draft.classes], styles: [], type: undefined }
      gathered.symbols.set(draft.id, boundary)
      return boundary
    }
    const existing = yield* claim(gathered.where, draft, "boundary", known)
    if (existing.label.text !== draft.label.text || existing.label.markdown !== draft.label.markdown) {
      return yield* clash(gathered.where, `Boundary '${draft.id}' has conflicting titles`, draft.span, existing.span)
    }
    existing.classes.push(...draft.classes)
    return existing
  })

/** What an end of a relationship names. An end that nothing declares is a use case; one with `:::` has to declare it. */
const endpoint = (gathered: Gathered, end: End): Result.Result<Named, Grammar.Failure> => {
  if (end.classed && !end.declares) return wrong(gathered.where, `Relationship endpoint '${end.id}' uses ::: without declaring the node`, end.span)
  const known = gathered.symbols.get(end.id)
  if (known !== undefined) return Result.succeed(known)
  const element: Element = {
    kind: "usecase",
    id: end.id,
    label: end.label,
    span: end.span,
    generated: end.generated,
    classes: [],
    styles: [],
    parent: undefined,
    shape: "ellipse",
    stereotype: undefined,
    figure: undefined,
    icon: undefined,
    business: undefined
  }
  gathered.symbols.set(end.id, element)
  return Result.succeed(element)
}

/** What a relationship's ends must be. */
const relate = (where: Where, statement: UsecaseGrammar.Relationship, from: Named, to: Named): Result.Result<void, Grammar.Failure> => {
  const related = (named: Named): boolean => isElement(named) || named.kind === "json"
  if (!related(from)) return clash(where, `Relationship source '${from.id}' cannot be ${from.kind}`, statement.from.span, from.span)
  if (!related(to)) return clash(where, `Relationship target '${to.id}' cannot be ${to.kind}`, statement.to.span, to.span)
  const { type } = statement
  if ((type === "include" || type === "extend") && (from.kind !== "usecase" || to.kind !== "usecase")) return wrong(where, `${type} relationship requires use-case endpoints`, statement.span)
  if (type === "generalization" && (from.kind === "json" || from.kind !== to.kind)) {
    return wrong(where, "Generalization requires actor-to-actor or use-case-to-use-case endpoints", statement.span)
  }
  if (type === "association" && (from.kind === "json" || to.kind === "json") && !["arrow", "back", "line"].includes(statement.arrow)) {
    return wrong(where, `JSON relationship '${from.id}' to '${to.id}' permits only point, reversed-point, or markerless solid association`, statement.span)
  }
  return Result.void
}

/** The one kind of thing the keys of `@{ }` could be said of, where they tell. */
const implied = (properties: ReadonlyArray<Property>): string | undefined => {
  let possible = ["actor", "usecase", "boundary", "edge"]
  for (const { key, value } of properties) {
    if (key === "icon") possible = ["actor"]
    else if (key === "animate" || key === "animation") possible = ["edge"]
    else if (key === "type") possible = value === "rect" || value === "package" ? ["boundary"] : isFigure(value) ? ["actor"] : []
    else if (key === "business") possible = possible.filter((kind) => kind !== "boundary" && kind !== "edge")
    else return undefined
  }
  return possible.length === 1 ? possible[0] : undefined
}

/** What a metadata statement says of what its target names. */
const assign = (gathered: Gathered, statement: Extract<Statement, { kind: "metadata" }>): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    const { where } = gathered
    const named = gathered.symbols.get(statement.target)
    if (named === undefined) {
      const kind = implied(statement.properties)
      return yield* wrong(where, `Metadata target '${statement.target}' is unresolved${kind === undefined ? "" : ` (metadata implies ${kind})`}`, statement.span)
    }
    if (isElement(named)) return yield* describe(where, named, statement.properties, true)
    for (const property of statement.properties) {
      const { key, value } = property
      if (named.kind === "boundary" && key === "type" && (value === "rect" || value === "package")) named.type = value
      else if (named.kind === "edge" && key === "animate" && typeof value === "boolean") named.animate = value
      else if (named.kind === "edge" && key === "animation" && (value === "fast" || value === "slow")) named.animation = value
      else return yield* invalid(where, statement.target, named.kind, property)
    }
  })

/** What an element's metadata may not say together. */
const geometry = (where: Where, element: Element): Result.Result<void, Grammar.Failure> => {
  const icon = element.icon !== undefined && element.icon !== ""
  if (element.kind === "actor" && icon && element.figure !== undefined && element.figure !== "normal") {
    return wrong(where, `Actor '${element.id}' cannot combine icon with type '${element.figure}'`, element.span)
  }
  if (element.kind === "actor" && element.business === true && (icon || element.figure === "awesome")) {
    return wrong(where, `Business actor '${element.id}' must use normal or hollow geometry`, element.span)
  }
  if (element.kind === "usecase" && element.shape === "rect" && element.business === true) {
    return wrong(where, `Rectangular use case '${element.id}' cannot be a business use case`, element.span)
  }
  return Result.void
}

/** What a class or a style statement's target names: an actor, a use case, a boundary, a JSON object or a relationship with an id. */
const stylable = (gathered: Gathered, id: string, span: Span): Result.Result<Named, Grammar.Failure> => {
  const named = gathered.symbols.get(id)
  return named === undefined ? wrong(gathered.where, `Class/style target '${id}' is unresolved or anonymous`, span) : Result.succeed(named)
}

// A class given twice is kept once.
const classesOf = (classes: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(classes.filter((name) => name !== "default"))]

const marks = (named: Pick<Named, "classes" | "styles">) => {
  const style = Grammar.styleOf(named.styles)
  return { classes: classesOf(named.classes), ...(Object.keys(style).length === 0 ? {} : { style }) }
}

const placed = (element: Element) => ({
  ...(element.stereotype === undefined ? {} : { stereotype: shown(element.stereotype.text) }),
  ...(element.parent === undefined || element.parent.id === "" ? {} : { parent: element.parent.id })
})

const actorOf = (element: Element): Actor => {
  const icon = element.icon ?? ""
  return {
    id: element.id,
    label: shown(element.label.text),
    kind: icon === "" ? element.figure ?? "normal" : "icon",
    ...(icon === "" ? {} : { icon }),
    business: element.business ?? false,
    ...placed(element),
    ...marks(element)
  }
}

const useCaseOf = (element: Element): UseCase => ({
  id: element.id,
  label: shown(element.label.text),
  shape: element.shape ?? "ellipse",
  business: element.business ?? false,
  ...placed(element),
  ...marks(element)
})

/** The model, once what the statements say of each id agrees. */
const model = (statements: ReadonlyArray<Statement>, title: string | undefined, where: Where): Result.Result<Model, Grammar.Failure> =>
  Result.gen(function*() {
    const gathered: Gathered = { where, symbols: new Map() }
    const elements = statementsOf(statements, "actor", "usecase")
    const boundaries = statementsOf(statements, "boundary")
    const jsons = statementsOf(statements, "json")
    const links = statementsOf(statements, "relationship").map((statement): Readonly<{ statement: UsecaseGrammar.Relationship; edge: Edge | undefined }> => ({
      statement,
      edge: statement.id === undefined ? undefined : { kind: "edge", ...statement.id, classes: [], styles: [], animate: false, animation: undefined }
    }))
    // Each id is declared where the text first does, a JSON object and a relationship's id once.
    const declarations = [
      ...elements.map((draft) => ({ at: draft.span[0], declare: () => declareElement(gathered, draft) })),
      ...boundaries.map((draft) => ({ at: draft.span[0], declare: () => declareBoundary(gathered, draft) })),
      ...jsons.map((draft) => ({ at: draft.span[0], declare: () => unique(gathered, { ...draft, classes: [...draft.classes], styles: [] }) })),
      ...links.flatMap(({ edge }) => (edge === undefined ? [] : [{ at: edge.span[0], declare: () => unique(gathered, edge) }]))
    ]
    // Where the text mentions what each id names, each declaration and each end of a relationship.
    const mentions: Array<readonly [at: number, named: Named]> = []
    for (const declaration of Array.sortWith(declarations, (item) => item.at, Order.Number)) mentions.push([declaration.at, yield* declaration.declare()])
    for (const { statement } of links) {
      const from = yield* endpoint(gathered, statement.from)
      const to = yield* endpoint(gathered, statement.to)
      yield* relate(where, statement, from, to)
      mentions.push([statement.from.span[0], from], [statement.to.span[0], to])
    }
    for (const statement of statementsOf(statements, "metadata")) yield* assign(gathered, statement)
    for (const named of gathered.symbols.values()) if (isElement(named)) yield* geometry(where, named)
    const notes: Array<Note> = []
    for (const note of statementsOf(statements, "note")) {
      const named = gathered.symbols.get(note.target)
      if (named === undefined) return yield* wrong(where, `Note target '${note.target}' is unresolved`, note.span)
      if (!isElement(named)) return yield* clash(where, `Note target '${note.target}' must be an actor or use case, not ${named.kind}`, note.span, named.span)
      notes.push({ target: note.target, label: shown(note.label.text) })
    }
    // A class defined again keeps its place and takes the styles given last.
    const styles = new Map(statementsOf(statements, "classDef").flatMap((definition) => definition.ids.map((id): readonly [string, ReadonlyArray<string>] => [id, definition.styles])))
    for (const { targets, classes } of statementsOf(statements, "class")) {
      for (const target of targets) (yield* stylable(gathered, target.id, target.span)).classes.push(...classes)
    }
    for (const { target, span, styles: given } of statementsOf(statements, "style")) (yield* stylable(gathered, target, span)).styles.push(...given)
    // What each id names, in the order the text first mentions it.
    const order = [...new Set(Array.sortWith(mentions, ([at]) => at, Order.Number).map(([, named]) => named))]
    return ordered({
      // Front matter hides no code, so its title is a label as it is written.
      title: title ?? "",
      direction: Option.getOrElse(Option.map(Array.last(statementsOf(statements, "direction")), (statement) => statement.direction), (): Direction => "LR"),
      actors: order.flatMap((named) => (named.kind === "actor" ? [actorOf(named)] : [])),
      useCases: order.flatMap((named) => (named.kind === "usecase" ? [useCaseOf(named)] : [])),
      boundaries: order.flatMap((named) => (named.kind === "boundary" ? [{ id: named.id, label: shown(named.label.text), kind: named.type ?? "rect", ...marks(named) }] : [])),
      jsons: order.flatMap((named) => (named.kind === "json" ? [{ id: named.id, json: named.json, ...marks(named) }] : [])),
      notes,
      relationships: links.map(({ statement, edge }): Relationship => {
        const animation = edge?.animation ?? (edge?.animate === true ? "on" : undefined)
        return {
          ...(edge === undefined ? {} : { id: edge.id }),
          from: statement.from.id,
          to: statement.to.id,
          type: statement.type,
          arrow: statement.arrow,
          ...(statement.label === undefined || statement.label.text === "" ? {} : { label: shown(statement.label.text) }),
          length: statement.length,
          ...marks(edge ?? { classes: [], styles: [] }),
          ...(animation === undefined ? {} : { animation })
        }
      }),
      styles: [...styles].map(([id, given]) => ({ id, style: Grammar.styleOf(given) }))
    })
  })

// ---------------------------------------------------------------------------------------------- encode

/** Words as a string: quoted, with a quote written as its code, or as Markdown when it runs over lines. */
const quote = (text: string): string => (text.includes("\n") ? `"\`${text.replace(/`/g, "'")}\`"` : `"${text.replace(/"/g, "#quot;")}"`)

const metadata = (pairs: ReadonlyArray<string>): string => (pairs.length === 0 ? "" : `@{ ${pairs.join(", ")} }`)

/** The model written as Mermaid: what's outside the boundaries, each boundary with what's in it, then relationships. */
export const encode = (model: Model): string => {
  const out: Array<string> = ["usecase-beta"]
  if (model.direction !== "LR") out.push(`  direction ${model.direction}`)
  const declare = (parent: string | undefined, indent: string): void => {
    model.actors.filter((item) => item.parent === parent).forEach((item) => {
      const label = item.label === item.id ? "" : `(${quote(item.label)})`
      const pairs = [
        ...(item.kind === "normal" || item.kind === "icon" ? [] : [`type: ${item.kind}`]),
        ...(item.icon === undefined ? [] : [`icon: ${quote(item.icon)}`]),
        ...(item.business ? ["business: true"] : [])
      ]
      out.push(`${indent}actor ${item.id}${label}${metadata(pairs)}${item.stereotype === undefined ? "" : ` <<${item.stereotype}>>`}`)
    })
    model.useCases.filter((item) => item.parent === parent).forEach((item) => {
      const label = item.shape === "rect" ? `[${quote(item.label)}]` : item.label === item.id ? "" : `(${quote(item.label)})`
      out.push(`${indent}${item.id}${label}${metadata(item.business ? ["business: true"] : [])}${item.stereotype === undefined ? "" : ` <<${item.stereotype}>>`}`)
    })
  }
  declare(undefined, "  ")
  model.boundaries.forEach((item) => {
    out.push(`  systemBoundary ${item.id}${item.label === item.id ? "" : `[${quote(item.label)}]`}${metadata(item.kind === "package" ? ["type: package"] : [])}`)
    declare(item.id, "    ")
    out.push("  end")
  })
  model.jsons.forEach((item) => out.push(`  json ${item.id}@${item.json}`))
  model.notes.forEach((item) => out.push(`  note for ${item.target} ${quote(item.label)}`))
  model.relationships.forEach((item) => {
    const at = item.id === undefined ? "" : `${item.id}@`
    const dashes = "-".repeat(item.length + 1)
    const label = item.label === undefined ? undefined : quote(item.label)
    let operator: string
    if (item.type === "include" || item.type === "extend") operator = `${at}..> : ${item.type}`
    else if (item.type === "generalization") operator = `${at}--|>`
    else if (item.arrow === "arrow") operator = label === undefined ? `${at}${dashes}>` : `${at}-- ${label} ${dashes}>`
    else if (item.arrow === "back") operator = label === undefined ? `${at}<${dashes}` : `${at}<-- ${label} ${dashes}`
    else if (item.arrow === "line") operator = label === undefined ? `${at}${dashes}` : `${at}-- ${label} ${dashes}`
    else if (item.arrow === "circle") operator = label === undefined ? `${at}--o` : `${at}-- ${label} --o`
    else if (item.arrow === "cross") operator = label === undefined ? `${at}--x` : `${at}-- ${label} --x`
    else if (item.arrow === "circle-back") operator = label === undefined ? `${at}o--` : `${at}o-- ${label} --`
    else operator = label === undefined ? `${at}x--` : `${at}x-- ${label} --`
    out.push(`  ${item.from} ${operator} ${item.to}`)
  })
  model.styles.forEach((item) => out.push(`  classDef ${item.id} ${GraphDraw.styleText(item.style)}`))
  const marked = (id: string | undefined, classes: ReadonlyArray<string>, style: Readonly<Record<string, string>> | undefined): void => {
    if (id === undefined) return
    classes.forEach((name) => out.push(`  class ${id} ${name}`))
    if (style !== undefined) out.push(`  style ${id} ${GraphDraw.styleText(style)}`)
  }
  ;[...model.actors, ...model.useCases, ...model.boundaries, ...model.jsons, ...model.relationships].forEach((item) => marked(item.id, item.classes, item.style))
  model.relationships.forEach((item) => {
    if (item.id === undefined || item.animation === undefined) return
    out.push(`  ${item.id}@{ ${item.animation === "on" ? "animate: true" : `animation: ${item.animation}`} }`)
  })
  const head = frontMatter(model.title)
  return [...head, ...out].join("\n") + "\n"
}

/**
 * Mermaid's `usecase-beta`, read into the use case diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: usecase,
  keywords: [["usecase", /^\s*usecase-beta(?:\s|$)/]],
  decode: (text) =>
    Grammar.read(text, "usecase", (parsed, context) => {
      const where = whereIn(context)
      return Result.flatMap(parse(parsed, where), (statements) => Result.map(model(statements, context.title, where), written))
    }),
  encode: Reader.always(encode)
})
