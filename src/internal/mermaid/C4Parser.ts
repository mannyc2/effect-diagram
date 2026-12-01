/**
 * The parser and builder of a C4 diagram's text: the tokens of C4Lexer read into the elements, boundaries and
 * relations the text writes, as Mermaid's C4 database puts them together. Every failure is thrown as a
 * `Failure`, which the reader turns into a problem at the text's line; nothing else here throws and nothing is
 * an Effect.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/c4/parser.ts, db.ts, types.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele. The parser follows Pele's token by token so
 * that the two read the same texts; the builder keeps what the model holds and the fields the styles are made
 * of, and sets nothing else aside.
 */
import { Result } from "effect"
import { T, TOKEN_NAMES, tokenize } from "./C4Lexer.ts"
import { Failure, quotedText } from "./PeleText.ts"

/** A `$key="value"` argument. */
export interface Named {
  key: string
  value: string
}

export type Attr = string | Named

/** The fields an element, a boundary or a relation may have, as Mermaid keeps them. */
interface Fields {
  label: string
  type?: string | undefined
  descr?: string | undefined
  techn?: string | undefined
  sprite?: string | undefined
  tags?: string | undefined
  link?: string | undefined
  bgColor?: string | undefined
  fontColor?: string | undefined
  borderColor?: string | undefined
  textColor?: string | undefined
  lineColor?: string | undefined
  shadowing?: string | undefined
  shape?: string | undefined
  legendText?: string | undefined
  legendSprite?: string | undefined
}

export interface Element extends Fields {
  alias: string
  parent: Boundary | undefined
}

export interface Shape extends Element {
  /** Mermaid's own word: person, external_system_db, container_queue and so on. */
  kind: string
}

export type BoundaryKeyword = "enterprise" | "system" | "container" | "boundary" | "node"

export interface Boundary extends Element {
  keyword?: BoundaryKeyword | undefined
  /** Set on deployment nodes: node, nodeL or nodeR. */
  nodeType?: string | undefined
  /** The type was an argument of the statement's own, not the one Mermaid fills in. */
  typed?: boolean | undefined
}

export interface Rel extends Fields {
  type: string
  from: string
  to: string
}

const ELEMENT_FIELDS: ReadonlySet<string> = new Set([
  "label",
  "type",
  "descr",
  "techn",
  "sprite",
  "tags",
  "link",
  "bgColor",
  "fontColor",
  "borderColor",
  "shadowing",
  "shape",
  "legendText",
  "legendSprite"
])
const REL_FIELDS: ReadonlySet<string> = new Set(["label", "descr", "techn", "sprite", "tags", "link", "textColor", "lineColor"])

type Target = Element | Rel

const setField = (target: Target, key: string, value: string): void => {
  switch (key) {
    case "label": target.label = value; break
    case "type": target.type = value; break
    case "descr": target.descr = value; break
    case "techn": target.techn = value; break
    case "sprite": target.sprite = value; break
    case "tags": target.tags = value; break
    case "link": target.link = value; break
    case "bgColor": target.bgColor = value; break
    case "fontColor": target.fontColor = value; break
    case "borderColor": target.borderColor = value; break
    case "textColor": target.textColor = value; break
    case "lineColor": target.lineColor = value; break
    case "shadowing": target.shadowing = value; break
    case "shape": target.shape = value; break
    case "legendText": target.legendText = value; break
    case "legendSprite": target.legendSprite = value; break
  }
}

// Mermaid assigns a named argument to whatever property it names, structural ones included. Here it reaches
// only the fields above; the offsets of a relation and any other name set nothing.
const named = (target: Target, attr: Named): void => {
  const rel = "from" in target
  if ((rel ? REL_FIELDS : ELEMENT_FIELDS).has(attr.key)) setField(target, attr.key, attr.value)
}

// A positional argument fills the field of its slot. A named one fills the field it names, whichever slot it is in.
const put = (target: Target, field: string, attr: Attr | undefined): void => {
  if (attr === undefined) return
  if (typeof attr === "string") setField(target, field, attr)
  else named(target, attr)
}

const text = (target: Target, field: "descr" | "techn", attr: Attr | undefined): void => {
  if (attr === undefined) target[field] ??= ""
  else put(target, field, attr)
}

