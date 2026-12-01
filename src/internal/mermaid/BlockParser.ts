/**
 * The parser and builder of a block diagram's text: the tokens of BlockLexer read into the statements the text
 * writes, and those put in their blocks, groups, spaces and links as Mermaid's block database puts them. Every
 * failure is thrown as a `Failure`, which the reader turns into a problem at the text's line; nothing else
 * here throws and nothing is an Effect.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/block/parser.ts, db.ts, types.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele. The parser follows Pele's token by
 * token so that the two read the same texts. Where Pele makes a space block one cell at a time, one space of
 * so many cells is kept, and an unnamed group is called `group-1`, `group-2` and so on in the order it closes.
 * Where Pele puts a block where a link first names it, it is put where its own statement is, and where Pele
 * drops what a group's second statement holds, the group holds it.
 */
import { Result } from "effect"
import { T, TOKEN_NAMES, tokenize } from "./BlockLexer.ts"
import { Failure, quotedText } from "./PeleText.ts"

/** One thing a statement says, as Pele keeps it: a block, a link, a group, or a setting. */
export interface Raw {
  id?: string | undefined
  type?: string | undefined
  label?: string | undefined
  children?: Array<Raw> | undefined
  columns?: number | undefined
  widthInColumns?: number | undefined
  /** The cells a `space` statement asked for. */
  width?: number | undefined
  directions?: Array<string> | undefined
  classes?: Array<string> | undefined
  styles?: string | undefined
  start?: string | undefined
  end?: string | undefined
  arrowTypeStart?: string | undefined
  arrowTypeEnd?: string | undefined
  thickness?: string | undefined
  pattern?: string | undefined
  css?: string | undefined
  styleClass?: string | undefined
  stylesStr?: string | undefined
  /**
   * Where in the prepared text the statement starts, for a space; where its names start, for a class or style
   * statement; and for a block no statement declares, where the first statement that names it names it.
   */
  at?: number | undefined
  /** A link's end, which names its block: a statement of the block's own, before the link or after it, places it. */
  linked?: boolean | undefined
  /** Where in the prepared text its style starts: a style statement's or a classDef's, and a block's, from its style statement. */
  stylesAt?: number | undefined
}

type Statement = Raw | Array<Raw>

// ---------------------------------------------------------------------------------------------- words

/** What a grammar token is, in words. */
const WORDS: Readonly<Record<number, string>> = {
  [T.KEY]: "the word `block`",
  [T.NODE_ID]: "a block's name",
  [T.STR]: "a label in double quotes",
  [T.MD_STR]: "a label in double quotes",
  [T.NODE_DEND]: "the closing bracket of the block's shape",
  [T.BLOCK_ARROW_END]: "the closing `]>(...)` of an arrow block",
  [T.DIR]: "a direction: right, left, up, down, x or y",
  [T.LINK_LABEL]: "a link's label",
  [T.LINK]: "the end of the link, such as `-->`",
  [T.CLASSDEF_ID]: "a class name",
  [T.CLASSDEF_STYLEOPTS]: "the class's styles",
  [T.CLASSENTITY_IDS]: "the names of the blocks the class is for",
  [T.STYLECLASS]: "the class name",
  [T.STYLE_ENTITY_IDS]: "the names of the blocks the style is for",
  [T.STYLE_DEFINITION_DATA]: "the style",
  [T.END]: "the end of the text",
  [T.EOF]: "the end of the text",
  [T.end]: "`end`"
}

const STATEMENTS = "a block's name, `columns`, `space`, `block`, `classDef`, `class` or `style`"

const found = (types: ReadonlyArray<number>, texts: ReadonlyArray<string>, at: number): string => {
  const type = types[at]
  if (type === T.END || type === T.EOF || type === undefined) return "the end of the text"
  const text = texts[at] ?? ""
  if (type === T.end) return "`end`"
  return quotedText(text, WORDS[type] ?? TOKEN_NAMES[type] ?? "something else")
}

// ---------------------------------------------------------------------------------------------- the database's parts

const MAX_SPACES = 100000

/** The word Mermaid's shape brackets stand for, as Pele's database names it. */
const typeOf = (typeStr: string | undefined): string => {
  switch (typeStr) {
    case "[]": return "square"
    case "()": return "round"
    case "(())": return "circle"
    case ">]": return "rect_left_inv_arrow"
    case "{}": return "diamond"
    case "{{}}": return "hexagon"
    case "([])": return "stadium"
    case "[[]]": return "subroutine"
    case "[()]": return "cylinder"
    case "((()))": return "doublecircle"
    case "[//]": return "lean_right"
    case "[\\\\]": return "lean_left"
    case "[/\\]": return "trapezoid"
    case "[\\/]": return "inv_trapezoid"
    case "<[]>": return "block_arrow"
    default: return "na"
  }
}

