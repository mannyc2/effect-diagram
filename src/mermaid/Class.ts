/**
 * Mermaid's `classDiagram` read as a class diagram, and a class diagram written back as Mermaid. The statements of
 * Mermaid's grammar (ClassGrammar.ts) are gathered into the model the way Mermaid's class database does, and as
 * Pele does where the two differ.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/class/db.ts and members.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Record, Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type ClassBox,
  type Direction,
  type End,
  type Member,
  type Model,
  type Namespace,
  type Note,
  ordered,
  type Relation,
  type Visibility, type as classDiagram } from "../types/Class.ts"
import { type Mark, parse, type Statement } from "../internal/mermaid/ClassGrammar.ts"
import { decodeEntities, shown, written } from "../internal/mermaid/Codes.ts"
import * as Grammar from "./Grammar.ts"
import { frontMatter } from "./Source.ts"
import { safeUrl } from "../internal/mermaid/Url.ts"

const VISIBILITIES: Readonly<Record<string, Visibility>> = { "+": "+", "-": "-", "#": "#", "~": "~" }

const CLASSIFIERS: Readonly<Record<string, "static" | "abstract">> = { $: "static", "*": "abstract" }

/** A member's name, trimmed, but for one space it starts with, as Mermaid keeps it. */
const trimmed = (name: string): string => (name.startsWith(" ") ? ` ${name.trim()}` : name.trim())

const attribute = (text: string): Member => {
  const visibility = Record.get(VISIBILITIES, text.slice(0, 1))
  const classifier = Record.get(CLASSIFIERS, text.slice(-1))
  return {
    name: shown(trimmed(text.slice(Option.isSome(visibility) ? 1 : 0, Option.isSome(classifier) ? -1 : undefined))),
    kind: "attribute",
    ...(Option.isSome(visibility) ? { visibility: visibility.value } : {}),
    ...(Option.isSome(classifier) ? { classifier: classifier.value } : {})
  }
}

const LINE_END = /[\n\r\u2028\u2029]/

/** Where the line that starts at `from` ends. */
const lineEnd = (text: string, from: number): number => {
  const found = text.slice(from).search(LINE_END)
  return found === -1 ? text.length : from + found
}

/**
 * A member with a parenthesis in it: a method where Mermaid's /([#+~-])?(.+)\((.*)\)([\s$*])?(.*)([$*])?/ finds
 * one, on the first line with an opening parenthesis after its first character and a closing one after that.
 * What follows the closing one, past one blank, `$` or `*`, to that line's end, is its type. A blank there may
 * end the line, and then the type is the next line. Where no line has a method, the member is an attribute.
 */
const method = (text: string): Member => {
  for (let start = 0; start < text.length; start = lineEnd(text, start) + 1) {
    const close = text.lastIndexOf(")", lineEnd(text, start) - 1)
    const open = close > start ? text.lastIndexOf("(", close - 1) : -1
    if (open <= start) continue
    const visibility = Record.get(VISIBILITIES, text.charAt(start)).pipe(Option.filter(() => open > start + 1))
    const after = text.charAt(close + 1)
    const marked = Record.get(CLASSIFIERS, after)
    const from = close + 1 + (Option.isSome(marked) || (after !== "" && after.trim() === "") ? 1 : 0)
    const rest = text.slice(from, lineEnd(text, from)).trim()
    const classifier = Option.orElse(marked, () => Record.get(CLASSIFIERS, rest.slice(-1)))
    const type = Option.isNone(marked) && Option.isSome(classifier) ? rest.slice(0, -1) : rest
    return {
      name: shown(trimmed(text.slice(Option.isSome(visibility) ? start + 1 : start, open))),
      kind: "method",
      ...(Option.isSome(visibility) ? { visibility: visibility.value } : {}),
      parameters: shown(text.slice(open + 1, close).trim()),
      ...(type === "" ? {} : { type: shown(type) }),
      ...(Option.isSome(classifier) ? { classifier: classifier.value } : {})
    }
  }
  return attribute(text)
}

/** A class as the statements build it. Its classes are the style classes it takes, `default` first and `clickable` once it can be pressed, which a classDef styles. */
type Draft = {
  readonly id: string
  readonly generic: string
  label: string
  readonly classes: Array<string>
  readonly annotations: Array<string>
  readonly attributes: Array<Member>
  readonly methods: Array<Member>
  readonly styles: Array<string>
  link: string | undefined
  target: string | undefined
  tooltip: string | undefined
  parent: string | undefined
}

/** A class's name and the type it takes, from an id written `Name~Type~`, or between backquotes `Name~Type`. */
const split = (id: string): Readonly<{ name: string; generic: string }> => {
  const at = id.indexOf("~")
  if (at <= 0) return { name: id, generic: "" }
  const end = id.indexOf("~", at + 1)
  return { name: id.slice(0, at), generic: id.slice(at + 1, end === -1 ? undefined : end) }
}