const label = (target: Target, attr: Attr | undefined): void => {
  if (typeof attr === "object") {
    target.label = ""
    named(target, attr)
  } else {
    target.label = attr ?? ""
  }
}

/** The elements, boundaries and relations of a text, put together as Mermaid's C4 database does. */
export class C4Builder {
  c4Type: string | undefined
  title: string | undefined
  readonly shapes: Array<Shape> = []
  /** The first boundary is the unnamed one that holds everything at the top level. */
  readonly root: Boundary = { alias: "global", label: "global", type: "global", parent: undefined }
  readonly boundaries: Array<Boundary> = [this.root]
  readonly rels: Array<Rel> = []
  shapeInRow = 4
  boundaryInRow = 2

  private readonly shapeIndex = new Map<string, Shape>()
  private readonly boundaryIndex = new Map<string, Boundary>()
  private readonly relIndex = new Map<string, Map<string, Rel>>()
  private current: Boundary = this.root
  private readonly stack: Array<Boundary> = []

  private element<E extends Element>(list: Array<E>, index: Map<string, E>, alias: Attr, title: Attr | undefined, create: () => E): E {
    let el = typeof alias === "string" ? index.get(alias) : undefined
    if (el === undefined) {
      el = create()
      list.push(el)
      if (typeof alias === "string") {
        el.alias = alias
        index.set(alias, el)
      } else named(el, alias)
    }
    label(el, title)
    return el
  }

  // alias, label, ?descr, ?sprite, ?tags, $link
  addPersonOrSystem(kind: string, attrs: Array<Attr>): void {
    const shape = this.element(this.shapes, this.shapeIndex, attrs[0] ?? "", attrs[1], () => ({ alias: "", label: "", parent: undefined, kind }))
    text(shape, "descr", attrs[2])
    this.finishShape(shape, kind, attrs, 3)
  }

  // alias, label, ?techn, ?descr, ?sprite, ?tags, $link
  addContainer(kind: string, attrs: Array<Attr>): void {
    const shape = this.element(this.shapes, this.shapeIndex, attrs[0] ?? "", attrs[1], () => ({ alias: "", label: "", parent: undefined, kind }))
    text(shape, "techn", attrs[2])
    text(shape, "descr", attrs[3])
    this.finishShape(shape, kind, attrs, 4)
  }

  private finishShape(shape: Shape, kind: string, attrs: Array<Attr>, at: number): void {
    put(shape, "sprite", attrs[at])
    put(shape, "tags", attrs[at + 1])
    put(shape, "link", attrs[at + 2])
    shape.kind = kind
    shape.parent = this.current
  }

  private boundary(attrs: Array<Attr>, fallback: string, given: boolean): Boundary {
    const boundary = this.element(this.boundaries, this.boundaryIndex, attrs[0] ?? "", attrs[1], () => ({ alias: "", label: "", parent: undefined }))
    if (attrs[2] === undefined) boundary.type = fallback
    else {
      put(boundary, "type", attrs[2])
      boundary.typed = given
    }
    return boundary
  }

  private open(boundary: Boundary): void {
    boundary.parent = this.current
    this.stack.push(this.current)
    this.current = boundary
  }

  // alias, label, ?type, ?tags, $link
  addBoundary(keyword: BoundaryKeyword, attrs: Array<Attr>, given: boolean): void {
    const boundary = this.boundary(attrs, keyword === "container" ? "container" : "system", given)
    boundary.keyword = keyword
    put(boundary, "tags", attrs[3])
    put(boundary, "link", attrs[4])
    this.open(boundary)
  }

  // alias, label, ?type, ?descr, ?sprite, ?tags, $link
  addDeploymentNode(nodeType: string, attrs: Array<Attr>): void {
    const boundary = this.boundary(attrs, "node", true)
    boundary.keyword = "node"
    text(boundary, "descr", attrs[3])
    put(boundary, "sprite", attrs[4])
    put(boundary, "tags", attrs[5])
    put(boundary, "link", attrs[6])
    boundary.nodeType = nodeType
    this.open(boundary)
  }

  popBoundaryParseStack(): void {
    this.current = this.stack.pop() ?? this.root
  }