const endOf = (link: string): string => {
  switch (link.trim().slice(-1)) {
    case "x": return "arrow_cross"
    case "o": return "arrow_circle"
    case ">": return "arrow_point"
    default: return ""
  }
}

const startOf = (link: string): string => {
  switch (link.trim().charAt(0)) {
    case "x": return "arrow_cross"
    case "o": return "arrow_circle"
    case "<": return "arrow_point"
    default: return "arrow_open"
  }
}

const thicknessOf = (link: string): string => (link.includes("==") ? "thick" : "normal")

const patternOf = (link: string): string => (link.includes(".-") ? "dotted" : "solid")

/** A style as a statement writes it, and where in the prepared text it starts. */
export type Written = Readonly<{ css: string; at: number }>

/** The blocks and links of a text, put together as Mermaid's block database does. */
export class BlockBuilder {
  readonly root: Raw = { id: "root", type: "composite", children: [], columns: -1 }
  readonly edges: Array<Raw> = []
  /** What each `classDef` says, by class name, as written, one entry for each `classDef` of the name. */
  readonly classes = new Map<string, Array<Written>>()
  /** Each block's style that a later style statement for the block took the place of, as Mermaid's does, with the block's name. */
  readonly replaced: Array<Written & Readonly<{ id: string }>> = []
  private readonly byId = new Map<string, Raw>()
  /** Ids that a class or style statement named before any block had them. */
  private readonly pending = new Set<string>()
  private groups = 0
  private spaces = 0

  generateId(): string {
    return `group-${++this.groups}`
  }

  private addClass(id: string, written: Written): void {
    const list = this.classes.get(id)
    if (list === undefined) this.classes.set(id, [written])
    else list.push(written)
  }

  /** A statement, whose names start at `at`, names a block that a later one declares: it waits for it. */
  private named(id: string, at: number | undefined): Raw {
    let block = this.byId.get(id)
    if (block === undefined) {
      block = { id, type: "na", children: [], at }
      this.byId.set(id, block)
      this.pending.add(id)
    }
    return block
  }

  /** The blocks that class and style statements name and no statement declares, which Mermaid draws nowhere. */
  unplaced(): ReadonlyArray<Raw> {
    return [...this.pending].flatMap((id) => this.byId.get(id) ?? [])
  }

  setHierarchy(statements: Array<Statement>): Result.Result<void, Failure> {
    type Frame = { list: Array<Raw>; at: number; parent: Raw; children: Array<Raw> }
    const frame = (items: Array<Statement>, parent: Raw): Frame => ({ list: items.flat(), at: 0, parent, children: [] })
    const declared = declaredIn(statements)
    // The ends of links that name a block a statement of its own declares, taken into the block once every statement is.
    const linkEnds: Array<Raw> = []
    const stack: Array<Frame> = [frame(statements, this.root)]
    for (let f = stack[stack.length - 1]; f !== undefined; f = stack[stack.length - 1]) {
      if (f.at === f.list.length) {
        // A group declared again holds what each of its statements holds, in turn.
        f.parent.children = [...(f.parent.children ?? []), ...f.children]
        stack.pop()
        continue
      }
      const block = f.list[f.at++]
      if (block === undefined) continue
      switch (block.type) {
        case "classDef":
          this.addClass(block.id ?? "", { css: block.css ?? "", at: block.stylesAt ?? 0 })
          continue
        case "applyClass":
          for (const id of (block.id ?? "").split(",")) (this.named(id.trim(), block.at).classes ??= []).push(block.styleClass ?? "")
          continue
        case "applyStyles":
          if (block.stylesStr !== undefined && block.stylesStr !== "") {
            const styled = this.named(block.id ?? "", block.at)
            if (styled.styles !== undefined) this.replaced.push({ id: styled.id ?? "", css: styled.styles, at: styled.stylesAt ?? 0 })
            styled.styles = block.stylesStr
            styled.stylesAt = block.stylesAt
          }
          continue
        case "column-setting":
          f.parent.columns = block.columns ?? -1
          continue
        case "edge":
          this.edges.push(block)
          continue
        case "space": {
          const width = block.width ?? 1
          if (!(width <= MAX_SPACES - this.spaces)) {
            return Result.fail(new Failure(
              "too-many-spaces",
              block.at ?? 0,
              `The diagram asks for more than ${MAX_SPACES} empty cells in all`,
              `Mermaid holds at most ${MAX_SPACES} space blocks in a block diagram`,
              "Ask for fewer cells with `space:N`"
            ))
          }
          this.spaces += Math.max(width, 0)
          if (width > 0) f.children.push({ type: "space", width })
          continue
        }
      }

      // A group whose header was a link statement has no id of its own.
      block.id ??= this.generateId()
      if (block.label === undefined || block.label === "") block.label = block.type === "composite" ? "" : block.id
      // A link's end only names a block that has a statement of its own: that statement places it, before the link
      // or after it, and what the links say of the block is taken after what its own statements say.
      if (block.linked === true && declared.has(block.id)) {
        linkEnds.push(block)
        continue
      }
      const known = this.byId.get(block.id)
      const fresh = known === undefined || this.pending.delete(block.id)
      if (!fresh) {
        merge(known, block)
      } else {
        if (known !== undefined) {
          block.classes = known.classes
          block.styles = known.styles
          block.stylesAt = known.stylesAt
        }
        this.byId.set(block.id, block)
      }

      const inner = block.children
      block.children = []
      if (fresh) f.children.push(block)
      if (inner !== undefined && inner.length > 0) stack.push(frame(inner, known === undefined || fresh ? block : known))
    }
    for (const end of linkEnds) {
      const block = this.byId.get(end.id ?? "")
      if (block !== undefined) merge(block, end)
    }
    return Result.succeed(undefined)
  }
}