/** Mermaid finds a class by an id that starts with a digit under this prefix, so `:::`, `cssClass` and `link` never reach it. */
const DIGIT_PREFIX = "classId-"

const HIDDEN = new Set(["default", "clickable"])

/** A member from a line of a class's body, or after its name and a colon: an annotation between `<<` and `>>`, a method or an attribute. */
const member = (draft: Draft, said: string): void => {
  const text = said.trim()
  if (text.startsWith("<<") && text.endsWith(">>")) draft.annotations.push(text.slice(2, -2))
  else if (text.indexOf(")") > 0) {
    const read = method(text)
    ;(read.kind === "method" ? draft.methods : draft.attributes).push(read)
  } else if (text !== "") draft.attributes.push(attribute(text))
}

const box = (draft: Draft): ClassBox => {
  const style = Grammar.styleOf(draft.styles)
  const href = draft.link === undefined ? undefined : Sanitize.href(draft.link)
  return {
    id: draft.id,
    label: shown(draft.label),
    ...(draft.generic === "" ? {} : { generic: shown(draft.generic) }),
    annotations: draft.annotations.map(shown),
    attributes: draft.attributes,
    methods: draft.methods,
    classes: [...new Set(draft.classes.filter((name) => !HIDDEN.has(name)))],
    ...(Object.keys(style).length === 0 ? {} : { style }),
    ...(href === undefined ? {} : {
      link: {
        href,
        ...(draft.tooltip === undefined ? {} : { tooltip: decodeEntities(draft.tooltip) }),
        ...(draft.target === undefined || draft.target === "_blank" ? {} : { target: draft.target })
      }
    }),
    ...(draft.parent === undefined ? {} : { parent: draft.parent })
  }
}

const drawn = (mark: Mark): End => (mark === "lollipop" ? "none" : mark)

/** A count beside a relation's end: none where it is blank or says `none`. */
const count = (text: string): string | undefined => {
  const said = text.trim()
  return said === "" || said === "none" ? undefined : shown(said)
}