  // from, to, label, ?techn, ?descr, ?sprite, ?tags, $link
  addRel(type: string, attrs: Array<Attr>): void {
    const from = attrs[0]
    const to = attrs[1]
    if (from === undefined || to === undefined || attrs[2] === undefined) return
    const known = typeof from === "string" && typeof to === "string"
    let rel = known ? this.relIndex.get(from)?.get(to) : undefined
    if (rel === undefined) {
      rel = { type, from: "", to: "", label: "" }
      this.rels.push(rel)
      if (known) {
        let targets = this.relIndex.get(from)
        if (targets === undefined) this.relIndex.set(from, (targets = new Map()))
        targets.set(to, rel)
      }
      if (typeof from === "string") rel.from = from
      if (typeof to === "string") rel.to = to
    }
    rel.type = type
    label(rel, attrs[2])
    text(rel, "techn", attrs[3])
    text(rel, "descr", attrs[4])
    put(rel, "sprite", attrs[5])
    put(rel, "tags", attrs[6])
    put(rel, "link", attrs[7])
  }

  private shapeOrBoundary(alias: string): Element | undefined {
    return this.shapeIndex.get(alias) ?? this.boundaryIndex.get(alias)
  }

  // elementName, ?bgColor, ?fontColor, ?borderColor, ?shadowing, ?shape, ?sprite, ?techn, ?legendText, ?legendSprite
  updateElStyle(attrs: Array<Attr>): void {
    const el = typeof attrs[0] === "string" ? this.shapeOrBoundary(attrs[0]) : undefined
    if (el === undefined) return
    put(el, "bgColor", attrs[1])
    put(el, "fontColor", attrs[2])
    put(el, "borderColor", attrs[3])
    put(el, "shadowing", attrs[4])
    put(el, "shape", attrs[5])
    put(el, "sprite", attrs[6])
    put(el, "techn", attrs[7])
    put(el, "legendText", attrs[8])
    put(el, "legendSprite", attrs[9])
  }

  // from, to, ?textColor, ?lineColor, ?offsetX, ?offsetY
  updateRelStyle(attrs: Array<Attr>): void {
    const from = attrs[0]
    const to = attrs[1]
    const rel = typeof from === "string" && typeof to === "string" ? this.relIndex.get(from)?.get(to) : undefined
    if (rel === undefined) return
    put(rel, "textColor", attrs[2])
    put(rel, "lineColor", attrs[3])
    for (const offset of [attrs[4], attrs[5]]) if (offset !== undefined && typeof offset !== "string") named(rel, offset)
  }

  // ?c4ShapeInRow, ?c4BoundaryInRow. As in Mermaid, the slot decides which one a value sets, not its name.
  updateLayoutConfig(attrs: Array<Attr>): void {
    const count = (attr: Attr | undefined): number => (attr === undefined ? NaN : parseInt(typeof attr === "string" ? attr : attr.value))
    const shapes = count(attrs[0])
    const boundaries = count(attrs[1])
    if (shapes >= 1) this.shapeInRow = shapes
    if (boundaries >= 1) this.boundaryInRow = boundaries
  }
}

// ---------------------------------------------------------------------------------------------- words

/** What a grammar token is, in words. */
const WORDS: Readonly<Record<number, string>> = {
  [T.END]: "the end of the text",
  [T.EOF]: "the end of the text",
  [T.EOF_IN_STRUCT]: "the end of the text, inside brackets that are still open",
  [T.NEWLINE]: "the end of the line",
  [T.LBRACE]: "a `{`",
  [T.RBRACE]: "a `}`",
  [T.STR]: "an argument",
  [T.STR_KEY]: "a `$key`",
  [T.STR_VALUE]: "a `\"value\"`",
  [T.ATTRIBUTE_EMPTY]: "an empty argument",
  [T.title]: "a title",
  [T.accDescription]: "a description",
  [T.acc_title]: "accTitle",
  [T.acc_descr]: "accDescr",
  [T.acc_title_value]: "the accessible title",
  [T.acc_descr_value]: "the accessible description",
  [T.acc_descr_multiline_value]: "the accessible description",
  [T.direction_tb]: "a `direction` line",
  [T.direction_bt]: "a `direction` line",
  [T.direction_rl]: "a `direction` line",
  [T.direction_lr]: "a `direction` line"
}

