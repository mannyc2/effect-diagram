/**
 * Mermaid's architecture diagram as a model, and back: groups, services and junctions, the edges that join them
 * by a side, and the alignments that put nodes in a row or a column. The reader keeps Mermaid's own rules for
 * what a text means: an id that starts with L, R, T or B is read as a side and then the rest, a parent has to be
 * declared before what is placed in it, and the groups are made first, then services, junctions, edges and
 * alignments, whatever order they were written in.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/architecture/parser.ts, db.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Align, Edge, End, Group, Junction, Model, Service, Side } from "../types/Architecture.ts"
import { type as architecture } from "../types/Architecture.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import { frontMatter } from "./Source.ts"
import * as Grammar from "./Grammar.ts"

const enum T {
  header,
  junction,
  service,
  column,
  group,
  align,
  row,
  dashes,
  in,
  colon,
  dash,
  direction,
  arrowGroup,
  into,
  accDescr,
  accTitle,
  title,
  string,
  id,
  newline,
  whitespace,
  yaml,
  directive,
  comment,
  icon,
  label
}

const ID: L.TokenType = { name: "ID", pattern: /[\w]([-\w]*\w)?/y }

const word = (text: string): L.TokenType => ({ name: text, pattern: text, longer: [ID] })

// The side letters come before identifiers and have no longer alternative, so Mermaid reads an id that starts
// with L, R, T or B as a side followed by the rest.
const TOKENS: ReadonlyArray<L.TokenType> = [
  word("architecture-beta"),
  word("junction"),
  word("service"),
  word("column"),
  word("group"),
  word("align"),
  word("row"),
  { name: "--", pattern: "--", longer: [L.YAML] },
  word("in"),
  { name: ":", pattern: ":" },
  { name: "-", pattern: "-", longer: [L.YAML] },
  { name: "ARROW_DIRECTION", pattern: /L|R|T|B/y },
  { name: "ARROW_GROUP", pattern: /\{group\}/y },
  { name: "ARROW_INTO", pattern: /<|>/y },
  L.ACC_DESCR,
  L.ACC_TITLE,
  L.titleBefore(String.raw`[-\w]*\w`),
  L.STRING,
  ID,
  L.NEWLINE,
  L.WHITESPACE,
  L.YAML,
  L.DIRECTIVE,
  L.SINGLE_LINE_COMMENT,
  { name: "ARCH_ICON", pattern: /\([\w-:]+\)/y },
  { name: "ARCH_TITLE", pattern: /\[(?:"([^"\\]|\\.)*"|'([^'\\]|\\.)*'|[^[\]\r\n]+)\]/y }
]

/** Mermaid's value converter for a title in brackets: trimmed, and a quoted one unquoted. */
const labelValue = (text: string): string => {
  let result = text.slice(1, -1).trim()
  if ((result.startsWith("\"") && result.endsWith("\"")) || (result.startsWith("'") && result.endsWith("'"))) {
    result = result.slice(1, -1).replace(/\\"/g, "\"").replace(/\\'/g, "'")
  }
  return result.trim()
}

/** A name and where in the text it was written, to point a failure at. */
interface Named {
  readonly id: string
  readonly at: number
}

interface GroupAst { id: Named; icon?: string; title?: string; in?: Named }
interface ServiceAst { id: Named; icon?: string; iconText?: string; title?: string; in?: Named }
interface JunctionAst { id: Named; in?: Named }
interface EdgeAst { lhs: Named; lhsGroup: boolean; lhsDir: Side; lhsInto: boolean; title?: string; rhsInto: boolean; rhsDir: Side; rhs: Named; rhsGroup: boolean }
interface AlignAst { direction: "row" | "column"; members: Array<Named> }

type ParsedArchitecture = Readonly<{
  title: string | undefined
  accTitle: string | undefined
  accDescr: string | undefined
  groups: ReadonlyArray<GroupAst>
  services: ReadonlyArray<ServiceAst>
  junctions: ReadonlyArray<JunctionAst>
  edges: ReadonlyArray<EdgeAst>
  aligns: ReadonlyArray<AlignAst>
}>

const parseArchitecture = (src: string): Result.Result<ParsedArchitecture, L.Unread> => {
  const tokens = L.tokenize(src, TOKENS, L.LANGIUM)
  if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
  const r = new L.Cursor(tokens.success, TOKENS, L.LANGIUM)
  const is = (kind: T): boolean => r.kinds[r.i] === kind
  const named = (): Named => {
    const at = r.tokens.starts[r.i] ?? 0
    return { id: r.expect(T.id), at }
  }
  const side = (): Side => {
    const value = r.expect(T.direction)
    return value === "R" ? "R" : value === "T" ? "T" : value === "B" ? "B" : "L"
  }
  const endOfLine = (): void => {
    if (r.kind === -1) return
    if (r.kind !== T.newline) {
      r.fail("a line break or the end of input")
      return
    }
    while (r.kind === T.newline) r.i++
  }
  let title: string | undefined
  let accTitle: string | undefined
  let accDescr: string | undefined
  const groups: Array<GroupAst> = []
  const services: Array<ServiceAst> = []
  const junctions: Array<JunctionAst> = []
  const edges: Array<EdgeAst> = []
  const aligns: Array<AlignAst> = []

  while (r.kind === T.newline) r.i++
  r.expect(T.header)
  while (r.kind !== -1) {
    switch (r.kind) {
      case T.newline:
        r.i++
        continue
      case T.accDescr:
        accDescr = L.accDescrValue(r.take())
        break
      case T.accTitle:
        accTitle = L.accTitleValue(r.take())
        break
      case T.title:
        title = L.titleValue(r.take())
        break
      case T.group: {
        r.i++
        const group: GroupAst = { id: named() }
        if (is(T.icon)) group.icon = r.take().slice(1, -1)
        if (is(T.label)) group.title = labelValue(r.take())
        if (r.accept(T.in)) group.in = named()
        groups.push(group)
        break
      }
      case T.service: {
        r.i++
        const service: ServiceAst = { id: named() }
        if (is(T.string)) service.iconText = L.stringValue(r.take())
        else if (is(T.icon)) service.icon = r.take().slice(1, -1)
        if (is(T.label)) service.title = labelValue(r.take())
        if (r.accept(T.in)) service.in = named()
        services.push(service)
        break
      }
      case T.junction: {
        r.i++
        const junction: JunctionAst = { id: named() }
        if (r.accept(T.in)) junction.in = named()
        junctions.push(junction)
        break
      }
      case T.id: {
        const lhs: Named = { id: r.text(), at: r.tokens.starts[r.i] ?? 0 }
        r.i++
        const lhsGroup = r.accept(T.arrowGroup)
        r.expect(T.colon)
        const lhsDir = side()
        const lhsInto = r.accept(T.into)
        let edgeTitle: string | undefined
        if (!r.accept(T.dashes)) {
          if (!is(T.dash)) {
            r.fail("'--' or '-'")
            break
          }
          r.i++
          edgeTitle = labelValue(r.expect(T.label))
          r.expect(T.dash)
        }
        const rhsInto = r.accept(T.into)
        const rhsDir = side()
        r.expect(T.colon)
        const rhs = named()
        const rhsGroup = r.accept(T.arrowGroup)
        edges.push({ lhs, lhsGroup, lhsDir, lhsInto, ...(edgeTitle === undefined ? {} : { title: edgeTitle }), rhsInto, rhsDir, rhs, rhsGroup })
        break
      }
      case T.align: {
        r.i++
        let direction: "row" | "column"
        if (is(T.row)) {
          r.i++
          direction = "row"
        } else if (is(T.column)) {
          r.i++
          direction = "column"
        } else {
          r.fail("'row' or 'column'")
          break
        }
        const members = [named(), named()]
        while (is(T.id)) members.push(named())
        aligns.push({ direction, members })
        break
      }
      default:
        r.fail("a group, a service, a junction, an edge, an alignment, a title, or a line break")
    }
    endOfLine()
  }
  if (r.error !== undefined) return Result.fail(r.error)
  return Result.succeed({ title, accTitle, accDescr, groups, services, junctions, edges, aligns })
}

const buildArchitecture = (parsed: ParsedArchitecture, sourceTitle: string | undefined): Result.Result<Model, L.Unread> => {
  // Mermaid's populate: every group, then services, junctions, edges, and alignments.
  const { title, accTitle, accDescr, groups, services, junctions, edges, aligns } = parsed
  const fail = (at: number, what: string, fix: string): L.Unread => L.unread(at, what, fix, "semantic")
  const registered = new Map<string, "node" | "group">()
  const parents = new Map<string, string | undefined>()
  const register = (kind: "service" | "junction" | "group", id: Named, parent: Named | undefined): L.Unread | undefined => {
    if (registered.has(id.id)) return fail(id.at, `The ${kind} id [${id.id}] is already in use by another ${registered.get(id.id)}`, "Give each one an id of its own")
    if (parent !== undefined) {
      if (id.id === parent.id) return fail(parent.at, `The ${kind} [${id.id}] cannot be placed within itself`, "Name another group")
      if (!registered.has(parent.id)) return fail(parent.at, `The ${kind} [${id.id}]'s parent does not exist. Please make sure the parent is created before this ${kind}`, "Declare the group first")
      if (registered.get(parent.id) === "node") return fail(parent.at, `The ${kind} [${id.id}]'s parent is not a group`, "Name a group")
    }
    registered.set(id.id, kind === "group" ? "group" : "node")
    parents.set(id.id, parent?.id)
    return undefined
  }
  for (const group of groups) {
    const err = register("group", group.id, group.in)
    if (err !== undefined) return Result.fail(err)
  }
  for (const service of services) {
    const err = register("service", service.id, service.in)
    if (err !== undefined) return Result.fail(err)
  }
  for (const junction of junctions) {
    const err = register("junction", junction.id, junction.in)
    if (err !== undefined) return Result.fail(err)
  }
  for (const edge of edges) {
    const ends = [["left", edge.lhs, edge.lhsGroup], ["right", edge.rhs, edge.rhsGroup]] as const
    for (const [endSide, id] of ends) {
      if (!registered.has(id.id)) return Result.fail(fail(id.at, `The ${endSide}-hand id [${id.id}] does not yet exist. Please create the service/group before declaring an edge to it.`, "Declare it first"))
    }
    for (const [endSide, id] of ends) {
      if (registered.get(id.id) !== "node") return Result.fail(fail(id.at, `The ${endSide}-hand id [${id.id}] is a group. Add {group} to a service inside it instead.`, "Name a service in the group"))
    }
    const parent = parents.get(edge.lhs.id)
    if (parent !== undefined && parent === parents.get(edge.rhs.id)) {
      for (const [endSide, id, crosses] of ends) {
        if (crosses) return Result.fail(fail(id.at, `The ${endSide}-hand id [${id.id}] is modified to traverse the group boundary, but the edge does not pass through two groups.`, "Take {group} off"))
      }
    }
  }
  for (const align of aligns) {
    if (align.members.length < 2) return Result.fail(fail(align.members[0]?.at ?? 0, `An align directive requires at least two members; got ${align.members.length}`, "List two or more"))
    const seen = new Set<string>()
    for (const member of align.members) {
      if (registered.get(member.id) !== "node") return Result.fail(fail(member.at, `align ${align.direction} references [${member.id}], which is not a service or junction`, "Name a service or junction"))
      if (seen.has(member.id)) return Result.fail(fail(member.at, `align ${align.direction} lists [${member.id}] more than once`, "List it once"))
      seen.add(member.id)
    }
  }

  const nonEmpty = (value: string | undefined): string | undefined => (value === undefined || value === "" ? undefined : value)
  const heading = title || sourceTitle
  const model: Model = {
    ...(heading === undefined || heading === "" ? {} : { title: heading }),
    ...(accTitle !== undefined && accTitle !== "" ? { accTitle: accTitle.replace(/^\s+/g, "") } : {}),
    ...(accDescr !== undefined && accDescr !== "" ? { accDescr: accDescr.replace(/\n\s+/g, "\n") } : {}),
    groups: groups.map((group): Group => ({
      id: group.id.id,
      ...(group.icon === undefined ? {} : { icon: group.icon }),
      ...(nonEmpty(group.title) === undefined ? {} : { title: group.title }),
      ...(group.in === undefined ? {} : { in: group.in.id })
    })),
    services: services.map((service): Service => ({
      id: service.id.id,
      ...(service.icon === undefined ? {} : { icon: service.icon }),
      ...(service.iconText === undefined ? {} : { text: service.iconText }),
      ...(nonEmpty(service.title) === undefined ? {} : { title: service.title }),
      ...(service.in === undefined ? {} : { in: service.in.id })
    })),
    junctions: junctions.map((junction): Junction => ({ id: junction.id.id, ...(junction.in === undefined ? {} : { in: junction.in.id }) })),
    edges: edges.map((edge): Edge => {
      const end = (id: string, endSide: Side, arrow: boolean, group: boolean): End => ({ id, side: endSide, ...(arrow ? { arrow: true } : {}), ...(group ? { group: true } : {}) })
      return {
        from: end(edge.lhs.id, edge.lhsDir, edge.lhsInto, edge.lhsGroup),
        to: end(edge.rhs.id, edge.rhsDir, edge.rhsInto, edge.rhsGroup),
        ...(nonEmpty(edge.title) === undefined ? {} : { title: edge.title })
      }
    }),
    aligns: aligns.map((align): Align => ({ direction: align.direction, members: align.members.map((member) => member.id) }))
  }
  return Result.succeed(model)
}

/**
 * Mermaid's `architecture`, read into the architecture diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: architecture,
  keywords: [["architecture", /^\s*architecture/]],
  decode: (text) =>
    L.read<Model>(text, (source, src) => {
      const parsed = parseArchitecture(src)
      if (Result.isFailure(parsed)) return Result.fail(parsed.failure)
      return buildArchitecture(parsed.success, source.title)
    }),
  encode: Reader.always((model) => {
    const lines: Array<string> = []
    lines.push(...frontMatter(model.title))
    lines.push("architecture-beta", ...Emit.accLines(model))
    const bracket = (text: string): string => (/[[\]"'\\]|^\s|\s$/.test(text) ? `["${text.replace(/"/g, "\\\"")}"]` : `[${text}]`)
    const inside = (parent: string | undefined): string => (parent === undefined ? "" : ` in ${parent}`)
    for (const group of model.groups) lines.push(`  group ${group.id}${group.icon === undefined ? "" : `(${group.icon})`}${group.title === undefined ? "" : bracket(group.title)}${inside(group.in)}`)
    for (const service of model.services) {
      const icon = service.text !== undefined ? ` "${service.text.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"` : service.icon === undefined ? "" : `(${service.icon})`
      lines.push(`  service ${service.id}${icon}${service.title === undefined ? "" : bracket(service.title)}${inside(service.in)}`)
    }
    for (const junction of model.junctions) lines.push(`  junction ${junction.id}${inside(junction.in)}`)
    for (const edge of model.edges) {
      const left = `${edge.from.id}${edge.from.group === true ? "{group}" : ""}:${edge.from.side}${edge.from.arrow === true ? "<" : ""}`
      const right = `${edge.to.arrow === true ? ">" : ""}${edge.to.side}:${edge.to.id}${edge.to.group === true ? "{group}" : ""}`
      lines.push(`  ${left} ${edge.title === undefined ? "--" : `-${bracket(edge.title)}-`} ${right}`)
    }
    for (const align of model.aligns) lines.push(`  align ${align.direction} ${align.members.join(" ")}`)
    return lines.join("\n") + "\n"
  })
})
