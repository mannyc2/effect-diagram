/**
 * Mermaid's `requirementDiagram` read as a requirement diagram, and one written back as Mermaid. The statements
 * of Mermaid's grammar (RequirementGrammar.ts) are gathered into the model the way Mermaid's requirement
 * database does, and as Pele does where the two differ.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/requirement/db.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Reader from "../internal/model/Reader.ts"
import type { Direction, Element, Kind, Model, Requirement } from "../types/Requirement.ts"
import { type as requirement } from "../types/Requirement.ts"
import { shown, written } from "../internal/mermaid/Codes.ts"
import * as Grammar from "./Grammar.ts"
import { parse, type Statement } from "../internal/mermaid/RequirementGrammar.ts"
import { frontMatter } from "./Source.ts"

const KEYWORDS: Readonly<Record<Kind, string>> = {
  requirement: "requirement",
  functional: "functionalRequirement",
  interface: "interfaceRequirement",
  performance: "performanceRequirement",
  physical: "physicalRequirement",
  "design-constraint": "designConstraint"
}

/**
 * Applying a class copies its styles onto each requirement or element that takes it, so a short text can ask for
 * hundreds of millions of copies. Past this many, Pele refuses the diagram.
 */
const MOST_COPIES = 1_000_000

/**
 * A requirement or an element as the statements build it: the statement that first names it, which says what it
 * is, the classes it takes, `default` first, and the styles copied onto it.
 */
type Draft<Said> = Readonly<{ said: Said; classes: Array<string>; styles: Array<string> }>

const styled = (styles: ReadonlyArray<string>): Readonly<{ style?: Readonly<Record<string, string>> }> => {
  const { style } = Sanitize.style(styles)
  return Object.keys(style).length === 0 ? {} : { style }
}

const classesOf = (classes: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(classes.filter((name) => name !== "default"))]

const model = (statements: ReadonlyArray<Statement>, title: string | undefined): Result.Result<Model, Grammar.Failure> =>
  Result.gen(function*() {
    const requirements = new Map<string, Draft<Extract<Statement, { is: "requirement" }>>>()
    const elements = new Map<string, Draft<Extract<Statement, { is: "element" }>>>()
    const classes = new Map<string, Array<string>>()
    const relations: Array<Model["relations"][number]> = []
    let direction: Direction = "TB"
    let copies = 0

    const draftOf = (id: string) => requirements.get(id) ?? elements.get(id)

    const copy = (draft: Draft<unknown>, styles: ReadonlyArray<string>): Result.Result<void, Grammar.Failure> => {
      copies += styles.length
      if (copies > MOST_COPIES) return Result.fail({ what: "Requirement diagram applies too many style declarations." })
      for (const style of styles) draft.styles.push(style)
      return Result.void
    }

    /** Each class named given to each requirement or element named, with the class's styles as they are now. */
    const give = (ids: ReadonlyArray<string>, names: ReadonlyArray<string>): Result.Result<void, Grammar.Failure> =>
      Result.gen(function*() {
        for (const id of ids) {
          const draft = draftOf(id)
          if (draft === undefined) continue
          for (const name of names) {
            draft.classes.push(name)
            yield* copy(draft, classes.get(name) ?? [])
          }
        }
      })

    for (const statement of statements) {
      switch (statement.is) {
        case "requirement":
          if (!requirements.has(statement.id)) requirements.set(statement.id, { said: statement, classes: ["default"], styles: [] })
          yield* give([statement.id], statement.classes)
          break
        case "element":
          if (!elements.has(statement.id)) elements.set(statement.id, { said: statement, classes: ["default"], styles: [] })
          yield* give([statement.id], statement.classes)
          break
        case "relation":
          relations.push({ from: statement.from, to: statement.to, type: statement.type })
          break
        case "direction":
          direction = statement.way
          break
        case "style":
          for (const id of statement.ids) {
            const draft = draftOf(id)
            // Mermaid stops at the first id that names nothing, and styles none after it.
            if (draft === undefined) break
            yield* copy(draft, statement.styles)
          }
          break
        case "classDef":
          for (const id of statement.ids) {
            const defined = classes.get(id) ?? []
            for (const style of statement.styles) defined.push(style)
            classes.set(id, defined)
            for (const draft of [...requirements.values(), ...elements.values()]) {
              if (draft.classes.includes(id)) yield* copy(draft, statement.styles)
            }
          }
          break
        case "class":
          yield* give(statement.ids, statement.classes)
      }
    }

    return {
      // Front matter hides no code, so its title is a label as it is written.
      title: title ?? "",
      direction,
      requirements: [...requirements.values()].map(({ said, ...draft }): Requirement => ({
        id: said.id,
        kind: said.kind,
        number: shown(said.number ?? ""),
        text: shown(said.text ?? ""),
        ...(said.risk === undefined ? {} : { risk: said.risk }),
        ...(said.verification === undefined ? {} : { verification: said.verification }),
        classes: classesOf(draft.classes),
        ...styled(draft.styles)
      })),
      elements: [...elements.values()].map(({ said, ...draft }): Element => ({
        id: said.id,
        kind: shown(said.kind ?? ""),
        reference: shown(said.reference ?? ""),
        classes: classesOf(draft.classes),
        ...styled(draft.styles)
      })),
      relations,
      styles: [...classes].map(([id, styles]) => ({ id, style: Sanitize.style(styles).style }))
    }
  })