const model = (statements: ReadonlyArray<Statement>, title: string | undefined): Model => {
  const classes = new Map<string, Draft>()
  const interfaces: Array<ClassBox> = []
  const relations: Array<Relation> = []
  const notes: Array<{ readonly id: string; readonly text: string; readonly class: string | undefined; parent: string | undefined }> = []
  const namespaces = new Map<string, { readonly id: string; label: string; readonly parent: string | undefined }>()
  const styleClasses = new Map<string, Array<string>>()
  /** The namespaces open, each by its id. */
  const open: Array<string> = []
  let direction: Direction = "TB"

  const add = (id: string): Draft => {
    const { name, generic } = split(id)
    const known = classes.get(name)
    if (known !== undefined) return known
    const draft: Draft = {
      id: name,
      generic,
      label: name,
      classes: ["default"],
      annotations: [],
      attributes: [],
      methods: [],
      styles: [],
      link: undefined,
      target: undefined,
      tooltip: undefined,
      parent: undefined
    }
    classes.set(name, draft)
    return draft
  }

  /** The classes ids name, with commas between them, each found as `cssClass` and `link` find it where `prefixed`. */
  const found = (ids: string, prefixed: boolean): ReadonlyArray<Draft> =>
    ids.split(",").flatMap((id) => {
      const draft = classes.get(split(prefixed && /^[0-9]/.test(id) ? `${DIGIT_PREFIX}${id}` : id).name)
      return draft === undefined ? [] : [draft]
    })

  const giveClass = (ids: string, name: string): void => found(ids, true).forEach((draft) => draft.classes.push(name))

  const giveTooltip = (ids: string, tooltip: string | undefined): void => {
    if (tooltip !== undefined) found(ids, false).forEach((draft) => (draft.tooltip = tooltip))
  }

  /** An interface drawn as a lollipop, named as the line's end names it, for the class at its other end. */
  const lollipop = (label: string): string => {
    const id = `interface${interfaces.length}`
    interfaces.push({ id, label: shown(label), kind: "lollipop", annotations: [], attributes: [], methods: [], classes: [] })
    return id
  }

  /** A namespace opened, made with each namespace its dotted name walks through that doesn't yet exist. */
  const enter = (name: string, label: string | undefined): string => {
    const outside = open.at(-1)
    const id = outside === undefined ? name : `${outside}.${name}`
    open.push(id)
    const known = namespaces.get(id)
    if (known !== undefined) {
      if (label !== undefined) known.label = label
      return id
    }
    const parts = name.split(".")
    let parent = outside
    for (const [index, part] of parts.entries()) {
      const current = parent === undefined ? part : `${parent}.${part}`
      if (!namespaces.has(current)) namespaces.set(current, { id: current, label: index === parts.length - 1 && label !== undefined ? label : part, parent })
      parent = current
    }
    return id
  }

  /** A statement gathered, and the class or the note it declares, which a namespace that holds it takes. */
  const gather = (statement: Statement): { parent: string | undefined } | undefined => {
    switch (statement.is) {
      case "class": {
        const draft = add(statement.id)
        if (statement.label !== undefined) draft.label = statement.label
        if (statement.cssClass !== undefined) giveClass(statement.id, statement.cssClass)
        if (statement.annotation !== undefined) draft.annotations.push(statement.annotation)
        statement.members.forEach((text) => member(draft, text))
        return draft
      }
      case "member":
        member(add(statement.id), statement.text)
        return undefined
      case "relation": {
        let { from, to } = statement
        if (statement.start === "lollipop" && statement.end === "none") {
          add(to)
          from = lollipop(from)
        } else if (statement.end === "lollipop" && statement.start === "none") {
          add(from)
          to = lollipop(to)
        } else {
          add(from)
          add(to)
        }
        const startLabel = count(statement.startLabel)
        const endLabel = count(statement.endLabel)
        relations.push({
          from: split(from).name,
          to: split(to).name,
          start: drawn(statement.start),
          end: drawn(statement.end),
          line: statement.dashed ? "dashed" : "solid",
          ...(statement.label === "" ? {} : { label: shown(statement.label) }),
          ...(startLabel === undefined ? {} : { startLabel }),
          ...(endLabel === undefined ? {} : { endLabel })
        })
        return undefined
      }
      case "annotation":
        add(statement.id).annotations.push(statement.annotation)
        return undefined
      case "note": {
        const note = { id: `note${notes.length}`, text: statement.text, class: statement.class, parent: undefined }
        notes.push(note)
        return note
      }
      case "namespace": {
        const id = enter(statement.name, statement.label)
        // What the namespace holds takes it as its parent once its `}` is read, after any namespace inside it.
        const held = statement.holds.flatMap((item) => gather(item) ?? [])
        held.forEach((item) => (item.parent = id))
        open.pop()
        return undefined
      }
      case "link": {
        found(statement.id, true).forEach((draft) => {
          draft.link = safeUrl(statement.href)
          draft.target = statement.target
        })
        giveClass(statement.id, "clickable")
        giveTooltip(statement.id, statement.tooltip)
        return undefined
      }
      case "click":
        giveClass(statement.id, "clickable")
        giveTooltip(statement.id, statement.tooltip)
        return undefined
      case "style": {
        const draft = classes.get(statement.id)
        if (draft !== undefined) for (const style of statement.styles) draft.styles.push(style)
        return undefined
      }
      case "cssClass":
        giveClass(statement.ids, statement.name)
        return undefined
      case "classDef":
        for (const id of statement.ids) {
          const defined = styleClasses.get(id) ?? []
          for (const style of statement.styles) defined.push(style)
          styleClasses.set(id, defined)
          for (const draft of classes.values()) {
            if (draft.classes.includes(id)) for (const style of statement.styles) draft.styles.push(style)
          }
        }
        return undefined
      case "direction":
        direction = statement.way
        return undefined
    }
  }

  statements.forEach(gather)
  return ordered({
    // Front matter hides no code, so its title is a label as it is written.
    title: title ?? "",
    direction,
    classes: [
      ...[...classes.values()].map(box),
      ...interfaces
    ],
    relations,
    notes: notes.map((note): Note => ({
      id: note.id,
      text: shown(note.text),
      ...(note.class === undefined ? {} : { class: note.class }),
      ...(note.parent === undefined ? {} : { parent: note.parent })
    })),
    namespaces: [...namespaces.values()].map((space): Namespace => ({
      id: space.id,
      label: shown(space.label),
      ...(space.parent === undefined ? {} : { parent: space.parent })
    })),
    styles: [...styleClasses].map(([id, styles]) => ({ id, style: Grammar.styleOf(styles) }))
  })
}

// ---------------------------------------------------------------------------------------------- encode

/** A label between quotes. A quote inside it would end it, so it goes out as its code. */
const quote = (text: string): string => `"${Entities.fit(text, "\"")}"`

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ")

const SIMPLE = /^[A-Za-z_][A-Za-z0-9_]*$/

const nameOf = (id: string): string => (SIMPLE.test(id) ? id : `\`${id}\``)

/** A member's words. A brace would open or close the class's body, so it goes out as its code. */
const inBody = (text: string): string => Entities.fit(text, "{}")