const HEADERS = "the header C4Context, C4Container, C4Component, C4Dynamic or C4Deployment"
const ARGUMENTS = "an argument, such as `\"text\"` or `$key=\"value\"`"
const STATEMENTS = "a statement such as Person(...), System(...), Container(...), a boundary, Rel(...), or `title`"

// ---------------------------------------------------------------------------------------------- the parser

const KINDS = [
  "person",
  "external_person",
  "system",
  "system_db",
  "system_queue",
  "external_system",
  "external_system_db",
  "external_system_queue",
  "container",
  "container_db",
  "container_queue",
  "external_container",
  "external_container_db",
  "external_container_queue",
  "component",
  "component_db",
  "component_queue",
  "external_component",
  "external_component_db",
  "external_component_queue"
]
const REL_TYPES = ["rel", "birel", "rel_u", "rel_d", "rel_l", "rel_r", "rel_b", "rel"]
const NODE_TYPES = ["node", "nodeL", "nodeR"]

// Where the parser is in a boundary or at the top.
const P = { Item: 0, Diagram: 1, ItemOrEnd: 2, AfterOther: 3, AfterDiagram: 4 } as const

const isOther = (t: number): boolean => t === T.title || t === T.accDescription || t === T.acc_title || t === T.acc_descr || t === T.acc_descr_multiline_value

const isDiagram = (t: number): boolean => t >= T.PERSON && t <= T.UPDATE_LAYOUT_CONFIG

