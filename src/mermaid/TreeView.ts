/**
 * Mermaid's `treeView-beta` text as a tree, and a tree back as Mermaid. Reading takes the indented form and the
 * box-drawing form (`├──`, `└──` and `│`, as `tree` prints), a name bare or quoted, a trailing slash for a
 * directory, and after the name `:::class`, `icon(pack:name)` and `## a note`. The icons the config gives
 * (`showIcons`, `defaultIconPack`, `filenameIcons`, `extensionIcons`) are worked out when the text is read, so
 * an entry's icon in the model is the one it is drawn with.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treeview/parser.ts, boxDrawing.ts, model.ts, icons.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Data, Result, Schema } from "effect"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import { BUILTIN, type Entry, type Model, type as treeView } from "../types/TreeView.ts"
import * as T from "../internal/mermaid/Tokenizer.ts"
import { isBlank, isSpace } from "../internal/mermaid/Chars.ts"
import { LANGIUM_TITLE, type Source, read as readSource, titled } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

const enum K {
  keyword,
  accDescr,
  accTitle,
  title,
  classAnnotation,
  iconAnnotation,
  descAnnotation,
  indentation,
  quotedName,
  ws,
  comment,
  newline,
  bareName
}

const annotationAt = (src: string, at: number): boolean => {
  if (src.startsWith("##", at) || src.startsWith("icon(", at)) return true
  if (!src.startsWith(":::", at)) return false
  let i = at + 3
  while (isBlank(src.charCodeAt(i))) i++
  const c = src.charCodeAt(i)
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
}

/** The pattern looks ahead from every blank for an annotation, which rescans long runs of blanks. This looks once per run. */
const matchBareName: T.Scanner = (src, at) => {
  const first = src.charCodeAt(at)
  if (isBlank(first) || first === 10 || first === 13 || first === 34 || first === 39) return -1
  if (src.startsWith(":::", at) || src.startsWith("icon(", at) || src.startsWith("##", at)) return -1
  const n = src.length
  let i = at + 1
  while (i < n) {
    const c = src.charCodeAt(i)
    if (c === 10 || c === 13) break
    if (isBlank(c)) {
      let j = i + 1
      while (isBlank(src.charCodeAt(j))) j++
      if (annotationAt(src, j)) break
      i = j
    } else i++
  }
  return i
}