const memberLine = (member: Member): string => {
  const classifier = member.classifier === "static" ? "$" : member.classifier === "abstract" ? "*" : ""
  if (member.kind === "attribute") return `${member.visibility ?? ""}${inBody(member.name)}${classifier}`
  return `${member.visibility ?? ""}${inBody(member.name)}(${inBody(member.parameters ?? "")})${classifier}${member.type === undefined ? "" : ` ${inBody(member.type)}`}`
}

const LEFT: Readonly<Record<End, string>> = { none: "", arrow: "<", triangle: "<|", diamond: "o", "filled-diamond": "*" }
const RIGHT: Readonly<Record<End, string>> = { none: "", arrow: ">", triangle: "|>", diamond: "o", "filled-diamond": "*" }

/** The model written as Mermaid: classes with their members, namespaces around theirs, then relations and notes. */
export const encode = (model: Model): string => {
  const out: Array<string> = []
  const byId = new Map(model.classes.map((box) => [box.id, box]))
  const declare = (box: ClassBox, indent: string): void => {
    const generic = box.generic === undefined ? "" : `~${box.generic}~`
    const label = box.label === box.id ? "" : `[${quote(box.label)}]`
    const head = `${indent}class ${nameOf(box.id)}${generic}${label}`
    const lines = [
      ...box.annotations.map((word) => `<<${word}>>`),
      ...box.attributes.map(memberLine),
      ...box.methods.map(memberLine)
    ]
    if (lines.length === 0) out.push(head)
    else out.push(`${head} {`, ...lines.map((line) => `${indent}  ${line}`), `${indent}}`)
  }
  const space = (id: string | undefined, indent: string): void => {
    model.classes.filter((box) => box.parent === id && box.kind !== "lollipop").forEach((box) => declare(box, indent))
    model.notes.filter((note) => note.parent === id).forEach((note) => out.push(`${indent}note ${note.class === undefined ? "" : `for ${nameOf(note.class)} `}${quote(oneLine(note.text))}`))
    model.namespaces.filter((item) => item.parent === id).forEach((item) => {
      const segment = id === undefined ? item.id : item.id.slice(id.length + 1)
      out.push(`${indent}namespace ${segment}${item.label === segment ? "" : `[${quote(item.label)}]`} {`)
      space(item.id, `${indent}  `)
      out.push(`${indent}}`)
    })
  }
  out.push("classDiagram")
  if (model.direction !== "TB") out.push(`  direction ${model.direction}`)
  space(undefined, "  ")
  model.relations.forEach((relation) => {
    const from = byId.get(relation.from)
    const to = byId.get(relation.to)
    if (to?.kind === "lollipop") {
      out.push(`  ${nameOf(relation.from)} --() ${nameOf(to.label)}`)
      return
    }
    if (from?.kind === "lollipop") {
      out.push(`  ${nameOf(from.label)} ()-- ${nameOf(relation.to)}`)
      return
    }
    const line = relation.line === "dashed" ? ".." : "--"
    const startLabel = relation.startLabel === undefined ? "" : ` ${quote(relation.startLabel)}`
    const endLabel = relation.endLabel === undefined ? "" : `${quote(relation.endLabel)} `
    out.push(`  ${nameOf(relation.from)}${startLabel} ${LEFT[relation.start]}${line}${RIGHT[relation.end]} ${endLabel}${nameOf(relation.to)}${relation.label === undefined ? "" : ` : ${Entities.fit(oneLine(relation.label), ";:")}`}`)
  })
  model.styles.forEach((item) => out.push(`  classDef ${item.id} ${GraphDraw.styleText(item.style)}`))
  model.classes.forEach((box) => {
    if (box.kind === "lollipop") return
    box.classes.forEach((name) => out.push(`  cssClass "${box.id.replace(/"/g, "'")}" ${name}`))
    if (box.style !== undefined) out.push(`  style ${nameOf(box.id)} ${GraphDraw.styleText(box.style)}`)
    if (box.link !== undefined) out.push(`  link ${nameOf(box.id)} ${quote(box.link.href)}${box.link.tooltip === undefined ? "" : ` ${quote(box.link.tooltip)}`}${box.link.target === undefined ? "" : ` ${box.link.target}`}`)
  })
  const head = frontMatter(model.title)
  return [...head, ...out].join("\n") + "\n"
}

/**
 * Mermaid's `classDiagram`, read into the class diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: classDiagram,
  keywords: [["classDiagram", /^\s*classDiagram/]],
  decode: (text) =>
    Grammar.read(text, "class", (parsed, { title, place }) => Result.map(parse(parsed, place), (statements) => written(model(statements, title)))),
  encode: Reader.always(encode)
})