/** Reads the text the way the grammar of Mermaid's C4 diagram does, and calls the builder as its actions do. */
export const parseC4 = (src: string, db: C4Builder): Result.Result<void, Failure> => {
  const { types, starts, ends } = tokenize(src)
  let i = 0
  let failed: Failure | undefined

  const typeAt = (): number => types[i] ?? T.END
  const text = (at: number): string => src.slice(starts[at] ?? src.length, ends[at] ?? src.length)

  const fail = (expected: string): Failure => {
    if (failed !== undefined) return failed
    const type = typeAt()
    if (type === T.ERROR) {
      failed = new Failure(
        "unreadable",
        starts[i] ?? src.length,
        "The text here isn't part of any C4 statement",
        "A C4 diagram's lines are the header, a title, elements, boundaries, relations and style updates",
        "Rewrite the line as one of those, or take it out"
      )
    } else {
      const got = type === T.END || type === T.EOF || type === T.EOF_IN_STRUCT ? (WORDS[type] ?? "") : quotedText(text(i), WORDS[type] ?? TOKEN_NAMES[type] ?? "something else")
      failed = new Failure(
        "unexpected",
        starts[i] ?? src.length,
        `Expected ${expected} here, but found ${got}`,
        "The C4 grammar needs that next at this point in the statement",
        `Write ${expected} here, or check the statement before it`
      )
    }
    i = types.length
    return failed
  }
  const expect = (type: number): void => {
    if (typeAt() !== type) {
      fail(WORDS[type] ?? TOKEN_NAMES[type] ?? "the next part of the statement")
      return
    }
    i++
  }

  const attributes = (): Array<Attr> => {
    const attrs: Array<Attr> = []
    for (;;) {
      const t = typeAt()
      if (t === T.STR) {
        attrs.push(text(i++).trim())
      } else if (t === T.ATTRIBUTE_EMPTY) {
        attrs.push("")
        i++
      } else if (t === T.STR_KEY) {
        i++
        if (typeAt() !== T.STR_VALUE) {
          fail("`=\"value\"` after the `$key`")
          return attrs
        }
        attrs.push({ key: text(i - 1).trim(), value: text(i).trim() })
        i++
      } else {
        break
      }
    }
    if (attrs.length === 0) fail(ARGUMENTS)
    return attrs
  }

  const other = (t: number): void => {
    if (t === T.title) {
      db.title = text(i++).substring(6)
    } else if (t === T.accDescription || t === T.acc_descr_multiline_value) {
      i++
    } else {
      i++
      if (t === T.acc_title) {
        if (typeAt() !== T.acc_title_value) {
          fail("the accessible title after `accTitle:`")
          return
        }
        // The grammar hands `accTitle:` to setTitle, so it becomes the visible title.
        db.title = text(i++).trim()
      } else {
        if (typeAt() !== T.acc_descr_value) {
          fail("the accessible description after `accDescr:`")
          return
        }
        i++
      }
    }
  }

  // Returns true when the statement opens a boundary.
  const diagram = (t: number): boolean => {
    i++
    const attrs = attributes()
    if (failed !== undefined) return false
    if (t <= T.COMPONENT_EXT_QUEUE) {
      const kind = KINDS[t - T.PERSON] ?? ""
      if (t <= T.SYSTEM_EXT_QUEUE) db.addPersonOrSystem(kind, attrs)
      else db.addContainer(kind, attrs)
    } else if (t <= T.NODE_R) {
      const spliced = t === T.ENTERPRISE_BOUNDARY || t === T.SYSTEM_BOUNDARY || t === T.CONTAINER_BOUNDARY
      if (t === T.ENTERPRISE_BOUNDARY) attrs.splice(2, 0, "ENTERPRISE")
      else if (t === T.SYSTEM_BOUNDARY) attrs.splice(2, 0, "SYSTEM")
      else if (t === T.CONTAINER_BOUNDARY) attrs.splice(2, 0, "CONTAINER")
      if (t >= T.NODE) db.addDeploymentNode(NODE_TYPES[t - T.NODE] ?? "node", attrs)
      else {
        const keyword: BoundaryKeyword = t === T.ENTERPRISE_BOUNDARY ? "enterprise" : t === T.SYSTEM_BOUNDARY ? "system" : t === T.CONTAINER_BOUNDARY ? "container" : "boundary"
        db.addBoundary(keyword, attrs, !spliced)
      }
      if (typeAt() === T.LBRACE) {
        i++
        expect(T.NEWLINE)
      } else if (typeAt() === T.NEWLINE) {
        i++
        expect(T.LBRACE)
        if (typeAt() === T.NEWLINE) i++
      } else {
        fail("a `{` to open the boundary")
      }
      return true
    } else if (t <= T.REL_INDEX) {
      // RelIndex takes a sequence number first, which Mermaid ignores.
      if (t === T.REL_INDEX) attrs.splice(0, 1)
      db.addRel(REL_TYPES[t - T.REL] ?? "rel", attrs)
    } else if (t === T.UPDATE_EL_STYLE) {
      db.updateElStyle(attrs)
    } else if (t === T.UPDATE_REL_STYLE) {
      db.updateRelStyle(attrs)
    } else {
      db.updateLayoutConfig(attrs)
    }
    return false
  }

  const header = typeAt()
  if (header < T.C4_CONTEXT || header > T.C4_DEPLOYMENT) return Result.fail(fail(HEADERS))
  i++
  expect(T.NEWLINE)
  if (failed !== undefined) return Result.fail(failed)

  let depth = 0
  let state: number = P.Item
  for (;;) {
    if (failed !== undefined) return Result.fail(failed)
    const t = typeAt()
    if (state === P.AfterOther || state === P.AfterDiagram) {
      if (t === T.NEWLINE) {
        i++
        state = P.ItemOrEnd
        continue
      }
      if (state === P.AfterOther && isDiagram(t)) {
        state = P.Diagram
        continue
      }
    } else if (isDiagram(t)) {
      if (diagram(t)) {
        depth++
        state = P.Diagram
      } else {
        state = P.AfterDiagram
      }
      continue
    } else if (isOther(t) && state !== P.Diagram) {
      other(t)
      state = P.AfterOther
      continue
    } else if (state !== P.ItemOrEnd) {
      fail(state === P.Diagram ? "a statement such as Person(...), System(...), Container(...), a boundary or Rel(...)" : STATEMENTS)
      continue
    }

    if (depth > 0) {
      if (t !== T.RBRACE) {
        fail("the end of the line, or a `}` to close the boundary")
        continue
      }
      i++
      db.popBoundaryParseStack()
      depth--
      state = P.AfterDiagram
    } else {
      if (t !== T.EOF) {
        fail("the end of the line, or the end of the text")
        continue
      }
      i++
      expect(T.END)
      if (failed !== undefined) return Result.fail(failed)
      db.c4Type = text(0)
      return Result.succeed(undefined)
    }
  }
}