// ---------------------------------------------------------------------------------------------- encode

/** A label between quotes, on one line. A quote inside it would end it, so it goes out as its code. */
const quote = (text: string): string => `"${Entities.fit(text.replace(/\s*\n\s*/g, " "), "\"")}"`

const SIMPLE = /^[A-Za-z_][A-Za-z0-9_-]*$/

/**
 * An id that isn't one word, between quotes. Its reader keeps an id as written, so nothing in it becomes a code,
 * and one that holds a quote is written with none around it: a bare name runs to the first of `:,{<>-=` or the
 * line's end, and one between quotes ends at its next quote.
 */
const nameOf = (id: string): string => (SIMPLE.test(id) || id.includes("\"") ? id : `"${id}"`)

/**
 * An id where it is declared. `class` and `style` read a bare name as one word, so neither can name an id that
 * holds a quote: its classes follow it here, after `:::`, and its style is what those classes give it.
 */
const declared = (item: Readonly<{ id: string; classes: ReadonlyArray<string> }>): string =>
  `${nameOf(item.id)}${item.id.includes("\"") && item.classes.length > 0 ? `:::${item.classes.join(",")}` : ""}`

/** The model written as Mermaid: requirements, elements, relations, then their styles. */
export const encode = (model: Model): string => {
  const out: Array<string> = ["requirementDiagram"]
  if (model.direction !== "TB") out.push(`  direction ${model.direction}`)
  model.requirements.forEach((item) => {
    out.push(`  ${KEYWORDS[item.kind]} ${declared(item)} {`)
    out.push(`    id: ${quote(item.number)}`, `    text: ${quote(item.text)}`)
    if (item.risk !== undefined) out.push(`    risk: ${item.risk}`)
    if (item.verification !== undefined) out.push(`    verifymethod: ${item.verification}`)
    out.push("  }")
  })
  model.elements.forEach((item) => {
    out.push(`  element ${declared(item)} {`, `    type: ${quote(item.kind)}`)
    if (item.reference !== "") out.push(`    docref: ${quote(item.reference)}`)
    out.push("  }")
  })
  model.relations.forEach((item) => out.push(`  ${nameOf(item.from)} - ${item.type} -> ${nameOf(item.to)}`))
  model.styles.forEach((item) => out.push(`  classDef ${item.id} ${GraphDraw.styleText(item.style)}`))
  const named = [...model.requirements, ...model.elements].filter((item) => !item.id.includes("\""))
  named.forEach((item) => {
    item.classes.forEach((name) => out.push(`  class ${nameOf(item.id)} ${name}`))
  })
  named.forEach((item) => {
    if (item.style !== undefined) out.push(`  style ${nameOf(item.id)} ${GraphDraw.styleText(item.style)}`)
  })
  const head = frontMatter(model.title)
  return [...head, ...out].join("\n") + "\n"
}

/**
 * Mermaid's `requirementDiagram` or `requirement`, read into the requirement diagram's model and written back, with
 * the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: requirement,
  keywords: [["requirement", /^\s*requirement(Diagram)?/]],
  decode: (text) =>
    Grammar.read(text, "requirement", (parsed, { title, place }) =>
      parse(parsed, place).pipe(
        Result.flatMap((statements) => model(statements, title)),
        Result.map(written)
      )),
  encode: Reader.always(encode)
})