/** What a later statement says of a block it names again, as Mermaid takes it: its shape and its label, where it gives them. */
const merge = (block: Raw, later: Raw): void => {
  if (later.type !== "na") block.type = later.type
  if (later.label !== later.id) block.label = later.label
}

/** The statements that are no block: settings, classes, styles, spaces and links. */
const SETTINGS: ReadonlySet<string | undefined> = new Set(["classDef", "applyClass", "applyStyles", "column-setting", "edge", "space"])

/** The ids of the blocks a statement of their own declares, at any depth, as against those a link only names. */
const declaredIn = (statements: Array<Statement>): ReadonlySet<string> => {
  const declared = new Set<string>()
  const lists: Array<Array<Statement>> = [statements]
  for (let list = lists.pop(); list !== undefined; list = lists.pop()) {
    for (const raw of list.flat()) {
      if (raw.children !== undefined) lists.push(raw.children)
      if (raw.linked !== true && raw.id !== undefined && !SETTINGS.has(raw.type)) declared.add(raw.id)
    }
  }
  return declared
}

// ---------------------------------------------------------------------------------------------- the parser

export const parseBlock = (src: string, db: BlockBuilder): Result.Result<void, Failure> => {
  const { types, texts, starts } = tokenize(src)
  let i = 0
  let failed: Failure | undefined

  const typeAt = (): number => types[i] ?? T.END
  const textAt = (at: number): string => texts[at] ?? ""
  const startAt = (at: number): number => starts[at] ?? src.length

  const fail = (expected: string): void => {
    if (failed !== undefined) return
    const type = typeAt()
    failed = type === T.ERROR
      ? new Failure(
        "unreadable",
        startAt(i),
        "The text here isn't part of any block diagram statement",
        `A block diagram's lines are ${STATEMENTS}, and links between blocks`,
        "Rewrite the line as one of those, or take it out"
      )
      : new Failure(
        "unexpected",
        startAt(i),
        `Expected ${expected} here, but found ${found(types, texts, i)}`,
        "The block diagram's grammar needs that next at this point in the line",
        `Write ${expected} here, or check the statement before it`
      )
    i = types.length
  }

  const expectType = (type: number): string => {
    if (typeAt() !== type) {
      fail(WORDS[type] ?? TOKEN_NAMES[type] ?? "the next part of the statement")
      return ""
    }
    return textAt(i++)
  }

  /** The token's text without the blanks at its ends, and where in the prepared text what is left starts. */
  const trimmed = (type: number): Readonly<{ text: string; at: number }> => {
    const start = startAt(i)
    const text = expectType(type)
    return { text: text.trim(), at: start + text.length - text.trimStart().length }
  }

  type NodeInfo = { id: string; label?: string; typeStr?: string; directions?: Array<string> }

  const node = (): NodeInfo => {
    const id = expectType(T.NODE_ID)
    if (typeAt() === T.NODE_DSTART) {
      const open = textAt(i++)
      const label = expectType(T.STR)
      return { id, label, typeStr: open + expectType(T.NODE_DEND) }
    }
    if (typeAt() === T.BLOCK_ARROW_START) {
      const open = textAt(i++)
      const label = expectType(T.STR)
      const directions = [expectType(T.DIR)]
      while (typeAt() === T.DIR) directions.push(textAt(i++))
      return { id, label, typeStr: open + expectType(T.BLOCK_ARROW_END), directions }
    }
    return { id }
  }

  const nodeStatement = (): Statement => {
    const first = node()
    const size = typeAt() === T.SIZE ? parseInt(textAt(i++), 10) : 1
    let from: Raw = { id: first.id, label: first.label, type: typeOf(first.typeStr), directions: first.directions, widthInColumns: size }
    let chain: Array<Raw> | undefined
    while (typeAt() === T.LINK || typeAt() === T.START_LINK) {
      let label = ""
      if (types[i++] === T.START_LINK) {
        expectType(T.LINK_LABEL)
        label = expectType(T.STR)
        expectType(T.LINK)
      }
      const link = textAt(i - 1)
      const to = node()
      // Mermaid keeps only the last link of `A --> B --> C` and loses its start. Here every link counts.
      chain ??= [{ id: from.id, label: from.label, type: from.type, directions: from.directions, linked: true }]
      const previous = chain[chain.length - 1]?.id ?? ""
      from = { id: to.id, label: to.label, type: typeOf(to.typeStr), directions: to.directions, linked: true }
      chain.push(
        {
          id: `${previous}-${to.id}`,
          start: previous,
          end: to.id,
          label,
          type: "edge",
          thickness: thicknessOf(link),
          pattern: patternOf(link),
          directions: to.directions,
          arrowTypeEnd: endOf(link),
          arrowTypeStart: startOf(link)
        },
        from
      )
    }
    return chain ?? from
  }

  // The grammar inlines a document's last statement when it is a list.
  const closeDocument = (list: Array<Statement>): Array<Statement> => {
    const last = list[list.length - 1]
    if (!Array.isArray(last)) return list
    list.pop()
    return list.concat(last)
  }

  const STATEMENT_START = `${STATEMENTS}`

  expectType(T.KEY)
  if (failed !== undefined) return Result.fail(failed)
  // Groups nest without recursion: each open one keeps the statement list of its parent.
  const open: Array<{ list: Array<Statement>; header: Statement | undefined }> = []
  let list: Array<Statement> = []
  for (;;) {
    if (failed !== undefined) return Result.fail(failed)
    switch (typeAt()) {
      case T.NODE_ID:
        list.push(nodeStatement())
        break
      case T.COLUMNS:
        list.push({ type: "column-setting", columns: parseInt(textAt(i++), 10) })
        break
      case T.SPACE_BLOCK: {
        const at = startAt(i)
        const width = parseInt(textAt(i++), 10)
        list.push({ type: "space", label: "", width, children: [], at })
        break
      }
      case T.KEY:
        i++
        open.push({ list, header: undefined })
        list = []
        break
      case T.ID_BLOCK:
        i++
        if (typeAt() !== T.NODE_ID) {
          fail(WORDS[T.NODE_ID] ?? "")
          break
        }
        open.push({ list, header: nodeStatement() })
        list = []
        break
      case T.end: {
        const frame = open.pop()
        if (frame === undefined || list.length === 0) {
          fail(STATEMENT_START)
          break
        }
        i++
        const id = db.generateId()
        const children: Array<Raw> = closeDocument(list).flat()
        list = frame.list
        const header = frame.header
        list.push(
          header === undefined
            ? { id, type: "composite", label: "", children }
            : Array.isArray(header)
            ? { type: "composite", children }
            : { ...header, type: "composite", children }
        )
        break
      }
      case T.CLASSDEF: {
        i++
        const id = expectType(T.CLASSDEF_ID).trim()
        const css = trimmed(T.CLASSDEF_STYLEOPTS)
        list.push({ type: "classDef", id, css: css.text, stylesAt: css.at })
        break
      }
      case T.CLASS: {
        i++
        const ids = trimmed(T.CLASSENTITY_IDS)
        list.push({ type: "applyClass", id: ids.text, styleClass: expectType(T.STYLECLASS).trim(), at: ids.at })
        break
      }
      case T.STYLE: {
        i++
        const ids = trimmed(T.STYLE_ENTITY_IDS)
        const style = trimmed(T.STYLE_DEFINITION_DATA)
        list.push({ type: "applyStyles", id: ids.text, stylesStr: style.text, at: ids.at, stylesAt: style.at })
        break
      }
      case T.EOF:
        if (open.length > 0) {
          fail(`${STATEMENT_START}, or \`end\` to close the block`)
          break
        }
        if (list.length === 0) {
          fail(STATEMENT_START)
          break
        }
        return db.setHierarchy(closeDocument(list))
      default:
        fail(list.length === 0 ? STATEMENT_START : open.length > 0 ? `${STATEMENT_START}, or \`end\`` : `${STATEMENT_START}, or the end of the text`)
    }
  }
}