const BARE_NAME: T.TokenType = { name: "BARE_NAME", pattern: /(?!:::|icon\(|##)[^ \t\n\r"'](?:(?![ \t]+:::[ \t]*[A-Za-z_]|[ \t]+icon\(|[ \t]+##)[^\n\r])*/y, match: matchBareName }

const TOKENS: ReadonlyArray<T.TokenType> = [
  { ...T.keyword("treeView-beta"), longer: [BARE_NAME] },
  T.accDescr(),
  T.ACC_TITLE,
  T.titleBefore(String.raw`(?!%%)[^\n\r]`),
  { name: "CLASS_ANNOTATION", pattern: /[ \t]+:::[ \t]*[A-Za-z_][\w-]*/y },
  { name: "ICON_ANNOTATION", pattern: /[ \t]+icon\([\w-]*(?::[\w-]+)?\)/y },
  { name: "DESC_ANNOTATION", pattern: /[ \t]+##[^\n\r]*/y },
  { name: "INDENTATION", pattern: /[ \t]{1,}/y },
  { name: "QUOTED_NAME", pattern: /"[^"]*"|'[^']*'/y },
  { name: "WS", pattern: /[ \t]+/y, hidden: true },
  { name: "ML_COMMENT", pattern: /%%[^\n]*/y, hidden: true },
  { name: "NL", pattern: /\r?\n/y, hidden: true },
  BARE_NAME
]

const trimBlanksEnd = (text: string): string => {
  let end = text.length
  while (end > 0 && isBlank(text.charCodeAt(end - 1))) end--
  return end === text.length ? text : text.slice(0, end)
}

// ----------------------------------------------------------------------------------------- box drawing

/** A problem at a line of the text as it was written, from the box-drawing rewrite. */
class AtLine extends Data.TaggedError("AtLine")<{
  readonly line: number
  readonly message: string
}> {}

const ALL_BOX_CHARS = /[─━│┃└┗├┣]/
const BRANCH_CHAR = /[└┗├┣]/
const DASH_CHAR = /[─━]/
const DECORATION_ONLY = /^[\s│┃]+$/
const BOX_ONLY = /^[\s─━│┃└┗├┣]+$/
const METADATA_LINE = /^\s*(title[\t ]|accTitle[\t ]*:|accDescr[\t ]*[:{])/
const COMMENT_LINE = /^\s*%%/
const INDENT_UNIT = "    "

type Rewritten = Readonly<{ text: string; columns: ReadonlyMap<number, (at: number) => number> }>

/** Undo four-space tab expansion. */
const beforeTabs = (line: string, at: number): number => {
  let i = 0
  for (let n = 0; i < line.length && n < at; i++) n += line[i] === "\t" ? 4 : 1
  return i
}

/**
 * Turns `├──`, `└──` and `│` into the indentation the grammar reads. Every line stays where it was, so a
 * problem's line is the line the author wrote; a line with nothing of its own is left empty.
 */
const rewrite = (input: string): Result.Result<Rewritten, AtLine> => {
  const columns = new Map<number, (at: number) => number>()
  if (!ALL_BOX_CHARS.test(input)) return Result.succeed({ text: input, columns })
  const lines = input.split("\n")
  const keywordAt = lines.findIndex((line) => line.trim() === "treeView-beta")
  if (keywordAt === -1) return Result.succeed({ text: input, columns })
  const passes = (line: string): boolean => line.trim() === "" || COMMENT_LINE.test(line) || METADATA_LINE.test(line)
  const content: Array<string> = []
  for (let i = keywordAt + 1; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (passes(line) || DECORATION_ONLY.test(line)) continue
    content.push(line.replace(/\t/g, "    "))
  }
  if (!content.some((line) => ALL_BOX_CHARS.test(line))) return Result.succeed({ text: input, columns })
  const width = (() => {
    for (const line of content) {
      const match = BRANCH_CHAR.exec(line)
      if (match !== null && match.index > 0) return match.index
    }
    return 4
  })()
  const out: Array<string> = lines.slice(0, keywordAt + 1)
  for (let i = keywordAt + 1; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (passes(line)) {
      out.push(line)
      continue
    }
    if (DECORATION_ONLY.test(line)) {
      out.push("")
      continue
    }
    const normalized = line.replace(/\t/g, "    ")
    const branch = BRANCH_CHAR.exec(normalized)
    if (branch !== null) {
      const depth = Math.round(branch.index / width) + 1
      let pos = branch.index + 1
      while (pos < normalized.length && DASH_CHAR.test(normalized[pos] ?? "")) pos++
      while (pos < normalized.length && normalized[pos] === " ") pos++
      const rest = normalized.slice(pos).trimEnd()
      if (rest === "") return Result.fail(new AtLine({ line: i + 1, message: "An entry has no name after its box-drawing prefix; write the file or directory's name after `├──` or `└──`" }))
      const indent = INDENT_UNIT.repeat(depth)
      out.push(indent + rest)
      columns.set(out.length, (at) => beforeTabs(line, pos + Math.max(at - indent.length, 0)))
    } else if (BOX_ONLY.test(normalized)) out.push("")
    else if (ALL_BOX_CHARS.test(normalized)) out.push(line)
    else if (/^\s+/.test(normalized)) {
      return Result.fail(new AtLine({ line: i + 1, message: "A line is indented without box-drawing characters; in the box-drawing form, indent an entry with `├──` or `└──`" }))
    } else out.push(line)
  }
  return Result.succeed({ text: out.join("\n"), columns })
}

// ---------------------------------------------------------------------------------------------- parse

type Draft = { indent: number; name: string; class?: string; icon?: string; description?: string }

const parse = (src: string): Result.Result<{ title: string | undefined; nodes: Array<Draft> }, T.Unread> => {
  const tokens = T.tokenize(src, TOKENS, T.OUTLINE)
  if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
  const r = new T.Cursor(tokens.success, TOKENS, T.OUTLINE)
  const nodes: Array<Draft> = []
  let title: string | undefined
  r.expect(K.keyword)
  for (;;) {
    const kind = r.kind
    if (kind === K.accDescr) r.take()
    else if (kind === K.accTitle) r.take()
    else if (kind === K.title) title = T.titleValue(r.take())
    else break
  }
  while (r.kind !== -1) {
    const node: Draft = { indent: 0, name: "" }
    if (r.kind === K.indentation) node.indent = r.take().length
    const nameKind = r.kind
    if (nameKind === K.quotedName) {
      const text = r.take()
      node.name = text.substring(1, text.length - 1)
    } else if (nameKind === K.bareName) node.name = trimBlanksEnd(r.take())
    else {
      r.fail("a name")
      break
    }
    for (;;) {
      const annKind = r.kind
      if (annKind === K.classAnnotation) node.class = r.take().trim().substring(3).trim()
      else if (annKind === K.iconAnnotation) {
        const trimmed = r.take().trim()
        node.icon = trimmed.substring(5, trimmed.length - 1)
      } else if (annKind === K.descAnnotation) node.description = r.take().trim().substring(2).trim()
      else break
    }
    nodes.push(node)
  }
  if (r.error !== undefined) return Result.fail(r.error)
  return Result.succeed({ title, nodes })
}

// ---------------------------------------------------------------------------------------------- icons

/** The tree's section of the config. Icons are shown where `showIcons` is any truthy value, the word `no` as much as `true`. */
const TREEVIEW = /* @__PURE__ */ ConfigSection.make("treeView", {
  showIcons: Schema.Unknown,
  defaultIconPack: Schema.String,
  filenameIcons: Schema.Record(Schema.String, Schema.Unknown),
  extensionIcons: Schema.Record(Schema.String, Schema.Unknown)
})

type IconConfig = Readonly<{ showIcons: boolean; defaultIconPack: string; filenameIcons: Record<string, unknown> | undefined; extensionIcons: Record<string, unknown> | undefined }>

const own = (map: Record<string, unknown> | undefined, key: string): string | undefined => {
  if (map === undefined || !Object.prototype.hasOwnProperty.call(map, key)) return undefined
  const value = map[key]
  return typeof value === "string" ? value : undefined
}


const qualify = (icon: string, pack: string): string => {
  if (icon.includes(":")) return icon
  if (icon === "file" || icon === "folder" || pack === "") return `${BUILTIN}:${icon}`
  return `${pack}:${icon}`
}

/** The icon an entry is drawn with, or none. An `icon()` annotation wins; the rest need `showIcons`. */
const iconOf = (name: string, kind: "file" | "directory", raw: string | undefined, config: IconConfig): string | undefined => {
  if (raw === "none") return undefined
  if (raw !== undefined && raw !== "") return qualify(raw, config.defaultIconPack)
  if (!config.showIcons) return undefined
  if (kind === "file") {
    let detected = own(config.filenameIcons, name)
    if (detected === undefined || detected === "") {
      const dot = name.lastIndexOf(".")
      if (dot > 0) {
        const ext = name.substring(dot).toLowerCase()
        detected = own(config.extensionIcons, ext) ?? own(config.extensionIcons, ext.slice(1))
      }
    }
    if (detected === "none") return undefined
    if (detected !== undefined && detected !== "") return qualify(detected, config.defaultIconPack)
  }
  return `${BUILTIN}:${kind === "directory" ? "folder" : "file"}`
}

const build = (nodes: ReadonlyArray<Draft>, config: IconConfig): ReadonlyArray<Entry> => {
  type MutableEntry = { name: string; kind: "file" | "directory"; icon?: string; class?: string; description?: string; children: Array<MutableEntry> }
  type Open = { level: number; entry: MutableEntry }
  const roots: Array<MutableEntry> = []
  const stack: Array<Open> = []
  for (const node of nodes) {
    while (stack.length > 0 && node.indent <= (stack[stack.length - 1]?.level ?? -1)) stack.pop()
    const directory = node.name.endsWith("/")
    const name = directory ? node.name.slice(0, -1) : node.name
    const kind = directory ? "directory" : "file"
    const icon = iconOf(name, kind, node.icon !== undefined ? (node.icon === "" ? "none" : node.icon) : undefined, config)
    const entry: MutableEntry = {
      name,
      kind,
      ...(icon === undefined ? {} : { icon }),
      ...(node.class !== undefined && node.class !== "" ? { class: node.class } : {}),
      ...(node.description !== undefined && node.description !== "" ? { description: node.description } : {}),
      children: []
    }
    ;(stack[stack.length - 1]?.entry.children ?? roots).push(entry)
    stack.push({ level: node.indent, entry })
  }
  return roots
}

/** The text without the blank space the front matter and comments leave before it, its line breaks kept. */
const trimmed = (text: string): string => text.replace(/^\s+/, (lead) => lead.replace(/[^\n]/g, ""))

const fail = (source: Source, offsetOrLine: Readonly<{ line: number; column: number }>, message: string): Result.Result<never, Problem.InvalidDiagram> => {
  const lines = source.original.split("\n")
  const sourceLine = lines[offsetOrLine.line - 1] ?? ""
  return Reader.fail(Problem.make({
    code: "treeview-syntax",
    what: message,
    why: Reader.UNREAD,
    fix: "Write an entry per line, indented under its directory or drawn with `├──` and `└──`, after a line that says `treeView-beta`",
    at: { line: offsetOrLine.line, column: offsetOrLine.column, source: sourceLine }
  }))
}

/**
 * Mermaid's `treeView-beta`, read into the tree view's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: treeView,
  keywords: [["treeView", /^\s*treeView-beta/]],
  decode: (text) => {
    const source = readSource(text)
    const rewritten = rewrite(trimmed(source.text))
    if (Result.isFailure(rewritten)) return fail(source, { line: rewritten.failure.line, column: 1 }, rewritten.failure.message)
    const parsed = parse(rewritten.success.text)
    if (Result.isFailure(parsed)) {
      const where = Problem.atOffset(rewritten.success.text, Math.min(parsed.failure.offset, rewritten.success.text.length))
      const column = rewritten.success.columns.get(where.line)?.(where.column - 1)
      return fail(source, { line: where.line, column: column === undefined ? where.column : column + 1 }, parsed.failure.message)
    }
    const { title, nodes } = parsed.success
    const section = TREEVIEW(source.config)
    const config: IconConfig = {
      showIcons: Boolean(section.showIcons),
      defaultIconPack: section.defaultIconPack ?? "",
      filenameIcons: section.filenameIcons,
      extensionIcons: section.extensionIcons
    }
    return Result.succeed({ title: title || source.title || "", entries: build(nodes, config) })
  },
  encode: Reader.always((model) => {
    const quoted = (name: string): string => {
      const plain = name === name.trim() && name !== "" && !/^["']|^icon\(|^:::|^##|[ \t](:::|icon\(|##)/.test(name) && !isSpace(name.charCodeAt(0))
      if (plain) return name
      return name.includes("\"") ? `'${name}'` : `"${name}"`
    }
    const title = titled(model.title, LANGIUM_TITLE)
    const lines: Array<string> = [...title.front, "treeView-beta"]
    if (title.line !== undefined) lines.push(`    title ${title.line}`)
    const visit = (entries: ReadonlyArray<Entry>, depth: number): void => {
      for (const entry of entries) {
        const name = entry.kind === "directory" ? `${entry.name}/` : entry.name
        const written = quoted(name)
        lines.push(
          `${" ".repeat(4 * (depth + 1))}${written}${entry.class === undefined ? "" : ` :::${entry.class}`}${entry.icon === undefined ? "" : ` icon(${entry.icon})`}${entry.description === undefined ? "" : ` ## ${entry.description}`}`
        )
        visit(entry.children, depth + 1)
      }
    }
    visit(model.entries, 0)
    return `${lines.join("\n")}\n`
  })
})
